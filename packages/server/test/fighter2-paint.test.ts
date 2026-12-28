// How a V2 fighter's painter is asked, checked and asked again. No provider:
// the painter here is a function.
import { describe, expect, it } from 'vitest';
import type { DesignDoc } from '@sparkade/shared';
import { NECK_UP } from '../src/assets/character-pipelines/prompts';
import { boardStandIn, sheetStandIn } from '../src/assets/fighter2-standins';
import type { Fighter2World } from '../src/pipeline/fighter2-world';
import {
  FIGHTER2_WORLD_SCHEMA,
  castInto,
  fighter2WorldPrompt,
  mixesOf,
  settledWorld,
  voiceFor,
  worldFromDesign,
} from '../src/pipeline/fighter2-world';
import { shooter2MusicAsk } from '../src/pipeline/shooter2-music';
import { FIGHTER2_LOOKS, FIGHTER2_LOOK_NAMES, looksFor } from '../src/pipeline/fighter2-looks';
import { best, mockFighter2Painting, paintFighter2 } from '../src/pipeline/fighter2-paint';
import {
  arenaPrompt,
  boardPrompt,
  briefOf,
  coverPrompt,
  fightCardPrompt,
  sheetPrompt,
} from '../src/pipeline/fighter2-prompts';
import { boardsFor } from '../src/assets/fighter2-boards';
import type { PaintedFrame } from '../src/assets/fighter2-frames';
import type { PaintAsk, PaintKit } from '../src/pipeline/painting';

const design = {
  title: 'Midnight Oven',
  tagline: 'A baker fights for the harbour',
  heroConcept: 'a cheerful baker in a teal jacket',
  fighterStyle: 'rushdown',
  levelPlan: [
    { name: 'Fish Market', summary: 'wet crates and lanterns' },
    { name: 'Rope Yard', summary: 'coils of rope under a crane' },
    { name: 'Lighthouse', summary: 'a gallery above the sea' },
    { name: 'The Old Ship', summary: 'the deck of a galleon' },
  ],
  musicBrief: { bpm: 120, key: 'A minor', themeMood: 'salty brass', bossMood: 'storm drums' },
} as unknown as DesignDoc;

