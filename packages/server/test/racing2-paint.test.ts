// What a V2 racer is made to look like, and how its painter is asked, checked
// and asked again. No provider: the painter here is a function.
import { describe, expect, it } from 'vitest';
import sharp from 'sharp';
import { RACING2_PLACES, RACING2_RIDES, type DesignDoc } from '@sparkade/shared';
import { NECK_UP } from '../src/assets/character-pipelines/prompts';
import { boardPicture, racerBoard } from '../src/assets/racing2-boards';
import { bustFrom } from '../src/assets/sheet-avatar';
import type { PaintAsk, PaintKit } from '../src/pipeline/painting';
import {
  RACING2_PAINTINGS,
  mockRacing2Painting,
  paintRacing2,
  rivalNames,
  seedsOf,
  surfacesOf,
  trackOf,
} from '../src/pipeline/racing2-paint';
import {
  backFor,
  cardPrompt,
  coverPrompt,
  placePrompt,
  propsPrompt,
  racerPrompt,
  sheetPrompt,
  skyPrompt,
} from '../src/pipeline/racing2-prompts';
import {
  RIVALS,
  castInto,
  placeOf,
  racing2WorldPrompt,
  rideOf,
  settledWorld,
  worded,
  worldFromDesign,
  type Racing2World,
} from '../src/pipeline/racing2-world';

const design = {
  title: 'Harbour Dash',
  tagline: 'A baker races round the harbour',
  heroConcept: 'a cheerful baker in a teal jacket',
  levelPlan: [
    { name: 'Fish Market', summary: 'wet crates and lanterns' },
    { name: 'Rope Yard', summary: 'coils of rope under a crane' },
    { name: 'Lighthouse', summary: 'a road above the sea' },
  ],
  musicBrief: { bpm: 120, key: 'A minor', themeMood: 'salty brass', bossMood: 'storm drums' },
} as unknown as DesignDoc;
const called = (title: string, tagline = ''): DesignDoc => ({ ...design, title, tagline });

