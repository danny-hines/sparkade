import { describe, expect, it } from 'vitest';
import {
  ADVENTURE2_LAWS,
  ADVENTURE2_TEMPERS,
  type Adventure2Law,
  type Adventure2Room,
  type Adventure2Temper,
} from '@sparkade/shared';
import { checkRoom, dungeonSeconds, makeDungeon } from '../src/adventure2/dungeon';
import { HookPilot } from '../src/adventure2/hook-pilot';
import { HookSim } from '../src/adventure2/hook-sim';
import { Pilot, playThrough } from '../src/adventure2/pilot';
import { Adventure2Sim } from '../src/adventure2/sim';
import { findWay } from '../src/adventure2/solve';
import { doorTiles, tileAt } from '../src/adventure2/tiles';

const games = [11, 222, 3333, 44444].map((seed, n) => {
  const law = ADVENTURE2_LAWS.worlds[n]!;
  const temper = ADVENTURE2_TEMPERS[n % ADVENTURE2_TEMPERS.length]!;
  return { seed, law, temper, areas: makeDungeon(seed, law) };
});
const simOf = (
  areas: Adventure2Room[][],
  law: Adventure2Law,
  temper: Adventure2Temper = 'embers',
) => new Adventure2Sim({ areas, law, temper, seed: 1 });

describe.each(games)('adventure2 dungeon of seed $seed ($law)', ({ seed, law, temper, areas }) => {
  it('is the same dungeon every time', () => {
    expect(makeDungeon(seed, law)).toEqual(areas);
  });

  it('holds three areas: a tool, shards and a guardian', () => {
    expect(areas).toHaveLength(3);
    for (const rooms of areas) expect(rooms.length).toBeLessThanOrEqual(6);
    const all = areas.flat();
    expect(all.filter((r) => r.item?.what === 'tool')).toHaveLength(1);
    expect(all.filter((r) => r.guardian)).toHaveLength(1);
    expect(areas[2]!.some((r) => r.guardian)).toBe(true);
    expect(all.filter((r) => r.item?.what === 'shard').length).toBeGreaterThanOrEqual(2);
    expect(dungeonSeconds(areas)).toBeGreaterThan(240);
  });

  it('never lets a room be passed without both worlds', () => {
    let area = 0;
    for (const rooms of areas) {
      for (const room of rooms) {
        const tool = area > 0;
        expect(checkRoom(room, tool, law), `${room.kind} in area ${area}`).toMatchObject({
          ok: true,
        });
        const on = room.doors.findIndex((door) => door.on);
        if (on < 0 || room.kind === 'hub' || room.guardian) continue;
        // The proof itself, put plainly: the way on is closed to who stays put.
        expect(findWay(room, { crossing: false, tool, to: { door: on } }), room.kind).toBeNull();
      }
      area++;
    }
  });

  it('joins its rooms by doors that meet', () => {
    const opposite = { n: 's', s: 'n', e: 'w', w: 'e' } as const;
    for (const rooms of areas)
      for (const [n, room] of rooms.entries())
        for (const door of room.doors) {
          for (const { x, y } of doorTiles(door)) expect(tileAt(room, 0, x, y)).not.toBe('#');
          if (door.to < 0) continue;
          const back = rooms[door.to]!.doors.find((d) => d.to === n);
          expect(back).toMatchObject({ side: opposite[door.side], at: door.at });
        }
  });

  it('can be played from start to end by its real rules', () => {
    const sim = new Adventure2Sim({ areas, law, temper, seed });
    const pilot = playThrough(sim, { treasures: seed % 2 === 0 });
    expect(sim.won, `stopped in room ${pilot.lastRoom}`).toBe(true);
    expect(sim.falls).toBeLessThan(4);
  });
});

describe('the bot of the title screen', () => {
  // A walk shows its first step again after every stop, however short.
  it.each(['worlds', 'hook'] as const)('walks on like a player (%s)', (idea) => {
    const law = 'calm';
    const setup = { areas: makeDungeon(11, law, idea), law, temper: 'embers', seed: 11 } as const;
    const sim = idea === 'hook' ? new HookSim(setup) : new Adventure2Sim(setup);
    const bot = sim instanceof HookSim ? new HookPilot(sim) : new Pilot(sim);
    const p = () => sim.hero;
    const across = () => Math.abs(p().fx) >= Math.abs(p().fy) * 0.9;
    const way = () => (across() ? (p().fx < 0 ? 'left' : 'right') : p().fy > 0 ? 'down' : 'up');
    let [walked, stops, still, back, since] = [0, 0, 0, 0, 99];
    let ways = ['', ''];
    while (sim.time < 60 && !sim.leftArea && !sim.over) {
      sim.step(1 / 60, bot.input());
      sim.events.length = 0;
      if (p().walk > 0) {
        walked += 1 / 60;
        if (still && still < 6) stops++;
        still = 0;
      } else still++;
      since++;
      if (way() === ways[1]) continue;
      if (way() === ways[0] && since < 9) back++;
      ways = [ways[1]!, way()];
      since = 0;
    }
    expect(walked).toBeGreaterThan(10);
    expect(stops / walked, 'short stops a second').toBeLessThan(1);
    expect(back / walked, 'turns to and fro a second').toBeLessThan(0.3);
  });
});