describe('the world of a V2 fighter', () => {
  it('is whole when the model answers nothing, and keeps to the rules when it does', () => {
    const plain = worldFromDesign(design);
    expect(settledWorld(null, design)).toEqual(plain);
    const heavy = { name: 'Rook', body: 'heavy' };
    const world = settledWorld(
      {
        look: 'anime',
        rivals: {
          opponent1: heavy,
          opponent2: heavy,
          opponent3: heavy,
          boss: { ...heavy, name: 'Tide' },
        },
      },
      design,
    );
    expect(FIGHTER2_LOOKS[world.look].offered).toBe(true);
    const rivals = Object.values(world.rivals);
    expect(rivals.filter(({ body }) => body === 'heavy')).toHaveLength(2);
    expect(world.rivals.boss).toMatchObject({ name: 'TIDE', body: 'heavy' });
    expect(new Set(rivals.map(({ name }) => name)).size).toBe(4);
    expect(mixesOf(world).player.body).toBe('lean');
    expect(mixesOf(world).boss.body).toBe('heavy');
  });

  it('is fought to in a minor key and never to a merry tune', () => {
    const music = {
      level1: {
        mood: 'Light festive pentatonic bounce with a cheerful flute over hand drums',
        bpm: 100,
        key: 'D major',
      },
      level2: { mood: 'Playful, happy', bpm: 130, key: 'Bb major' },
      level3: { mood: 'grim war drums and low strings', bpm: 145, key: 'f# Minor' },
      boss: { mood: 'pounding drums, distorted bass', bpm: 155, key: 'the darkest one' },
    };
    const world = settledWorld({ music }, design);
    expect(world.music.level1).toEqual({
      mood: 'pentatonic with a over hand drums',
      bpm: 120,
      key: 'D minor',
    });
    expect(world.music.level2.mood).toMatch(/drums/);
    expect(world.music.level2.key).toBe('Bb minor');
    expect(world.music.level3).toEqual({ ...music.level3, key: 'F# minor' });
    expect(world.music.boss.key).toBe('D minor');
    for (const track of Object.values(worldFromDesign(design).music))
      expect(track.key).toBe('A minor');
    const fight = shooter2MusicAsk(world.music, 'level1', false, 'versus');
    expect(fight.prompt).toMatch(/battle music for a martial arts fighting game.*D minor.*loop/);
    expect(fight.prompt).not.toMatch(/heroic|soaring|catchy/);
    // What the shooters are asked for has not changed, nor what they stored.
    const flight = shooter2MusicAsk(world.music, 'level1', false, 'horizontal');
    expect(flight.prompt).toContain('horizontal-scrolling arcade shoot-em-up');
    expect(flight.promptSha256).not.toBe(fight.promptSha256);
  });

  it('gives everyone a voice that fits who they are', () => {
    expect(voiceFor('a wiry woman of about sixty with grey hair')).toBe('womanLow');
    expect(voiceFor('a young woman with a quick smile')).toBe('woman');
    expect(voiceFor('a lean man of about twenty-five')).toBe('man');
    expect(voiceFor('a tall man in his late fifties')).toBe('manRough');
    expect(voiceFor('a huge broad man', true)).toBe('giant');
    expect(voiceFor('a battered boxing robot with one red eye', true)).toBe('robot');
    const world = settledWorld(
      {
        player: { voice: 'womanLow' },
        rivals: {
          opponent1: { who: 'a brass automaton with a round head and lamps for eyes', voice: 'x' },
          boss: { voice: 'giant' },
        },
      },
      design,
    );
    expect(world.player.voice).toBe('womanLow');
    expect(world.rivals.opponent1.voice).toBe('robot');
    expect(world.rivals.boss.voice).toBe('giant');
  });

  it('never gives the player a heavy body, however the game was written', () => {
    const who = { name: 'X', visualConcept: 'x', build: 'heavy' };
    const spec = { player: who, boss: who, levels: [1, 2, 3].map(() => ({ opponent: who })) };
    const cast = castInto(spec as never, worldFromDesign(design));
    expect(cast.player.build).toBe('balanced');
    expect(cast.levels[1]!.opponent).toMatchObject({ name: 'GRANITE', build: 'heavy' });
    expect(cast.boss).toMatchObject({ name: 'THE CHAMPION', build: 'balanced' });
  });

  it('offers only looks somebody has seen painted, and others to other games', () => {
    expect(FIGHTER2_WORLD_SCHEMA).toMatchObject({
      properties: { look: { enum: FIGHTER2_LOOK_NAMES } },
    });
    expect(fighter2WorldPrompt(design).user).toContain('painted: ');
    expect(fighter2WorldPrompt(design).user).not.toContain('realistic: ');
    for (let seed = 0; seed < 9; seed++) expect(looksFor(seed)).toEqual(['painted']);
    expect(
      new Set([0, 1, 2, 3, 4].map((seed) => looksFor(seed, FIGHTER2_LOOK_NAMES)[0])).size,
    ).toBe(5);
  });

  it('sends the player to fight in what they wear on their head', () => {
    const world = worldFromDesign(design);
    const brief = briefOf(world, 'player', true);
    const [board] = boardsFor(mixesOf(world).player);
    expect(sheetPrompt(brief, true)).toContain(NECK_UP);
    for (const prompt of [sheetPrompt(brief, true), boardPrompt(board!, brief, true, [])]) {
      expect(prompt).toMatch(/headwear they are shown in stays on/);
      expect(prompt).not.toMatch(/bare-headed|no hat/i);
    }
    expect(boardPrompt(board!, brief, true, [])).toMatch(/headwear in the photo stays on/);
    expect(sheetPrompt(briefOf(world, 'player'), false)).toContain('Bare-headed: no hat');
    expect(briefOf(world, 'boss').outfit).not.toMatch(/head/i);
  });

  it('paints everything in a game in its one look', () => {
    for (const look of FIGHTER2_LOOK_NAMES) {
      const world: Fighter2World = { ...worldFromDesign(design), look };
      const { figure, scene } = FIGHTER2_LOOKS[look];
      const brief = briefOf(world, 'boss');
      const [board] = boardsFor(mixesOf(world).boss);
      expect(sheetPrompt(brief, false)).toContain(figure);
      expect(sheetPrompt(briefOf(world, 'player', true), true)).toContain(figure);
      expect(boardPrompt(board!, brief, false, [])).toContain(figure);
      for (const prompt of [
        arenaPrompt(world, 'boss'),
        coverPrompt(world),
        fightCardPrompt(world, 'boss'),
      ])
        expect(prompt).toContain(scene);
      expect(fightCardPrompt(world, 'boss')).not.toMatch(/\{hero\}|\{boss\}/);
    }
  });
});

