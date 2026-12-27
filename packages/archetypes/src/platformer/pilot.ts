// Plays a platformer by itself, for the attract mode and the library's
// previews. It tries a few runs and jumps ahead of time in the game's own
// physics, and does the one that ends nearest the exit, or best placed
// against the boss, without being hurt.
import { cellsUnder, moveAABB, type AABB, type HeldButtons, type TileGrid } from '@sparkade/engine';
import {
  FEEL,
  TILE_SIZE,
  type PlatformerLevel,
  type PlatformerMechanics,
  type PlatformerTileType,
  type ResolvedPlatformerMovement,
} from '@sparkade/shared';
import { platformerWayOut } from './lint';
import { stepTowerMotion, type TowerMotion } from './tower-motion';

const STEP = 1 / 60;
/** Frames between two thoughts, on the ground and in the air. */
const THINK_EVERY = 6;
/** The longest look ahead: a full jump and the landing. */
const AHEAD = 110;
const CLIMB_AHEAD = 260;

export interface PilotCreature extends AABB {
  type: string;
  active: boolean;
  vx: number;
  dir: number;
  t: number;
  homeX: number;
  homeY: number;
  props: {
    speed?: number;
    amplitude?: number;
    periodMs?: number;
    dx?: number;
    dy?: number;
  };
}

export interface PilotBoss extends AABB {
  dir: number;
  vx: number;
  vy: number;
  invulnT: number;
  onGround: boolean;
  attack: { name: string; t: number; telegraph: number };
}

/** What the bot sees of the game: what a player sees, in numbers. */
export interface PlatformerPilotView {
  /** Null in the boss's arena. */
  level: PlatformerLevel | null;
  heightTiles: 1 | 2;
  grid: { cols: number; rows: number; kind(x: number, y: number): PlatformerTileType };
  x: number;
  y: number;
  w: number;
  h: number;
  vx: number;
  vy: number;
  onGround: boolean;
  safeT: number;
  /** How long a jump still counts after running off an edge. */
  coyoteT: number;
  /** A second jump, in the air. */
  airJump: 'none' | 'ready' | 'used';
  tower: TowerMotion | null;
  physics: { run: number; jumpV: number; gravity: number; maxFall: number; cutV: number };
  movement: ResolvedPlatformerMovement;
  velocity(
    vx: number,
    direction: number,
    maxSpeed: number,
    dt: number,
    onGround: boolean,
    movement: ResolvedPlatformerMovement,
    surface: 'normal' | 'ice' | 'conveyorLeft' | 'conveyorRight',
  ): number;
  surface(
    kinds: readonly PlatformerTileType[],
  ): 'normal' | 'ice' | 'conveyorLeft' | 'conveyorRight';
  kit: Pick<PlatformerMechanics, 'combat' | 'traversal'>;
  canStomp: boolean;
  canThrow: boolean;
  springV: number;
  creatures: readonly PilotCreature[];
  shots: readonly {
    active: boolean;
    friendly: boolean;
    x: number;
    y: number;
    vx: number;
    vy: number;
  }[];
  boss: PilotBoss | null;
}

/** Run one way, maybe jump on the way, maybe let go in the air. */
interface Plan {
  dir: number;
  /** The frame of the jump; `NEVER` for none. */
  jumpAt: number;
  hold: number;
  /** Frames after the jump when `dir` becomes `then`. */
  turnAt: number;
  then: number;
  /** Up a wall: jump off it again whenever it is touched. */
  climb?: boolean;
}

/** How long without getting any nearer to the way out. */
const GIVE_UP_S = 14;
const NEVER = Infinity;
const run = (dir: number): Plan => ({ dir, jumpAt: NEVER, hold: 0, turnAt: NEVER, then: 0 });
const leap = (dir: number, hold: number, jumpAt = 0): Plan => ({ ...run(dir), jumpAt, hold });
const wait = run(0);
const later = (plan: Plan, frames: number): Plan => ({ ...plan, jumpAt: plan.jumpAt - frames });

