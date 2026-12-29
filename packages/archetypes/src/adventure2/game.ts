// A game of adventure2 as the player sees it: the rules (./sim.ts) with their
// pictures and sounds (./view.ts), the cards, the score, the strip above the room
// and the one under it, the map, and the way from one area to the next.
import {
  ADVENTURE2_AREA_ROWS,
  INTERNAL_HEIGHT as H,
  INTERNAL_WIDTH as W,
  difficultyScale,
  type Adventure2Area,
  type Adventure2Spec,
  type WeatherKind,
} from '@sparkade/shared';
import {
  BossDeath,
  type EngineContext,
  type GameInstance,
  type GameResult,
  type HeldButtons,
  type HudState,
  type InputSnapshot,
} from '@sparkade/engine';
import { HookPilot } from './hook-pilot';
import { HookSim } from './hook-sim';
import { Look, NO_ART, type Adventure2Art } from './look';
import { Pilot } from './pilot';
import { START_HEALTH, Adventure2Sim, other, type SimEvent, type SimInput } from './sim';
import { BREATH_S, WAYS } from './tiles';
import { TreasureHunt, layGems } from './treasure';
import { BOTTOM, RoomView, TOP, twoLines } from './view';

const SONGS = ['level1', 'level2', 'level3'] as const;
/** Letters to a line of the strip under the room. */
const HINT_WIDTH = 62;

const STILL: SimInput = { x: 0, y: 0, hit: false, tool: false };

export class Adventure2Game implements GameInstance {
  hud: HudState;
  result: GameResult | null = null;

  private sim: Adventure2Sim;
  /** The same, in a game of the hook. */
  private hook: HookSim | null = null;
  private view: RoomView;
  /** Plays the demo, and whether it has given up on it. */
  private bot: Pilot | null = null;
  private lost = false;
  private phase: 'cards' | 'play' | 'ending' = 'cards';
  private playT = 0;
  private map = false;
  /** Said once, over the room's own hint. */
  private note: { text: string; t: number } | null = null;
  private toldLaw = false;
  private bossMet = false;
  /** Gems to gather until the next area is there. */
  private hunt: TreasureHunt | null = null;
  /** A game that is played while the rest of it is painted
   * (`adventure2.openEarly`) shares this record with whoever loads its pictures,
   * and looks into it from room to room. */
  private art: Adventure2Art;

  constructor(
    private engine: EngineContext,
    private spec: Adventure2Spec,
    art: Adventure2Art | undefined,
    private estimateS: number,
    startAt = 0,
  ) {
    this.art = art ?? NO_ART;
    const { quest, palette } = spec;
    const scale = difficultyScale(spec.difficulty).fire;
    const setup = {
      areas: quest.areas.map((area) => area.rooms),
      law: quest.law,
      temper: quest.temper,
      seed: spec.seed,
      pace: scale,
      health: START_HEALTH + (scale < 1 ? 1 : scale > 1 ? -1 : 0),
      area: Math.min(startAt, quest.areas.length - 1),
      ...(startAt >= quest.areas.length
        ? { room: quest.areas.at(-1)!.rooms.findIndex(({ kind }) => kind === 'guardian') }
        : {}),
    };
    if (quest.idea === 'hook') this.hook = new HookSim(setup);
    this.sim = this.hook ?? new Adventure2Sim(setup);
    if (engine.attract)
      this.bot = this.hook
        ? new HookPilot(this.hook, { treasures: true })
        : new Pilot(this.sim, { treasures: true });
    this.view = new RoomView(
      engine,
      this.sim,
      new Look(this.art),
      {
        hero: palette[5] ?? '#ff8a3d',
        foe: palette[8] ?? '#c8504a',
        good: '#7fdc7c',
        gold: palette[13] ?? '#ffd75e',
      },
      quest.weapon,
    );
    this.hud = { score: 0, lives: 3, health: 0, maxHealth: 0, keys: 0, bombs: 0 };
    this.tellHud();
  }

  // ------------------------------------------------------------------- flow