describe('choosing between two tries at a board', () => {
  const attempt = (name: string, overlaps: number[], faults: (string | null)[] = []) => ({
    frames: overlaps.map(
      (overlap, n) => ({ id: `${name}${n}`, overlap }) as unknown as PaintedFrame,
    ),
    faults: overlaps.map((_, n) => faults[n] ?? null),
  });
  const chosen = (...tries: Parameters<typeof best>[0]) =>
    best(tries).map((frame) => (frame as unknown as { id: string }).id);

  it('keeps one try’s figures together where the two are as good', () => {
    const a = attempt('a', [0.9, 0.84, 0.9]);
    const b = attempt('b', [0.86, 0.88, 0.86]);
    expect(chosen(a, b)).toEqual(['a0', 'a1', 'a2']);
  });

  it('borrows a figure that is wrong in it, and no other', () => {
    const a = attempt('a', [0.9, 0.9, 0.9], [null, 'a third hand', null]);
    const b = attempt('b', [0.85, 0.85, 0.85], ['one arm', null, 'one arm']);
    expect(chosen(b, a)).toEqual(['a0', 'b1', 'a2']);
  });
});

describe('painting a board', () => {
  /** Paints stand-ins, answers `wrong` to the first look at each board of
   * `only`, and keeps what it was asked. */
  function studio(wrong: unknown[], refuse?: RegExp) {
    const asked: PaintAsk[] = [];
    const looks: string[] = [];
    let told = false;
    const kept = new Map<string, unknown>();
    const kit: PaintKit<Fighter2World> = {
      world: worldFromDesign(design),
      version: 'test',
      model: 'test',
      paint: async (ask) => {
        asked.push(ask);
        if (refuse?.test(ask.role)) throw new Error('refused');
        return (await mockFighter2Painting(ask.role, ask.image))!;
      },
      cache: {
        getOrCompute: async <T>(key: string, make: () => Promise<T>) => {
          if (!kept.has(key)) kept.set(key, await make());
          return kept.get(key) as T;
        },
      } as PaintKit<Fighter2World>['cache'],
      look: async ({ user }) => {
        looks.push(user);
        if (told || !/idle|guard/i.test(user)) return { wrong: [] };
        told = true;
        return { wrong };
      },
      rethrow: () => {},
      note: () => {},
    } as PaintKit<Fighter2World>;
    return { kit, asked, looks };
  }

  it('paints one again when the check finds a mistake, and says what was wrong', async () => {
    const { kit, asked, looks } = studio([
      { figure: 2, problem: 'wrong_limb', words: 'the near hand must be the raised one' },
      { figure: 99, problem: 'wrong_limb', words: 'nobody' },
      { figure: 1, problem: 'ugly', words: 'not a kind of mistake' },
    ]);
    const { fighters } = paintFighter2(kit);
    await Promise.all(Object.values(fighters));
    const again = asked.filter(({ role }) => role.endsWith('-again'));
    expect(again).toHaveLength(1);
    expect(again[0]!.prompt).toContain('first row, figure 2: the wrong arm or leg does the work');
    expect(again[0]!.prompt).toContain('the near hand must be the raised one');
    expect(again[0]!.prompt).not.toMatch(/nobody|not a kind of mistake/);
    const boards = asked.filter(({ role }) => /-(walk|moves\d|flip|fall)(-again)?$/.test(role));
    expect(looks).toHaveLength(boards.length);
    for (const { references } of boards) expect(references).toHaveLength(1);
  }, 60_000);

  it('gives up a fighter nobody can paint, and says who', async () => {
    const { kit } = studio([], /opponent2-walk/);
    const { fighters } = paintFighter2(kit);
    await expect(fighters.opponent2).rejects.toThrow(/The second rival: walk/);
    await fighters.player;
  }, 60_000);

  it('has stand-ins for its own calls only', async () => {
    expect(await mockFighter2Painting('hshooter2-ship')).toBeNull();
    expect(await mockFighter2Painting('fighter2-nobody-sheet')).toBeNull();
    const sheet = await sheetStandIn('player');
    expect((await mockFighter2Painting('fighter2-player-sheet'))!.equals(sheet)).toBe(true);
    expect((await boardStandIn('boss', sheet)).length).toBeGreaterThan(1000);
  });
});