const directionAt = (plan: Plan, frame: number): number =>
  frame >= plan.jumpAt + plan.turnAt ? plan.then : plan.dir;
const jumpHeldAt = (plan: Plan, frame: number): boolean =>
  frame >= plan.jumpAt && frame < plan.jumpAt + plan.hold;

export class PlatformerPilot {
  private way: ReturnType<typeof platformerWayOut> | null = null;
  private wayOf: PlatformerLevel | null = null;
  private plan: Plan = wait;
  private frame = 0;
  private jumpHeld = false;
  /** How far it is from here; every plan is measured against it. */
  private here = 0;
  /** What being hurt costs, in pixels; less once there is no way round it. */
  private painful = 420;
  private lastJump = 0;
  private flying = false;
  private strikeT = 0;
  private bestFar = Infinity;
  /** How long it has stood on each cell, in pixels further from the exit: a
   * place it cannot get on from looks worse until another way looks better. */
  private tired = new Map<string, number>();
  private stuckT = 0;
  private seed = 7;
  private lastX = 0;
  private lastY = 0;

  private random(): number {
    this.seed = (this.seed * 16807) % 2147483647;
    return this.seed / 2147483647;
  }

  think(view: PlatformerPilotView): HeldButtons | null {
    if (view.level !== this.wayOf) {
      this.wayOf = view.level;
      this.way = view.level
        ? platformerWayOut(view.level, view.heightTiles, { traversal: view.kit.traversal })
        : null;
      this.plan = wait;
      this.frame = 0;
      this.bestFar = Infinity;
      this.stuckT = 0;
      this.tired.clear();
    }
    // Put somewhere else: back from a death.
    if (Math.hypot(view.x - this.lastX, view.y - this.lastY) > 40) {
      this.plan = wait;
      this.flying = true;
    }
    this.lastX = view.x;
    this.lastY = view.y;

    if (view.level && this.stuckT > GIVE_UP_S) {
      // It says so, and goes on trying.
      this.stuckT = 5;
      return null;
    }

    this.frame++;
    const climbing = !!this.plan.climb && !view.onGround;
    // Now and then, and at once when it lands.
    if (this.frame % (climbing ? 30 : THINK_EVERY) === 0 || (view.onGround && this.flying))
      this.choose(view);
    this.flying = !view.onGround;

    const { plan } = this;
    const held: HeldButtons = {};
    const direction = directionAt(plan, this.frame);
    let jump = jumpHeldAt(plan, this.frame);
    if (plan.climb) {
      const again = !!view.tower && view.tower.wall !== 0 && view.tower.lock === 0;
      this.lastJump++;
      if ((view.onGround || again) && this.lastJump > 16 && !this.jumpHeld) this.lastJump = 0;
      jump = this.lastJump < 14;
    }
    if (direction < 0) held.LEFT = true;
    if (direction > 0) held.RIGHT = true;
    held.A = jump;
    this.jumpHeld = jump;
    this.fight(view, direction, held);
    return held;
  }