  /** The demo's bot steps the rules itself (`keys`) and holds no buttons. */
  pilot(): HeldButtons | null {
    return this.lost ? null : {};
  }

  start(): void {
    this.engine.cards.show(
      this.spec.story.intro.map((line) => ({
        title: this.spec.meta.title,
        lines: [line],
        portrait: this.engine.portrait,
        artRole: 'intro' as const,
      })),
      () => this.arrive(),
    );
  }

  /** From the start of the area. */
  restart(): void {
    this.hunt = null;
    this.sim.restartArea();
    this.phase = 'play';
    this.view.death = null;
    this.settle();
  }

  /** The host does not count a hunt for gems as play. */
  get waitingForArt(): boolean {
    return this.hunt !== null;
  }

  dispose(): void {
    this.engine.music.stopSong();
  }

  get weather(): WeatherKind {
    return this.area().weather[this.sim.w] ?? 'none';
  }

  private area(): Adventure2Area {
    return this.spec.quest.areas[this.sim.area]!;
  }

  private arrive(): void {
    this.phase = 'cards';
    this.settle();
    this.view.look.grounds.leaveArea();
    this.engine.music.playJingle('levelIntro');
    const { name, line } = this.area();
    this.engine.cards.show([{ title: name, lines: [line], portrait: this.engine.portrait }], () => {
      this.engine.music.playSong('theme', SONGS[this.sim.area]);
      this.phase = 'play';
      if (this.hook) this.tellLaw();
      this.meetGuardian();
    });
  }

  /** Nothing left over from the room before; and what was painted since is worn
   * from here on. */
  private settle(): void {
    this.note = null;
    this.map = false;
    const { view, sim } = this;
    view.settle();
    view.wear(view.look.upTo(this.art, sim.area));
  }

  private meetGuardian(): void {
    if (!this.sim.guardian || this.bossMet) return;
    this.bossMet = true;
    this.phase = 'cards';
    this.engine.cards.show(
      [
        {
          title: this.spec.boss.name,
          lines: [this.spec.story.bossIntro],
          // The guardian speaks on its own card, so it is its face beside the words.
          portrait: this.view.look.guardianFace() ?? this.engine.portrait,
          artRole: 'boss',
        },
      ],
      () => {
        this.engine.music.playSong('boss');
        this.phase = 'play';
      },
    );
  }

  private fall(): void {
    this.hud.lives--;
    if (this.hud.lives >= 0) {
      this.sim.retry();
      this.settle();
      this.view.fadeIn();
      return;
    }
    this.phase = 'cards';
    this.engine.music.stopSong();
    this.engine.cards.show(
      this.spec.story.defeat.map((line) => ({
        lines: [line],
        portrait: this.engine.portraitDefeat,
        artRole: 'defeat' as const,
      })),
      () => {
        this.result = { outcome: 'lost', score: this.hud.score, timeBonusSeconds: 0 };
      },
    );
  }

  private win(): void {
    this.phase = 'cards';
    this.hud.score += this.spec.scoring.events.levelClear;
    this.engine.cards.show(
      this.spec.story.victory.map((line) => ({
        lines: [line],
        portrait: this.engine.portrait,
        artRole: 'victory' as const,
      })),
      () => {
        this.result = {
          outcome: 'won',
          score: this.hud.score,
          timeBonusSeconds: Math.max(0, Math.round(this.estimateS * 1.35 - this.playT)),
        };
      },
    );
  }

  // ----------------------------------------------------------------- update