describe('the world of a V2 racer', () => {
  it('finds the nearest way of moving and kind of place for an idea', () => {
    for (const [words, ride] of [
      ['Go-Kart Grand Prix', 'kart'],
      ['Midnight Motorcycle Club', 'moto'],
      ['Jet Ski Lagoon', 'jetski'],
      ['The Great Marathon: runners on foot', 'runner'],
    ] as const)
      expect(rideOf(called(words)), words).toBe(ride);
    for (const [words, place] of [
      ['Racing through the city streets', 'city'],
      ['A race in the corridors of a spaceship', 'ship'],
      ['A race above the clouds', 'clouds'],
      ['Racing among the asteroids in outer space', 'space'],
      ['Racing over the hills', 'land'],
    ] as const)
      expect(placeOf(called(words)), words).toBe(place);
  });

  it('is whole when the model answers nothing, and fills what it leaves out', () => {
    const plain = worldFromDesign(design);
    expect(settledWorld(null, design)).toEqual(plain);
    const world = settledWorld(
      {
        ride: 'moto',
        place: 'clouds',
        player: { colour: 'teal' },
        surfaces: { track: { dark: '#ffffff', light: '#000000' } },
        scenes: { boss: 'Two riders wait at the line.' },
        rivals: { rival1: { body: 'fin' }, rival2: { body: 'fin' }, rival3: { body: 'fin' } },
      },
      design,
    );
    expect([world.ride, world.place]).toEqual(['moto', 'clouds']);
    expect(world.player.colour).toBe(plain.player.colour);
    // Lights and shadows the right way round, whichever way they were given.
    expect(world.surfaces.track).toMatchObject({ dark: '#000000', light: '#ffffff' });
    expect(world.scenes.boss).toMatch(/\{hero\}[\s\S]*\{boss\}/);
    // Every rival rides a model of its own.
    expect(new Set(RIVALS.map((slot) => world.rivals[slot].body)).size).toBe(4);
    expect(world.rivals.rival1.body).toBe('fin');
  });

  it('gives a runner nothing to ride', () => {
    const world = settledWorld({ ride: 'runner', player: { vehicle: 'a red bicycle' } }, design);
    for (const { vehicle } of [world.player, ...Object.values(world.rivals)])
      expect(vehicle).toBe('none');
  });

  it('runs the last race against whoever was painted as the champion', () => {
    const rivals = ['VEX', 'JUNO', 'PIP', 'KAZ'].map((name, n) => ({
      name,
      topScale: 1 + n / 100,
    }));
    const spec = {
      levels: [{ rivals }, { rivals }, { rivals }],
      boss: { name: 'KAZ', rivalIndex: 4, title: 'Beat Kaz' },
    };
    const world: Racing2World = { ...worldFromDesign(design), champion: 'rival2' };
    const cast = castInto(spec as never, world);
    expect(cast.boss).toMatchObject({ name: 'JUNO', rivalIndex: 2, title: 'Beat JUNO' });
    expect(cast.levels[2]!.rivals!.map(({ topScale }) => topScale)).toEqual([1, 1.03, 1.02, 1.01]);
    expect(cast.levels[0]).toBe(spec.levels[0]);
    expect(castInto(spec as never, { ...world, champion: 'rival4' })).toBe(spec);
  });

  it('goes back to the last whole phrase of a text that was cut off', () => {
    const cut = (words: string, most: number, end: string) =>
      words.repeat(60).slice(0, most - end.length) + end;
    const world = settledWorld(
      {
        ride: 'kart',
        setting: cut('a meadow of tulips, ', 320, ', a golden vault at\u0393'),
        rivals: { rival4: { vehicle: cut('a gold shell, ', 640, ', tyres in amber-g9') } },
        player: { vehicle: 'a slim kart in amber, with cream panels' },
      },
      design,
    );
    expect(world.setting).toMatch(/a meadow of tulips[^\u0393]*$/);
    expect(world.setting).not.toContain('vault at');
    expect(world.rivals.rival4.vehicle).not.toContain('amber-g9');
    expect(world.player.vehicle).toBe('a slim kart in amber, with cream panels');
  });

  it("leaves the old racer's course names and broken-off titles out of the cup", () => {
    const spec = {
      levels: [
        { name: 'Petal Sweep Circuit', template: 'coral' },
        { name: 'Clover Ember Loop', template: 'ember' },
        { name: 'Ratchet Crown', template: 'ratchet' },
      ],
      boss: { name: 'Queen Vespera', title: 'Honeycomb Thief Queenp>\\' },
      story: {
        intro: ['Win the Clover Ember Loop.'],
        levelIntros: [
          'Petal Sweep Circuit: Fast coral sweepers through tulip lanes. Hold your line.',
          'Clover Ember Loop: Tight hairpins. Ember bends follow. Brake for an ember curve.',
          'Sharp ratchet chicanes round the vault.',
        ],
        bossIntro: 'Catch me!',
        victory: ['Gold.'],
        defeat: ['Next time.'],
      },
    };
    const said = worded(spec as never);
    expect(said.levels.map(({ name }) => name)).toEqual([
      'Petal Sweep Circuit',
      'Clover Loop',
      // One word alone is no name for a race.
      'Ratchet Crown',
    ]);
    expect(said.story.intro).toEqual(['Win the Clover Loop.']);
    expect(said.story.levelIntros).toEqual([
      'Fast sweepers through tulip lanes. Hold your line.',
      'Tight hairpins. Bends follow. Brake for a curve.',
      'Sharp chicanes round the vault.',
    ]);
    expect(said.boss.title).toBe('Honeycomb Thief');
    // A whole title of the same length stays.
    const whole = { ...spec, boss: { name: 'Vee', title: "Honeycomb Thief's Queen!" } };
    expect(worded(whole as never).boss.title).toBe("Honeycomb Thief's Queen!");
  });

  it('has words for every painting of every ride in every place', () => {
    expect(racing2WorldPrompt(design).user).toContain('Harbour Dash');
    for (const ride of RACING2_RIDES)
      for (const place of RACING2_PLACES) {
        const world = settledWorld({ ride, place }, design);
        const prompts = [
          sheetPrompt(world.player, false),
          sheetPrompt(world.player, true),
          racerPrompt(ride, racerBoard(ride, 'player'), world.player, 'green', true),
          ...RIVALS.map((slot) => {
            const rival = world.rivals[slot];
            return racerPrompt(ride, racerBoard(ride, rival.body), rival, 'magenta', false);
          }),
          ...surfacesOf(ride, place).map((name) => placePrompt(world, name)),
          propsPrompt(world, 'green'),
          ...(['level1', 'level2', 'level3'] as const).map((race) => skyPrompt(world, race)),
          coverPrompt(world),
          ...(['intro', 'boss', 'victory', 'defeat'] as const).map((card) =>
            cardPrompt(world, card),
          ),
        ];
        // What a game asks for when all goes well: well inside its estimate.
        expect(prompts.length - 1).toBeLessThanOrEqual(RACING2_PAINTINGS);
        for (const prompt of prompts) {
          expect(prompt.length).toBeGreaterThan(200);
          expect(prompt, `${ride} ${place}`).not.toMatch(/undefined|\[object|\{(hero|boss)\}/);
        }
      }
  });

  it('races the player in what they wear on their head', () => {
    const { player } = settledWorld({}, design);
    const mine = sheetPrompt(player, true);
    expect(mine).toContain(NECK_UP);
    expect(mine).not.toMatch(/bare-headed|no hat/i);
    expect(sheetPrompt(player, false)).toContain('Bare-headed: no hat');
    for (const ride of RACING2_RIDES)
      expect(racerPrompt(ride, racerBoard(ride, 'player'), player, 'green', true), ride).toMatch(
        /headwear that @Image2 shows is on the head in every view.*never replaced by hair/,
      );
    // Who writes the world never sees the photo.
    expect(racing2WorldPrompt(design).system).toMatch(/names nothing worn on the head/);
    expect(coverPrompt(settledWorld({}, design))).toMatch(/same headwear .* never taken off/);
  });

  it('paints on the background the thing itself is not', () => {
    expect(backFor('a jade green jacket')).toBe('magenta');
    expect(backFor('a pink jacket with green buttons and violet boots')).toBe('green');
    expect(backFor('a brown coat')).toBe('green');
  });

  it('has a course of its own for every race of every title', () => {
    const seeds = Object.values(seedsOf(design));
    expect(new Set(seeds).size).toBe(3);
    expect(Object.values(seedsOf(called('Other')))).not.toEqual(seeds);
    expect(seedsOf(design)).toEqual(seedsOf(called('Harbour Dash', 'anything')));
  });

  it('names the rivals of the first race, whatever the model sent', () => {
    expect(rivalNames([{ rivals: [{ name: 'Buzzley' }, { name: ' ' }, null, {}] }])).toEqual([
      'Buzzley',
    ]);
    for (const odd of [null, undefined, 'x', [], [null], [{ rivals: 'none' }]])
      expect(rivalNames(odd)).toEqual([]);
  });

  it('races on water only on the water, and on a trail only over open land', () => {
    expect(trackOf('jetski', 'ship')).toBe('water');
    expect(trackOf('runner', 'land')).toBe('trail');
    expect(trackOf('runner', 'city')).toBe('road');
    expect(surfacesOf('kart', 'city')).toContain('water');
    expect(surfacesOf('jetski', 'city').filter((name) => name === 'water')).toHaveLength(1);
  });
});

describe('painting a V2 racer', () => {
  /** Paints the templates themselves; `spoil` says what comes out wrong. */
  function studio(
    spoil: (role: string, image?: Buffer) => Promise<Buffer> | null = () => null,
    photo?: Buffer,
  ) {
    const asked: PaintAsk[] = [];
    const notes: string[] = [];
    const known = new Map<string, unknown>();
    const kit = {
      world: settledWorld({ ride: 'kart', place: 'land' }, design),
      version: 'test',
      model: 'test',
      ...(photo ? { photo } : {}),
      paint: async (ask: PaintAsk) => {
        asked.push(ask);
        return (
          (await spoil(ask.role, ask.image)) ?? (await mockRacing2Painting(ask.role, ask.image))!
        );
      },
      cache: {
        getOrCompute: async <T>(key: string, make: () => Promise<T>) => {
          if (!known.has(key)) known.set(key, await make());
          return known.get(key) as T;
        },
      },
      rethrow: () => {},
      note: (words: string) => notes.push(words),
    } as unknown as PaintKit<Racing2World>;
    return { kit, asked, notes };
  }
  const plainPicture = (width: number, height: number) =>
    sharp({ create: { width, height, channels: 3, background: '#808080' } })
      .png()
      .toBuffer();

  it('paints the player from their model sheet, and a rival from words alone', async () => {
    const { kit, asked, notes } = studio();
    const { racers } = paintRacing2(kit);
    const { sheet, webp } = await racers;
    expect(sheet.racers).toHaveLength(5);
    expect((await sharp(webp).metadata()).hasAlpha).toBe(true);
    const board = (role: string) => asked.find((ask) => ask.role === `racing2-${role}`)!;
    expect(board('player').references).toHaveLength(1);
    expect(board('rival1').references ?? []).toHaveLength(0);
    expect(notes).toEqual([]);
  }, 60_000);

  it('asks again for a racer that does not fit its template, and then uses the model', async () => {
    const { kit, asked, notes } = studio((role) =>
      /racing2-rival2/.test(role) ? plainPicture(1536, 1024) : null,
    );
    expect((await paintRacing2(kit).racers).sheet.racers).toHaveLength(5);
    expect(asked.filter(({ role }) => /rival2/.test(role))).toHaveLength(2);
    expect(notes.join()).toMatch(/The second rival: drawn plainly/);
  }, 60_000);

  it('has no game without the player', async () => {
    const { kit, asked } = studio((role) =>
      /racing2-player/.test(role) ? plainPicture(1536, 1024) : null,
    );
    await expect(paintRacing2(kit).racers).rejects.toThrow(/You could not be painted/);
    expect(asked.filter(({ role }) => /racing2-player/.test(role))).toHaveLength(3);
  }, 60_000);

  it('cuts the portrait from the model sheet, and paints only the sad one', async () => {
    const photo = await plainPicture(200, 240);
    const { kit, asked } = studio(undefined, photo);
    const paintings = paintRacing2(kit);
    const portraits = [await paintings.portrait('calm'), await paintings.portrait('sad')];
    for (const portrait of portraits)
      expect(await sharp(portrait!).metadata()).toMatchObject({ width: 128, height: 128 });
    const sad = asked.filter(({ role }) => /sad/.test(role));
    expect(sad.map(({ role }) => role)).toEqual(['racing2-sad']);
    // Over the cut itself: the photo is not shown again.
    const sheet = (await mockRacing2Painting('racing2-sheet'))!;
    expect(sad[0]!.image!.equals(await bustFrom(sheet))).toBe(true);
    expect(sad[0]!.references ?? []).toEqual([]);
    expect(sad[0]!.prompt).toContain('just lost a race');
    await paintings.racers;

    // Without a photo there is no portrait to show.
    const none = paintRacing2(studio().kit);
    expect(await none.portrait('calm')).toBeNull();
    await none.racers;
  }, 60_000);

  it('has stand-ins for its own calls only', async () => {
    expect(await mockRacing2Painting('hshooter2-ship')).toBeNull();
    expect(await mockRacing2Painting('racing2-road')).toBeNull();
    const board = await boardPicture('kart', 'player', 'green');
    expect((await mockRacing2Painting('racing2-player', board))!.length).toBeGreaterThan(1000);
  });
});