  private choose(view: PlatformerPilotView): void {
    const here = this.farFrom(view, view.x, view.y);
    this.here = here;
    if (view.onGround) {
      const cell = this.cellAt(view, view.x, view.y);
      if (cell) {
        const [x, y] = cell.split(',').map(Number) as [number, number];
        for (let near = x - 2; near <= x + 2; near++) {
          const key = `${near},${y}`;
          this.tired.set(key, (this.tired.get(key) ?? 0) + (this.stuckT > 2 ? 9 : 2));
        }
      }
      if (here < this.bestFar - 12) {
        this.bestFar = here;
        this.stuckT = 0;
      } else this.stuckT += THINK_EVERY * STEP;
    }
    this.painful = this.stuckT > 5 ? 160 : 420;
    const plans: Plan[] = [later(this.plan, this.frame)];
    const onward = view.boss
      ? Math.sign(view.boss.x + view.boss.w / 2 - view.x - view.w / 2) || 1
      : this.onward(view);
    if (view.onGround) {
      plans.push(wait);
      for (const dir of [onward, -onward]) {
        plans.push(run(dir), leap(dir, 30), leap(dir, 6));
      }
      plans.push(leap(onward, 14));
      for (const jumpAt of [6, 12, 20]) plans.push(leap(onward, 30, jumpAt));
      plans.push({ ...leap(0, 30), turnAt: 16, then: onward });
      if (view.kit.traversal === 'wallJump')
        for (const dir of [onward, -onward]) plans.push({ ...leap(dir, 14), climb: true });
    } else {
      // In the air only the direction is still open, and letting go of the jump.
      const hold = this.jumpHeld ? 24 : 0;
      for (const dir of [onward, 0, -onward])
        for (const turnAt of [NEVER, 10, 22])
          plans.push({ dir, jumpAt: 0, hold, turnAt, then: -dir });
      if (this.plan.climb) plans.push({ ...this.plan });
      if (view.airJump === 'ready' && !this.jumpHeld)
        plans.push(leap(onward, 30), leap(-onward, 30));
    }
    for (let n = 0; n < (this.stuckT > 4 ? 14 : 5); n++)
      plans.push({
        dir: this.random() < 0.75 ? onward : -onward,
        jumpAt: view.onGround ? Math.floor(this.random() * 26) : 0,
        hold: view.onGround ? 4 + Math.floor(this.random() * 26) : this.jumpHeld ? 20 : 0,
        turnAt: Math.floor(6 + this.random() * 40),
        then: Math.floor(this.random() * 3) - 1,
      });

    let best = plans[0]!;
    let most = -Infinity;
    plans.forEach((plan, n) => {
      let worth = this.tryOut(view, plan);
      // What it is doing already, unless something else is better; and no
      // standing about before a jump it does not dare.
      if (n === 0) worth += plan.climb ? 60 : 5;
      if (this.stuckT > 4) worth += this.random() * 30 * Math.min(4, this.stuckT / 4);
      if (worth > most) [most, best] = [worth, plan];
    });
    if (best.climb && view.onGround && !this.plan.climb) this.lastJump = NEVER;
    this.plan = best;
    this.frame = 0;
  }

  /** The side the way goes on. */
  private onward(view: PlatformerPilotView): number {
    const at = this.cellAt(view, view.x, view.y);
    const next = at && this.way?.get(at)?.next;
    const goal = next ?? view.level?.exit;
    if (!goal) return 1;
    return Math.sign((goal.x + 0.5) * TILE_SIZE - view.x - view.w / 2) || 1;
  }

  /** The standing cell of the way under a body, if it stands on one. */
  private cellAt(view: PlatformerPilotView, x: number, y: number): string | null {
    const foot = Math.floor((y + view.h - 1) / TILE_SIZE);
    for (const px of [x + view.w / 2, x + 1, x + view.w - 1]) {
      const cell = `${Math.floor(px / TILE_SIZE)},${foot}`;
      if (this.way?.has(cell)) return cell;
    }
    return null;
  }

  /** How far a place is from where the bot wants to be, in pixels. */
  private farFrom(view: PlatformerPilotView, x: number, y: number): number {
    const middle = x + view.w / 2;
    if (view.boss) return this.farFromStand(view, view.boss, middle);
    if (!view.level) return 0;
    const cell = this.cellAt(view, x, y);
    if (!cell) {
      const { exit } = view.level;
      return (
        900 + Math.hypot((exit.x + 0.5) * TILE_SIZE - middle, (exit.y + 1) * TILE_SIZE - y - view.h)
      );
    }
    const { next } = this.way!.get(cell)!;
    const onwards = this.way!.get(`${next.x},${next.y}`)!.far * TILE_SIZE;
    return (
      onwards +
      (this.tired.get(cell) ?? 0) +
      Math.hypot((next.x + 0.5) * TILE_SIZE - middle, (next.y + 1) * TILE_SIZE - y - view.h)
    );
  }