  update(dt: number, input: InputSnapshot): void {
    this.view.tick(dt);
    if (this.note && (this.note.t -= dt) < 0) this.note = null;
    if (this.phase === 'ending') this.updateEnding(dt);
    if (this.phase !== 'play') return;
    if (input.SELECT.pressed) {
      this.map = !this.map;
      this.engine.sfx.play(this.map ? 'uiSelect' : 'uiBack');
    }
    if (this.map) {
      if (input.A.pressed || input.B.pressed) this.map = false;
      return;
    }
    if (this.view.sliding) {
      if (this.view.slideOn(dt)) this.meetGuardian();
      return;
    }
    if (!this.hunt) this.playT += dt;
    const { sim } = this;
    if (input.X.pressed && !sim.guardian && sim.hero.fallen <= 0) {
      sim.reset();
      this.settle();
      this.layGems();
      this.view.fadeIn();
      this.engine.sfx.play('uiBack');
      return;
    }
    const was = sim.ix;
    sim.step(dt, this.keys(input));
    const { events } = sim;
    sim.events = [];
    for (const event of events) this.happened(event);
    if (this.hunt) this.gather(dt, this.hunt);
    this.tellHud();
    if (sim.leftArea || this.hunt?.done) this.leave();
    else if (sim.over) this.fall();
    else if (sim.ix !== was) this.moveOn(was);
  }

  private keys(input: InputSnapshot): SimInput {
    if (this.bot) {
      try {
        return this.bot.input();
      } catch {
        this.lost = true;
        return STILL;
      }
    }
    return {
      x: Number(input.RIGHT.held) - Number(input.LEFT.held),
      y: Number(input.DOWN.held) - Number(input.UP.held),
      hit: input.B.pressed,
      tool: input.A.pressed || input.Y.pressed,
    };
  }

  private leave(): void {
    if (!this.hunt) {
      this.engine.sfx.play('win');
      const next = this.sim.area + 1;
      const coming = this.engine.lateArt?.prepareLevel(next);
      if (coming) {
        this.hunt = new TreasureHunt(next, coming);
        this.sim.shutIn();
        this.settle();
        this.layGems();
        return;
      }
    }
    this.hunt = null;
    this.hud.score += this.spec.scoring.events.levelClear;
    this.sim.nextArea();
    this.arrive();
  }

  private layGems(): void {
    const { hunt } = this.sim;
    if (hunt?.shut) hunt.gems = layGems(this.sim, !!this.hook, () => this.engine.rng.next());
  }

  private gather(dt: number, hunt: TreasureHunt): void {
    hunt.step(dt);
    const held = this.sim.hunt!;
    if (hunt.open && held.shut) this.sim.letOut();
    else if (held.shut && !held.gems.length) this.layGems();
  }

  private moveOn(from: number): void {
    this.settle();
    this.hud.boss = undefined;
    if (!this.view.moveOn(from, this.area().rooms)) this.meetGuardian();
  }

  private updateEnding(dt: number): void {
    const { view } = this;
    const { death } = view;
    if (!death) return;
    const { pops, blast, done } = death.step(dt);
    for (const pop of pops) {
      this.engine.sfx.play('hit');
      this.engine.shake(90, pop.big ? 3 : 1.5);
      view.burst(pop.x, pop.y, pop.big ? 12 : 6, '#ffcf6a', 80);
    }
    if (blast) {
      this.engine.sfx.play('adventure2:slam');
      this.engine.sfx.play('die');
      this.engine.shake(500, 7);
      const b = this.sim.guardian!;
      view.burst(b.x, b.y, 40, '#ffe9a8', 190, 0.9);
    }
    if (!done) return;
    view.death = null;
    this.win();
  }

  // ------------------------------------------------------------ what happens

  private happened(e: SimEvent): void {
    const { engine } = this;
    const { events } = this.spec.scoring;
    this.view.happened(e);
    switch (e.type) {
      case 'wound':
        if (e.big) this.hud.score += events.bossHit;
        break;
      case 'down':
      case 'fall':
        this.hud.score += events.enemyKill;
        break;
      case 'cross':
        this.tellLaw();
        break;
      case 'item':
        this.hud.score += events.pickup;
        this.found(e.item!);
        break;
      case 'heart':
        this.hud.score += events.pickup;
        break;
      case 'gem':
        this.hunt!.count++;
        break;
      case 'win':
        engine.music.stopSong();
        this.hud.boss = undefined;
        this.phase = 'ending';
        this.view.death = new BossDeath({ x: e.x - 20, y: e.y - 36, w: 40, h: 48 }, () =>
          engine.rng.next(),
        );
        break;
      default:
    }
  }

