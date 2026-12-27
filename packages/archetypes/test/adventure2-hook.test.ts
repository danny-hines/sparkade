// The grappling-hook adventure: its rooms are proven, a bot plays whole games of
// them by the real rules, and the hook does what the rooms count on.
import { describe, expect, it } from 'vitest';
import { ADVENTURE2_LAWS, type Adventure2Law, type Adventure2Room } from '@sparkade/shared';
import { checkRoom, dungeonSeconds, hasToolIn, makeDungeon } from '../src/adventure2/dungeon';
import { HookPilot } from '../src/adventure2/hook-pilot';
import { HookSim } from '../src/adventure2/hook-sim';
import { findHookWay } from '../src/adventure2/hook-solve';
import { playThrough } from '../src/adventure2/pilot';
import { at } from '../src/adventure2/tiles';

const games = ADVENTURE2_LAWS.hook.map((law, n) => {
  const seed = [11, 222, 3333, 44444][n]!;
  return { seed, law, areas: makeDungeon(seed, law, 'hook') };
});
const simOf = (areas: Adventure2Room[][], law: Adventure2Law = 'calm') =>
  new HookSim({ areas, law, temper: 'embers', seed: 1 });

describe.each(games)('hook dungeon of seed $seed ($law)', ({ seed, law, areas }) => {
  it('is the same dungeon every time, in one world', () => {
    expect(makeDungeon(seed, law, 'hook')).toEqual(areas);
    expect(areas).toHaveLength(3);
    for (const room of areas.flat()) expect(room.worlds, room.kind).toHaveLength(1);
    const all = areas.flat();
    expect(all.filter((r) => r.item?.what === 'tool')).toHaveLength(1);
    expect(all.filter((r) => r.guardian)).toHaveLength(1);
    expect(dungeonSeconds(areas)).toBeGreaterThan(240);
  });

  it('lets every room be passed, and none without the hook', () => {
    for (const [area, rooms] of areas.entries())
      for (const [n, room] of rooms.entries()) {
        const tool = hasToolIn('hook', area, n);
        const name = `${room.kind} in area ${area}`;
        expect(checkRoom(room, tool, law), name).toMatchObject({ ok: true });
        const on = room.doors.findIndex((door) => door.on);
        if (on < 0 || room.kind === 'hub' || room.guardian || room.bars === 'foes') continue;
        expect(findHookWay(room, { hooking: false, tool, to: { door: on } }), name).toBeNull();
      }
  });

  it('can be played from start to end by its real rules', () => {
    const sim = simOf(areas, law);
    const pilot = playThrough(sim, {}, new HookPilot(sim, { treasures: seed % 2 === 0 }));
    expect(sim.won, `stopped in room ${pilot.lastRoom}`).toBe(true);
  });
});

describe('the hook', () => {
  const room = (rows: string[], more: Partial<Adventure2Room> = {}) =>
    ({
      kind: 'gaps',
      cell: { x: 0, y: 0 },
      worlds: [
        Array.from({ length: 16 }, (_, y) =>
          y === 0 || y === 15 ? '#'.repeat(32) : `#${(rows[y - 1] ?? '').padEnd(30, '.')}#`,
        ),
      ],
      start: { x: 3, y: 3 },
      doors: [],
      pools: [],
      posts: [],
      rings: [],
      stones: [],
      plates: [],
      foes: [],
      turrets: [],
      hearts: [],
      ...more,
    }) as Adventure2Room;
  const still = { x: 0, y: 0, hit: false, tool: false };
  const run = (sim: HookSim, seconds: number, input: Partial<typeof still> = {}) => {
    for (let t = 0; t < seconds; t += 1 / 60) sim.step(1 / 60, { ...still, ...input });
  };
  /** Faces a way, throws, and waits for whatever comes of it. */
  const hookOn = (one: Adventure2Room, seconds = 1.2, x = 1, y = 0) => {
    const sim = simOf([[one]]);
    sim.hasTool = true;
    Object.assign(sim.hero, { fx: x, fy: y });
    sim.step(1 / 60, { ...still, tool: true });
    run(sim, seconds);
    return sim;
  };
  const drop = ['', '', '...~~~~'];

  it('carries its hero over a drop to a post, and not without it', () => {
    const over = room([drop[0]!, drop[1]!, drop[2]!], { posts: [{ x: 9, y: 3 }] });
    const sim = hookOn(over);
    expect(sim.hero.x).toBeGreaterThan(at(7));
    expect(sim.health).toBe(sim.maxHealth);
    const bare = simOf([[over]]);
    bare.step(1 / 60, { ...still, tool: true });
    run(bare, 1.2);
    expect(bare.hero.x).toBeLessThan(at(4));
  });

  it('is stopped by a wall, and comes back empty', () => {
    const wall = Array.from({ length: 14 }, () => '....#');
    const sim = hookOn(room(wall, { posts: [{ x: 9, y: 3 }] }));
    expect(sim.hero.x).toBeLessThan(at(4));
    expect(sim.line).toBeNull();
  });

  it('pulls a crate till it stops at whoever pulls, and never into them', () => {
    const sim = hookOn(room([], { stones: [{ x: 9, y: 3 }] }));
    const [stone] = sim.stones;
    expect(stone!.y).toBe(3);
    expect(Math.abs(at(stone!.x) - sim.hero.x)).toBeGreaterThan(13);
    expect(stone!.x).toBeLessThan(6);
    // Nobody is held fast by it: there is a way off.
    const { x } = sim.hero;
    run(sim, 0.4, { x: -1 });
    expect(sim.hero.x).toBeLessThan(x - 10);
  });

  it('fills a drop with a crate, until the room is set right', () => {
    const sim = hookOn(room(['', '', '....~'], { stones: [{ x: 9, y: 3 }] }));
    expect(sim.stones).toHaveLength(0);
    expect(sim.isDrop(0, 5, 3)).toBe(false);
    sim.reset();
    expect(sim.stones).toHaveLength(1);
    expect(sim.isDrop(0, 5, 3)).toBe(true);
  });

  it('takes a shield away before anything else', () => {
    const foe = { kind: 'shield', x: 7, y: 3, w: 0 } as const;
    const sim = hookOn(room([], { foes: [foe] }), 0.4);
    expect(sim.foes[0]!.shielded).toBe(false);
  });

  it('pulls a foe into a drop that lies between', () => {
    const pit = ['', '...~~~', '...~~~', '...~~~'];
    const sim = hookOn(room(pit, { foes: [{ kind: 'grunt', x: 9, y: 3, w: 0 }] }), 1.5);
    expect(sim.foes).toHaveLength(0);
    expect(sim.health).toBe(sim.maxHealth);
  });

  it('lifts the bars once its rings are pulled', () => {
    const held = room([], { rings: [{ x: 3, y: 0 }], bars: 'rings' });
    const sim = hookOn(held, 1, 0, -1);
    expect(sim.pulled.size).toBe(1);
    expect(sim.open()).toBe(true);
    expect(simOf([[held]]).open()).toBe(false);
  });
});