  /** Before a boss: beside it for a blow, at a distance for a shot. */
  private farFromStand(view: PlatformerPilotView, boss: PilotBoss, middle: number): number {
    const gap = Math.abs(boss.x + boss.w / 2 - middle) - boss.w / 2;
    const resting = boss.attack.name === 'idle' && boss.invulnT < 0.2;
    const stand =
      view.kit.combat === 'blaster' ? 90 : view.kit.combat === 'melee' ? (resting ? 14 : 70) : 48;
    return Math.abs(gap - stand);
  }

  /** What a plan comes to. */
  private tryOut(view: PlatformerPilotView, plan: Plan): number {
    const { grid, w, h } = view;
    const tiles: TileGrid = {
      cols: grid.cols,
      rows: grid.rows,
      tileSize: TILE_SIZE,
      solidityAt: (x, y) => {
        const kind = grid.kind(x, y);
        return kind === 'platform'
          ? 'platform'
          : kind === 'solid' ||
              kind === 'ice' ||
              kind === 'conveyorLeft' ||
              kind === 'conveyorRight'
            ? 'solid'
            : 'empty';
      },
    };
    const box = { x: view.x, y: view.y, w, h };
    let { vx, vy, onGround } = view;
    let tower: TowerMotion | null =
      view.kit.traversal === 'wallJump'
        ? {
            wall: 0,
            lock: 0,
            coyote: 0,
            buffer: 0,
            ...view.tower,
            ...box,
            vx,
            vy,
            grounded: onGround,
          }
        : null;
    let coyote = view.coyoteT;
    let airJump = view.airJump === 'ready';
    let wasHeld = this.jumpHeld;
    let sinceJump = onGround ? NEVER : this.lastJump;
    let worth = 0;
    let hurt = false;
    let left = onGround ? 0 : 1;
    let landed = -1;
    let end = { x: box.x, y: box.y, frame: 0 };
    const near = view.creatures.filter(
      (one) => one.active && Math.abs(one.x - view.x) < 260 && Math.abs(one.y - view.y) < 220,
    );
    const lifts = near.filter((one) => one.type === 'movingPlatform');
    const lift = (one: PilotCreature, frame: number): AABB => {
      const period = (one.props.periodMs ?? 3000) / 1000;
      const phase = (Math.sin(((one.t + frame * STEP) / period) * Math.PI * 2) + 1) / 2;
      return {
        x: one.homeX + (one.props.dx ?? 3) * TILE_SIZE * phase,
        y: one.homeY + (one.props.dy ?? 0) * TILE_SIZE * phase,
        w: one.w,
        h: one.h,
      };
    };
    const beaten = new Set<PilotCreature | PilotBoss>();
    const last = plan.climb ? CLIMB_AHEAD : AHEAD;
    let frame = 0;
    for (; frame < last; frame++) {
      // Once down again it stops, to see that it can stay there.
      const direction = landed >= 0 && plan.jumpAt !== NEVER ? 0 : directionAt(plan, frame);
      let jump = landed < 0 && jumpHeldAt(plan, frame);
      if (plan.climb) {
        sinceJump++;
        const again = onGround || (!!tower && tower.wall !== 0 && tower.lock === 0);
        if (again && sinceJump > 16 && !wasHeld) sinceJump = 0;
        jump = landed < 0 && sinceJump < 14;
      }
      const pressed = jump && !wasHeld;
      const released = wasHeld && !jump;
      wasHeld = jump;
      if (tower) {
        tower = stepTowerMotion(
          tiles,
          tower,
          { direction, run: true, jump: pressed, release: released, drop: false },
          STEP,
          lifts.map((one) => lift(one, frame)),
        );
        ({ vx, vy } = tower);
        box.x = tower.x;
        box.y = tower.y;
        onGround = tower.grounded;
      } else {
        const under = Math.floor((box.y + h + 1) / TILE_SIZE);
        const kinds: PlatformerTileType[] = [];
        if (onGround)
          for (
            let x = Math.floor((box.x + 1) / TILE_SIZE);
            x <= Math.floor((box.x + w - 1) / TILE_SIZE);
            x++
          )
            kinds.push(grid.kind(x, under));
        vx = view.velocity(
          vx,
          direction,
          view.physics.run,
          STEP,
          onGround,
          view.movement,
          onGround ? view.surface(kinds) : 'normal',
        );
        coyote = onGround ? FEEL.coyoteMs / 1000 : Math.max(0, coyote - STEP);
        if (pressed && (onGround || coyote > 0)) {
          vy = view.physics.jumpV;
          coyote = 0;
        } else if (pressed && airJump) {
          vy = view.physics.jumpV * 0.92;
          airJump = false;
        }
        if (released && vy < view.physics.cutV) vy = view.physics.cutV;
        vy = Math.min(view.physics.maxFall, vy + view.physics.gravity * STEP);
        const moved = moveAABB(tiles, box, vx * STEP, vy * STEP);
        box.x = moved.x;
        box.y = moved.y;
        if (moved.hitX) vx = 0;
        if (moved.hitY) vy = 0;
        onGround = moved.onGround;
        if (onGround) airJump = view.airJump !== 'none';
      }
      for (const one of lifts) {
        const was = lift(one, frame);
        const now = lift(one, frame + 1);
        const foot = box.y + h;
        if (
          vy >= 0 &&
          foot >= was.y - 2 &&
          foot <= was.y + 6 &&
          box.x + w > was.x &&
          box.x < was.x + was.w
        ) {
          box.x += now.x - was.x;
          box.y = now.y - h - 0.01;
          vy = 0;
          onGround = true;
        }
      }
      if (box.y + h > grid.rows * TILE_SIZE + 30) return worth - 3000 + frame;
      if (cellsUnder(box, TILE_SIZE).some((cell) => grid.kind(cell.tx, cell.ty) === 'hazard')) {
        if (view.safeT < frame * STEP) return worth - 1500 + frame;
        worth -= 20;
      }

      const time = frame * STEP;
      const safe = view.safeT > time;
      for (const one of near) {
        if (beaten.has(one) || one.type === 'movingPlatform') continue;
        const at = this.creatureAt(one, time);
        if (
          at.x >= box.x + w ||
          at.x + one.w <= box.x ||
          at.y >= box.y + h ||
          at.y + one.h <= box.y
        )
          continue;
        if (one.type === 'spring') {
          if (vy > -40) {
            vy = view.springV;
            if (tower) tower = { ...tower, vy, grounded: false };
            onGround = false;
            left = 1;
          }
        } else if (one.type === 'coin' || one.type === 'heart' || one.type === 'powerup') {
          beaten.add(one);
          worth += one.type === 'coin' ? 12 : 40;
        } else if (view.canStomp && vy > 40 && box.y + h - at.y < 8) {
          beaten.add(one);
          vy = -230;
          onGround = false;
          worth += 45;
        } else if (!safe && !hurt) {
          hurt = true;
          worth -= this.painful;
        }
      }
      for (const shot of view.shots) {
        if (!shot.active || shot.friendly || safe || hurt) continue;
        const x = shot.x + shot.vx * time;
        const y = shot.y + shot.vy * time;
        if (x > box.x - 5 && x < box.x + w + 5 && y > box.y - 5 && y < box.y + h + 5) {
          hurt = true;
          worth -= this.painful;
        }
      }
      if (view.boss && !beaten.has(view.boss)) {
        const at = this.bossAt(view.boss, time, box.x + w / 2);
        const { boss } = view;
        if (
          at.x < box.x + w + 2 &&
          at.x + boss.w > box.x - 2 &&
          at.y < box.y + h &&
          at.y + boss.h > box.y
        ) {
          if (view.canStomp && vy > 40 && box.y + h - at.y < 10 && boss.invulnT <= time) {
            beaten.add(boss);
            vy = -230;
            onGround = false;
            worth += 500;
          } else if (!safe && !hurt) {
            hurt = true;
            worth -= this.painful;
          }
        }
      }
      if (view.level) {
        const { exit } = view.level;
        const cx = box.x + w / 2;
        if (
          Math.abs(cx - (exit.x + 0.5) * TILE_SIZE) < 12 &&
          Math.abs(box.y + h - (exit.y + 1) * TILE_SIZE) < 20
        )
          return worth + 800 - frame;
      }

      if (!onGround) {
        left = 1;
        landed = -1;
      } else if (left && landed < 0) {
        landed = frame;
        end = { x: box.x, y: box.y, frame };
      }
      // A jump is judged where it lands, once it has come to a stop there; a
      // run or a wait after half a second.
      if (landed >= 0 && plan.jumpAt !== NEVER && frame >= landed + 6 && Math.abs(vx) < 12) break;
      if (plan.jumpAt === NEVER && onGround && frame >= 30) break;
    }
    if (landed < 0 || plan.jumpAt === NEVER) end = { x: box.x, y: box.y, frame };
    if (!onGround) worth -= 60;
    // The way it could have run in that time.
    return (
      worth +
      this.here -
      this.farFrom(view, end.x, end.y) -
      end.frame * STEP * view.physics.run * (plan.climb ? 0.2 : 0.8)
    );
  }