  private found(what: NonNullable<SimEvent['item']>): void {
    const { tool, shard, names } = this.spec.quest;
    if (what === 'treasure')
      this.tell('Your strength grows: one more heart, and all of them full.');
    if (what === 'shard') {
      const left = this.sim.shardsWanted - this.sim.shards;
      this.tell(
        left > 0
          ? `${shard} found. ${left} more to find.`
          : `${shard} found, and that is all of them: to the gate!`,
      );
    }
    if (what !== 'tool') return;
    this.phase = 'cards';
    this.engine.cards.show(
      [
        {
          title: tool,
          lines: this.hook
            ? [
                'Press (A) to throw it the way you face.',
                'What stands fast pulls you to it. What does not comes to you.',
              ]
            : [
                `Press (A) to cross between ${names[0]} and ${names[1]} wherever you stand.`,
                'You need ground under you on the other side.',
              ],
          portrait: this.engine.portrait,
        },
      ],
      () => {
        this.phase = 'play';
      },
    );
  }

  private tell(text: string, seconds = 5): void {
    this.note = { text, t: seconds };
  }

  private tellLaw(): void {
    const { law, names } = this.spec.quest;
    if (this.toldLaw || (this.sim.w === 0 && !this.hook)) return;
    this.toldLaw = true;
    // Of the world where it holds: the other one, or the only one.
    const there = names.at(-1)!;
    const lines = {
      calm: '',
      breath: `There is no air in ${there}. Cross back before yours runs out.`,
      ice: `The ground of ${there} is slick. Mind the edges.`,
      slow: `In ${there} all is slow, but for you.`,
      gale: `The wind of ${there} comes and goes, and pushes whoever walks.`,
      dark: `${there} is dark. Posts and rings show a light.`,
    };
    if (lines[law]) this.tell(lines[law], 6);
  }

  /** What the strip under the room says when nothing else is to be said. */
  private hint(): string {
    const { sim } = this;
    const { names, shard } = this.spec.quest;
    const { room, guardian } = sim;
    if (sim.won) return '';
    if (this.hook) return this.hookHint(this.hook);
    const there = names[other(sim.w)];
    if (guardian) {
      if (guardian.state === 'raise' && guardian.w === sim.w)
        return `It will strike all of ${names[sim.w]}. (A) takes you out of it!`;
      if (guardian.state !== 'stuck') return 'Nothing hurts it here. Wait for its blow.';
      return guardian.w === sim.w
        ? `It is stuck. Its heart is in ${there}: (A)`
        : 'Now! Strike the heart!';
    }
    if (this.sim.law === 'breath' && sim.w === 1 && sim.air < BREATH_S * 0.4)
      return `Back to ${names[0]}, and breathe!`;
    const { bars } = room;
    if (room.back && !sim.item) return 'The pool leads back.';
    if (bars && !sim.open()) {
      if (bars === 'foes') return `The bars lift when no foe is left, here or in ${there}.`;
      if (bars === 'plates')
        return 'Push a stone onto every plate and the bars lift. (X) sets the room right.';
      return `${shard}: ${sim.shards} of ${sim.shardsWanted}. The gate wants them all. Try the other doors.`;
    }
    if (sim.isDone()) return '';
    if (room.kind === 'stone' || room.kind === 'bridge')
      return `A stone stands in both worlds, and fills a drop. (X) sets the room right.`;
    if (room.kind === 'shield')
      return 'A shield covers the front only. Cross over, and come up behind.';
    if (!sim.hasTool)
      return `The way is shut here. A pool takes you to ${there}, where it may not be.`;
    return sim.area === 1 ? `(A) takes you to ${there}, wherever there is ground.` : '';
  }