describe('adventure2 rules', () => {
  const room = (rows0: string[], rows1: string[], more: Partial<Adventure2Room> = {}) => {
    const fill = (rows: string[]) =>
      Array.from({ length: 16 }, (_, y) => {
        const row = rows[y - 1] ?? '.'.repeat(30);
        return y === 0 || y === 15 ? '#'.repeat(32) : `#${row.padEnd(30, '.')}#`;
      });
    return {
      kind: 'wall',
      cell: { x: 0, y: 0 },
      worlds: [fill(rows0), fill(rows1)],
      start: { x: 3, y: 3 },
      doors: [],
      pools: [],
      stones: [],
      plates: [],
      foes: [],
      turrets: [],
      hearts: [],
      ...more,
    } as Adventure2Room;
  };
  const still = { x: 0, y: 0, hit: false, tool: false };
  const run = (sim: Adventure2Sim, seconds: number, input: Partial<typeof still>) => {
    for (let t = 0; t < seconds; t += 1 / 60) sim.step(1 / 60, { ...still, ...input });
  };

  it('crosses with the tool only, and never into a wall', () => {
    const open = simOf([[room([], [])]], 'calm');
    open.step(1 / 60, { ...still, tool: true });
    expect(open.w).toBe(0);
    open.hasTool = true;
    open.step(1 / 60, { ...still, tool: true });
    run(open, 0.3, {});
    expect(open.w).toBe(0); // the first press was within a moment of the last
    open.step(1 / 60, { ...still, tool: true });
    expect(open.w).toBe(1);

    const solid = Array.from({ length: 14 }, () => '#'.repeat(30));
    const shut = simOf([[room([], solid)]], 'calm');
    shut.hasTool = true;
    shut.step(1 / 60, { ...still, tool: true });
    expect(shut.w).toBe(0);
  });

  it('crosses by a pool without the tool, once a visit', () => {
    const sim = simOf([[room([], [], { pools: [{ x: 6, y: 3 }] })]], 'calm');
    run(sim, 0.6, { x: 1 });
    expect(sim.w).toBe(1);
    run(sim, 0.5, { x: 1 });
    expect(sim.w).toBe(1);
  });

  it('gets going on ice, and slides on after', () => {
    const sim = simOf([[room([], [])]], 'ice');
    sim.w = 1;
    const x = sim.hero.x;
    run(sim, 1, { x: 1 });
    expect(sim.hero.x).toBeGreaterThan(x + 50);
    const at = sim.hero.x;
    run(sim, 0.5, {});
    expect(sim.hero.x).toBeGreaterThan(at + 8);
  });

  it('runs out of breath in the other world and gets it back in this one', () => {
    const sim = simOf([[room([], [])]], 'breath');
    sim.w = 1;
    run(sim, 8, {});
    expect(sim.health).toBe(5);
    run(sim, 2, {});
    expect(sim.health).toBe(4);
    sim.w = 0;
    run(sim, 3, {});
    expect(sim.air).toBeGreaterThan(8);
    expect(sim.health).toBe(4);
  });

  it('pushes a stone into a drop and makes ground of it', () => {
    const drop = ['', '', '.....~'];
    const sim = simOf([[room(drop, drop, { stones: [{ x: 5, y: 3 }] })]], 'calm');
    run(sim, 1.2, { x: 1 });
    expect(sim.stones).toHaveLength(0);
    expect(sim.isDrop(0, 6, 3)).toBe(false);
    sim.reset();
    expect(sim.stones).toHaveLength(1);
    expect(sim.isDrop(0, 6, 3)).toBe(true);
  });

  it('is stopped by a shield from the front only', () => {
    const foe = { kind: 'shield', x: 5, y: 3, w: 0 } as const;
    const sim = simOf([[room([], [], { foes: [foe] })]], 'calm');
    sim.step(1 / 60, { ...still, x: 1, hit: true });
    run(sim, 0.2, {});
    expect(sim.foes[0]!.hp).toBe(3);
    run(sim, 0.4, {});
    Object.assign(sim.foes[0]!, { face: 0, x: sim.hero.x + 18, y: sim.hero.y, notice: 9 });
    sim.step(1 / 60, { ...still, x: 1, hit: true });
    run(sim, 0.2, {});
    expect(sim.foes[0]!.hp).toBe(2);
  });

  it('bares the guardian to the other world only', () => {
    const last = room([], [], { guardian: { x: 8, y: 3 }, kind: 'guardian' });
    const sim = simOf([[last]], 'calm');
    sim.hasTool = true;
    const b = sim.guardian!;
    Object.assign(b, { state: 'stuck', t: 0, x: sim.hero.x + 24, y: sim.hero.y });
    sim.step(1 / 60, { ...still, x: 1, hit: true });
    run(sim, 0.25, {});
    expect(b.hp).toBe(9);
    sim.w = 1;
    run(sim, 0.1, {});
    sim.step(1 / 60, { ...still, x: 1, hit: true });
    run(sim, 0.2, {});
    expect(b.hp).toBe(8);
  });
});