  private creatureAt(one: PilotCreature, time: number): { x: number; y: number } {
    if (one.type === 'walker' || one.type === 'chaser') {
      const speed = (one.props.speed ?? 1) * (one.type === 'chaser' ? 60 : 34);
      return { x: one.x + one.dir * speed * time, y: one.y };
    }
    if (one.type === 'flyer') {
      const amplitude = (one.props.amplitude ?? 1.5) * TILE_SIZE;
      const turn = ((one.t + time) / ((one.props.periodMs ?? 2400) / 1000)) * Math.PI * 2;
      return {
        x: one.homeX + Math.cos(turn) * amplitude * 1.4,
        y: one.homeY + Math.sin(turn) * amplitude,
      };
    }
    return one;
  }

  private bossAt(boss: PilotBoss, time: number, playerX: number): { x: number; y: number } {
    const { name, t, telegraph } = boss.attack;
    if (name === 'charge') {
      const moving = Math.max(0, t + time - telegraph);
      return { x: boss.x + boss.dir * 260 * Math.min(moving, time), y: boss.y };
    }
    if (name === 'stomp') {
      if (!boss.onGround)
        return {
          x: boss.x + boss.vx * time,
          y: Math.min(boss.y + boss.vy * time + 430 * time * time, boss.y + 120),
        };
      const moving = Math.max(0, t + time - telegraph);
      if (moving > 0) {
        const to = Math.sign(playerX - boss.x - boss.w / 2) * 95 * moving;
        return { x: boss.x + to, y: boss.y + Math.min(0, -360 * moving + 430 * moving * moving) };
      }
    }
    return boss;
  }