  private hookHint(sim: HookSim): string {
    const { shard, tool } = this.spec.quest;
    const { room, guardian: b } = sim;
    const reset = '(X) sets the room right.';
    if (b) {
      if (b.hp <= 0)
        return b.state === 'reel'
          ? 'Get a drop between you, and hook it in: (A)'
          : 'It is worn out. Let it run up to a drop, and hook it in from across.';
      if (b.state === 'reel')
        return b.bare ? 'Now! Strike!' : 'It is dazed. Hook its armour off: (A)';
      if (b.state === 'aim' || b.state === 'charge') return 'Here it comes. Out of its way!';
      return 'Nothing gets through its armour. Let it charge, and run into something.';
    }
    const { bars } = room;
    if (room.back && !sim.item) return 'The hatch leads back.';
    if (bars && !sim.open()) {
      if (bars === 'foes')
        return room.kind === 'shield'
          ? 'Hook the shield out of its hands: (A). Then strike.'
          : 'Hook them off their feet: (A). Over a drop, down they go.';
      if (bars === 'plates')
        return `A crate comes toward you till something stops it. The plate wants it. ${reset}`;
      if (bars === 'rings') return 'Hook the ring in the wall, and the bars lift.';
      return `${shard}: ${sim.shards} of ${sim.shardsWanted}. The gate wants them all. Try the other doors.`;
    }
    if (sim.isDone()) return '';
    if (room.kind === 'fill')
      return `Hook a crate, and it fills the drop it is pulled into. ${reset}`;
    if (!sim.hasTool)
      return `No way over that drop without ${/^(the|an?) /i.test(tool) ? tool : `the ${tool}`}.`;
    return sim.area === 0 ? 'Face a post on the far side and press (A).' : '';
  }

  private tellHud(): void {
    const { sim, hud } = this;
    hud.health = sim.health;
    hud.maxHealth = sim.maxHealth;
    hud.boss =
      sim.guardian && !sim.won
        ? { hp: sim.guardian.hp, maxHp: sim.guardian.max, name: this.spec.boss.name }
        : undefined;
  }

  // ----------------------------------------------------------------- render

  render(): void {
    this.view.render();
  }

  renderHud(): void {
    const r = this.engine.renderer;
    const { sim, hud } = this;
    const { scene, look } = this.view;
    const { theme } = r;
    // The theme's band lets what is under it through: nothing may be.
    for (const colour of ['#000000', theme.hudBand]) {
      r.rect(0, 0, W, TOP, colour);
      r.rect(0, BOTTOM, W, H - BOTTOM, colour);
    }
    r.rect(0, TOP - 1, W, 1, theme.panelBorder);
    r.rect(0, BOTTOM, W, 1, theme.panelBorder);
    for (let n = 0; n < hud.maxHealth; n++)
      scene.heart(12 + n * 13, 11, 1.05, n < hud.health ? undefined : '#3a3c44');
    r.text(`x${Math.max(0, hud.lives)}`, 18 + hud.maxHealth * 13, 7, theme.dim);
    r.text(String(hud.score).padStart(6, '0'), W / 2, 7, theme.heading, { align: 'center' });
    const name = this.spec.quest.names[sim.w]!;
    r.text(name, W - (this.hook ? 8 : 24), sim.law === 'breath' ? 4 : 7, theme.text, {
      align: 'right',
    });
    if (!this.hook) this.moon(W - 12, 11);
    if (sim.law === 'breath') this.meter(W - 24 - 64, 14, 64, sim.air / BREATH_S, look.glow[1]);
    if (hud.boss) {
      const w = 220;
      const x = (W - w) / 2;
      // It lets the hero through who fights beneath it.
      const { ctx } = this.engine.renderer;
      const { hero } = sim;
      const under = hero.y < 62 && Math.abs(hero.x - W / 2) < w / 2 + 12;
      ctx.globalAlpha = under ? 0.3 : 1;
      r.rect(x - 2, TOP + 5, w + 4, 18, '#000000aa');
      r.text(hud.boss.name, W / 2, TOP + 7, theme.bossName, { align: 'center' });
      this.meter(x + 2, TOP + 17, w - 4, hud.boss.hp / hud.boss.maxHp, theme.danger);
      ctx.globalAlpha = 1;
    }
    // In the last fight only what it is doing matters.
    const note = sim.guardian ? null : this.note;
    const text = note?.text ?? this.hint();
    const lines =
      this.hunt && !note
        ? this.hunt.lines(this.spec.quest.areas[this.hunt.next]!.name)
        : text
          ? twoLines(text, HINT_WIDTH)
          : [this.area().name];
    const colour = note || hud.boss || this.hunt ? theme.heading : text ? theme.text : theme.dim;
    lines.forEach((line, n) => {
      r.text(line, W / 2, BOTTOM + (lines.length > 1 ? 3 + n * 10 : 8), colour, {
        align: 'center',
      });
    });
    if (this.map) this.drawMap();
  }