  /** Shoots or strikes at what is in front of it. */
  private fight(view: PlatformerPilotView, direction: number, held: HeldButtons): void {
    const middle = view.x + view.w / 2;
    const { combat } = view.kit;
    // Running, in both button layouts: B with a weapon, X or Y without.
    if (combat === 'stomp') held.Y = direction !== 0;
    else held.B = direction !== 0;
    this.strikeT = Math.max(0, this.strikeT - STEP);
    if (combat === 'stomp' && !view.canThrow) return;
    const facing = direction || this.plan.dir || 1;
    const foes: AABB[] = view.creatures.filter(
      (one) =>
        one.active &&
        (one.type === 'walker' ||
          one.type === 'chaser' ||
          one.type === 'flyer' ||
          one.type === 'shooter'),
    );
    if (view.boss) foes.push(view.boss);
    const reach = combat === 'melee' ? 40 : 190;
    const target = foes.find((foe) => {
      const gap = (foe.x + foe.w / 2 - middle) * facing;
      return (
        gap > -4 && gap - foe.w / 2 < reach && foe.y < view.y + view.h && foe.y + foe.h > view.y
      );
    });
    if (!target) return;
    if (combat === 'blaster') held.Y = true;
    else if (combat === 'melee') {
      if (this.strikeT === 0) {
        held.Y = true;
        this.strikeT = 0.55;
      }
    } else if (this.strikeT === 0) {
      held.X = true;
      this.strikeT = 0.4;
    } else if (this.strikeT > 0.35) held.X = true;
  }
}