  /** Which world this is, as a disc in that world's light. */
  private moon(x: number, y: number): void {
    const { ctx } = this.engine.renderer;
    const { w } = this.sim;
    const disc = (a: number, b: number, radius: number, colour: string) => {
      ctx.fillStyle = colour;
      ctx.beginPath();
      ctx.arc(a, b, radius, 0, Math.PI * 2);
      ctx.fill();
    };
    disc(x, y, 6, this.view.look.glow[w]);
    if (w) disc(x + 3, y - 1.6, 5, '#000000');
  }

  private meter(x: number, y: number, w: number, part: number, colour: string): void {
    const r = this.engine.renderer;
    r.rect(x, y, w, 4, r.theme.barBg);
    if (part > 0) r.rect(x, y, Math.max(1, w * part), 4, colour);
  }

  private drawMap(): void {
    const r = this.engine.renderer;
    const { sim } = this;
    const { name, rooms } = this.area();
    const [cw, ch] = [84, 42];
    const [left, top] = [W / 2 - cw - 6, 92];
    r.dim(0.72);
    r.text(name, W / 2, 62, r.theme.heading, { align: 'center' });
    const middle = (cellAt: Adventure2Area['rooms'][number]['cell']) => ({
      x: left + cellAt[0] * (cw + 12) + cw / 2,
      y: top + cellAt[1] * (ch + 12) + ch / 2,
    });
    // The ways between them first, so the rooms lie over their ends.
    rooms.forEach((room, ix) => {
      if (!sim.hasSeen(ix)) return;
      for (const door of room.doors) {
        if (door.to < 0) continue;
        const [dx, dy] = WAYS[door.side];
        const { x, y } = middle(room.cell);
        const [nx, ny] = [x + (dx * (cw + 12)) / 2, y + (dy * (ch + 12)) / 2];
        r.rect(nx - 8, ny - 8, 16, 16, r.theme.dim);
      }
    });
    rooms.forEach((room, ix) => {
      const { x, y } = middle(room.cell);
      const here = ix === sim.ix;
      const seen = sim.hasSeen(ix);
      const near = rooms.some((q, n) => sim.hasSeen(n) && q.doors.some((door) => door.to === ix));
      if (!seen && !near) return;
      r.rect(x - cw / 2, y - ch / 2, cw, ch, seen ? r.theme.barMid : r.theme.barBg);
      r.frame(
        x - cw / 2,
        y - ch / 2,
        cw,
        ch,
        here ? r.theme.heading : r.theme.panelBorder,
        here ? 2 : 1,
      );
      const label = here
        ? 'you'
        : !seen
          ? '?'
          : room.guardian
            ? 'lair'
            : sim.isDone(ix)
              ? ''
              : '...';
      if (label)
        r.text(label, x, y - 4, here ? r.theme.heading : r.theme.text, { align: 'center' });
    });
    const foot = top + ADVENTURE2_AREA_ROWS * (ch + 12) + 4;
    r.text(`${sim.area + 1} of ${this.spec.quest.areas.length}`, W / 2, foot, r.theme.dim, {
      align: 'center',
    });
  }
}
