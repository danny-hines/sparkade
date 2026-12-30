// What a V2 racer is made to look like, and how its painter is asked, checked
// and asked again. No provider: the painter here is a function.
import { describe, expect, it } from 'vitest';
import sharp from 'sharp';
import {
  RACING2_BEASTS,
  RACING2_RIDES,
  isRacing2Creatures,
  type DesignDoc,
  type Racing2Ride,
} from '@sparkade/shared';
import { NECK_UP } from '../src/assets/character-pipelines/prompts';
import { RACER_BODIES, boardPicture } from '../src/assets/racing2-boards';
import {
  PROP_CELLS,
  SCENERIES,
  emptySheet,
  propCells,
  propsGuide,
  propsPicture,
} from '../src/assets/racing2-places';
import { bustFrom } from '../src/assets/sheet-avatar';
import type { PaintAsk, PaintKit } from '../src/pipeline/painting';
import { askedPlaces, placesFor, racing2Request, ridesFor } from '../src/pipeline/racing2-asked';
import {
  RACING2_PAINTINGS,
  mockRacing2Painting,
  paintRacing2,
  racing2Manifest,
  racing2Plan,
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
import { RIDES } from '../src/pipeline/racing2-templates';
import {
  RIVALS,
  castInto,
  placeOf,
  racing2WorldPrompt,
  rideOf,
  settledWorld,
  worded,
  worldFromDesign,
  type Racing2Person,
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
/** On the first animal of a ride that has any. */
const on = (ride: Racing2Ride, racer: Racing2Person): Racing2Person =>
  isRacing2Creatures(ride) ? { ...racer, beast: RACING2_BEASTS[ride][0] } : racer;
const called = (title: string, tagline = ''): DesignDoc => ({ ...design, title, tagline });

describe('the world of a V2 racer', () => {
  it('finds the nearest way of moving and kind of place for an idea', () => {
    for (const [words, ride] of [
      ['Go-Kart Grand Prix', 'kart'],
      ['Midnight Motorcycle Club', 'moto'],
      ['Jet Ski Lagoon', 'jetski'],
      ['The Great Marathon: runners on foot', 'runner'],
      ['Airplane Grand Prix', 'plane'],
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
      for (const place of SCENERIES) {
        const world = settledWorld({ ride, place }, design);
        const prompts = [
          sheetPrompt(world.player, false),
          sheetPrompt(world.player, true),
          racerPrompt(ride, 'player', world.player, 'green'),
          ...RIVALS.map((slot) => {
            const rival = world.rivals[slot];
            return racerPrompt(ride, rival.body, rival, 'magenta');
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
      expect(racerPrompt(ride, 'player', on(ride, player), 'green'), ride).toMatch(
        /headwear that @Image2 shows is on the head in every view.*never replaced by hair/,
      );
    // Who writes the world never sees the photo.
    expect(racing2WorldPrompt(design).system).toMatch(/names nothing worn on the head/);
    expect(coverPrompt(settledWorld({}, design))).toMatch(/same headwear .* never taken off/);
  });

  it('puts nobody on a craft that is closed, whatever is said of who flies it', () => {
    const racer = {
      who: 'a tall woman with silver hair',
      outfit: 'a red coat',
      vehicle: 'a glass and steel wing',
      colour: '#cc2222',
    };
    let shut = 0;
    for (const ride of RACING2_RIDES)
      for (const body of RACER_BODIES) {
        const prompt = racerPrompt(ride, body, on(ride, racer), 'green');
        if (!RIDES[ride].bodies[body].closed) {
          expect(prompt, `${ride} ${body}`).toContain('red coat');
          continue;
        }
        shut++;
        expect(prompt).toMatch(/completely closed, with nobody on it/);
        expect(prompt).not.toMatch(/silver hair|red coat|the person|neck/);
      }
    expect(shut).toBe(4);
    // On the cover and the cards the champion is a person all the same.
    const world = settledWorld({ ride: 'plane', champion: 'rival1' }, design);
    world.rivals.rival1 = { ...racer, body: 'wing' };
    expect(cardPrompt(world, 'boss')).toMatch(/silver hair.*red coat.*only the rival's own closed/);
    expect(coverPrompt(world)).toMatch(/out of sight inside the closed plane/);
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

describe('what the player asked for in so many words', () => {
  const place = (request: string) => settledWorld({ place: 'clouds' }, design, { request }).place;

  it('holds a race through a city in a city, never in a sky of clouds', () => {
    const request = 'An airplane racing game where you fly through a futuristic city';
    expect(askedPlaces({ request })).toEqual(['city', 'skycity']);
    expect(ridesFor({ request })).toEqual(['plane']);
    // Whatever the model answers.
    const world = settledWorld({ ride: 'hover', place: 'clouds' }, design, { request });
    expect(world.ride).toBe('plane');
    expect(world.place).toBe('city');
    const { system, user } = racing2WorldPrompt(design, { request });
    expect(system).not.toContain('"clouds"');
    expect(user).toContain('futuristic city');
    // One in the air is the floating one.
    expect(place('race above the clouds through a floating city')).toBe('skycity');
  });

  it('knows the other places by name, and leaves what is not named open', () => {
    expect(place('race through space past asteroids')).toBe('space');
    expect(place('a motorcycle race in the desert')).toBe('land');
    expect(place('race on clouds')).toBe('clouds');
    expect(askedPlaces({ request: 'a kart race with my dog' })).toBeNull();
    expect(placesFor({})).toEqual(SCENERIES);
    expect(placesFor({ request: 'a jungle race, not in the city' })).toEqual(['land']);
  });

  it('offers no planes to a cabinet that cannot fly them', () => {
    const asked = { request: 'an airplane race over the city', planes: false };
    expect(ridesFor(asked)).not.toContain('plane');
    expect(settledWorld({ ride: 'plane' }, design, asked).ride).not.toBe('plane');
    expect(racing2WorldPrompt(design, asked).system).not.toContain('"plane"');
  });

  it('does not take the name of the hero for a place', () => {
    const job = {
      promptText: 'Misty Meadows races karts',
      creationBrief: { heroName: 'Misty Meadows', details: 'with big jumps' },
    };
    expect(racing2Request(job as never)).toBe('races karts\nwith big jumps');
  });
});

/** A sheet of 40 by 20 units, painted on. */
async function sheetOf(place: 'land' | 'city', things: string): Promise<Buffer> {
  const sheet = await emptySheet(place, 'green');
  const { width, height } = await sharp(sheet).metadata();
  const drawing = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 40 20" fill="#a04030">${things}</svg>`;
  return sharp(sheet)
    .composite([{ input: Buffer.from(drawing) }])
    .png()
    .toBuffer();
}
/** Where the thing of a cell is in the finished sheet, within its own cell. */
async function thingIn(sheet: Buffer, cell: (typeof PROP_CELLS)[number]) {
  const [left, top, width] = {
    first: [0, 0, 512],
    second: [512, 0, 512],
    third: [1024, 0, 512],
    fourth: [1536, 0, 512],
    wide: [0, 512, 1024],
    last: [1536, 512, 512],
  }[cell] as [number, number, number];
  const { data, info } = await sharp(sheet)
    .extract({ left, top, width, height: 512 })
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  const box = { left: 9999, right: -1, top: 9999, bottom: -1 };
  for (let i = 0; i < info.width * info.height; i++) {
    if (data[i * 4 + 3]! < 200) continue;
    const [x, y] = [i % info.width, Math.floor(i / info.width)];
    box.left = Math.min(box.left, x);
    box.right = Math.max(box.right, x);
    box.top = Math.min(box.top, y);
    box.bottom = Math.max(box.bottom, y);
  }
  return { ...box, wide: box.right - box.left + 1, high: box.bottom - box.top + 1 };
}
const ROW = '<rect x="1" y="2" width="3" height="6"/><circle cx="16" cy="5" r="3"/>';

describe('the objects a V2 racer invents', () => {
  it('are asked for by what each spot is for, never by a shape', () => {
    for (const place of SCENERIES) {
      const world = { ...worldFromDesign(design, {}), place };
      const asked = propsPrompt(world, 'green');
      for (const cell of propCells(place)) expect(asked).toContain(world.objects[cell]);
      expect(asked).not.toContain('template');
    }
  });

  it('are found by their order, also outside their columns', async () => {
    const things = `${ROW}<rect x="22" y="3" width="4" height="5"/><rect x="28" y="1" width="5" height="7"/><rect x="8" y="12" width="14" height="6"/>`;
    const sheet = await propsPicture(await sheetOf('land', things), 'land', 'green', null);
    for (const cell of propCells('land'))
      expect((await thingIn(sheet, cell)).wide).toBeGreaterThan(99);
    // Those that stand have their feet on the ground.
    expect((await thingIn(sheet, 'third')).bottom).toBeGreaterThan(504);
  });

  it('are put together from their pieces, without slips of the brush or one too many', async () => {
    const crates =
      '<rect x="21" y="5" width="2.4" height="3"/><rect x="23.6" y="5" width="2.4" height="3"/>';
    const rest = `${ROW}${crates}<rect x="33" y="1" width="5" height="7"/><rect x="2" y="12" width="14" height="6"/>`;
    const [slip, extra] = [
      '<rect x="28" y="12" width=".3" height=".3"/>',
      '<rect x="34" y="12" width="3" height="6"/>',
    ];
    const plain = await propsPicture(await sheetOf('land', rest), 'land', 'green', null);
    const third = await thingIn(plain, 'third');
    expect(third.wide / third.high).toBeCloseTo(5 / 3, 1);
    const messy = await propsPicture(
      await sheetOf('land', rest + slip + extra),
      'land',
      'green',
      null,
    );
    expect(await thingIn(messy, 'wide')).toEqual(await thingIn(plain, 'wide'));
    expect(await thingIn(messy, 'fourth')).toEqual(await thingIn(plain, 'fourth'));
  });

  it('never reach from a kerb onto the road, however wide they are painted', async () => {
    const things =
      '<rect x="1" y="3" width="8" height="5"/><rect x="11" y="3" width="8" height="5"/><rect x="21" y="3" width="8" height="5"/><rect x="31" y="3" width="8" height="5"/><rect x="2" y="12" width="14" height="6"/><rect x="31" y="13" width="8" height="5"/>';
    const sheet = await propsPicture(await sheetOf('city', things), 'city', 'green', null);
    expect((await thingIn(sheet, 'first')).wide).toBeLessThan(512 * 0.34);
    expect((await thingIn(sheet, 'second')).wide).toBeLessThan(512 * 0.66);
    expect((await thingIn(sheet, 'last')).wide).toBeLessThan(512 * 0.5);
    expect((await thingIn(sheet, 'first')).bottom).toBeLessThan(502);
  });

  it('glow where the light is', async () => {
    const lamp = (x: number) =>
      `<rect x="4.8" y="1" width=".5" height="8"/><circle cx="${x}" cy="2" r=".9" fill="#fff6d8"/>`;
    const rest =
      '<circle cx="15" cy="5" r="3"/><circle cx="25" cy="5" r="3"/><circle cx="35" cy="5" r="3"/><rect x="2" y="12" width="14" height="6"/><circle cx="35" cy="15" r="3"/>';
    const glowAt = async (x: number) => {
      const sheet = await sheetOf('city', lamp(x) + rest);
      const [lit, dark] = await Promise.all(
        ['#ffd89a', null].map(async (light) =>
          sharp(await propsPicture(sheet, 'city', 'green', light))
            .extract({ left: 0, top: 0, width: 512, height: 512 })
            .extractChannel(3)
            .raw()
            .toBuffer(),
        ),
      );
      let [sum, all] = [0, 0];
      lit!.forEach((v, i) => {
        const by = Math.max(0, v - dark![i]!);
        sum += by * (i % 512);
        all += by;
      });
      return sum / all;
    };
    const [left, right] = await Promise.all([glowAt(4.2), glowAt(5.9)]);
    expect(right - left).toBeGreaterThan(20);
  }, 30_000);

  it('are refused when one is missing, and each place has a sheet to fall back on', async () => {
    const four = `${ROW}<rect x="22" y="3" width="4" height="5"/><rect x="8" y="12" width="14" height="6"/>`;
    await expect(propsPicture(await sheetOf('land', four), 'land', 'green', null)).rejects.toThrow(
      '4 of 5 objects',
    );
    await Promise.all(
      SCENERIES.map(async (place) =>
        propsPicture(await propsGuide(place, 'magenta'), place, 'magenta', null),
      ),
    );
  }, 30_000);
});

describe('painting a V2 racer', () => {
  /** Paints the templates themselves; `spoil` says what comes out wrong. */
  function studio(
    spoil: (role: string, image?: Buffer) => Promise<Buffer> | null = () => null,
    photo?: Buffer,
    world = settledWorld({ ride: 'kart', place: 'land' }, design),
  ) {
    const asked: PaintAsk[] = [];
    const notes: string[] = [];
    const known = new Map<string, unknown>();
    const kit = {
      world,
      version: 'test',
      model: 'test',
      ...(photo ? { photo } : {}),
      paint: async (ask: PaintAsk) => {
        asked.push(ask);
        return (
          (await spoil(ask.role, ask.image)) ??
          (await mockRacing2Painting(ask.role, ask.image, ask.prompt))!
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

  describe('with a city, a liquid and things of its own', () => {
    const own = (answer: object) => settledWorld(answer, design, { tailored: true });
    const lava = { glow: 'strong', thick: 'thick', foam: '#ffb040' };
    const seeds = { level1: 1, level2: 2, level3: 3 };
    /** Everything of the place, and the list the game reads it by. */
    async function made(world: Racing2World, spoiled?: RegExp) {
      const { kit, asked, notes } = studio(
        (role) => (spoiled?.test(role) ? plainPicture(1024, 1024) : null),
        undefined,
        world,
      );
      const { racers, surfaces, props, things, towers, skies } = paintRacing2(kit);
      const [{ sheet }, six, many, high, { about }] = await Promise.all([
        racers,
        props,
        things,
        towers,
        skies.level1,
        ...surfaces.map(({ made }) => made),
      ]);
      const list = racing2Manifest(world, sheet, { level1: about }, seeds, {
        things: many,
        towers: !!high,
      });
      return {
        roles: asked.map(({ role }) => role.replace('racing2-', '')),
        asked,
        notes,
        six,
        many,
        high,
        list,
        plan: racing2Plan(world, seeds, true),
      };
    }

    it('paints the walls of a street instead of its usual fronts', async () => {
      const world = own({ ride: 'moto', place: 'city', city: { rise: 'low' }, liquid: lava });
      const { roles, asked, list, plan, notes, many } = await made(world);
      expect(roles).toEqual(expect.arrayContaining(['walls', 'things', 'liquid', 'road']));
      for (const old of ['rock', 'props', 'water']) expect(roles).not.toContain(old);
      expect(list.city).toMatchObject({ rise: 'low' });
      expect(list.liquid).toMatchObject({ glow: 1 });
      expect(list.things).toEqual({ size: many!.size, list: many!.list });
      expect([plan.city, plan.liquid]).toEqual([list.city, list.liquid]);
      // The far view is the painter's own, over no more than its colours.
      expect(asked.find(({ role }) => role === 'racing2-sky-level1')!.prompt).toContain(
        'blurred colour sketch',
      );
      expect(notes).toEqual([]);
    }, 60_000);

    it('stands a city in the air on towers, and leaves it plain without them', async () => {
      const world = own({ ride: 'plane', place: 'skycity' });
      const [whole, plain] = await Promise.all([made(world), made(world, /walls|things/)]);
      expect(whole.high).not.toBeNull();
      expect(whole.list).toMatchObject({ place: 'clouds', city: { rise: 'high' } });
      expect(whole.roles).toEqual(expect.arrayContaining(['rock', 'inner', 'walls']));
      // There is no water in it, so nothing is said of any.
      expect(whole.list.liquid).toBeUndefined();

      expect(plain.many).toBeNull();
      expect(plain.list.things).toBeUndefined();
      // The older sheet of six is painted instead, of the same things.
      expect(plain.roles).toContain('props');
      expect(plain.six.length).toBeGreaterThan(1000);
    }, 60_000);

    it('paints a liquid only where one can be seen, and plain water as ever', async () => {
      const wet = async (ride: string, liquid: object) =>
        made(own({ ride, place: 'land', liquid }), /none/);
      const [ski, kart, water] = await Promise.all([
        wet('jetski', lava),
        wet('kart', lava),
        wet('jetski', { glow: 'none', thick: 'thin' }),
      ]);
      expect(ski.roles).toContain('liquid');
      expect(ski.list.liquid!.thick).toBeGreaterThan(0.5);
      expect(kart.roles).not.toContain('liquid');
      expect(kart.list.liquid).toBeUndefined();
      expect(water.roles).toContain('water');
      expect(water.list.liquid).toBeUndefined();
      // Open land has no buildings, whatever was said of them.
      expect(ski.list.city).toBeUndefined();
    }, 60_000);

    it('asks for no more paintings than a game is reckoned at', () => {
      for (const ride of RACING2_RIDES)
        for (const place of SCENERIES) {
          // Its look, five racers, three skies, a cover, four cards, the sheet of things.
          const count = 15 + surfacesOf(ride, place).length + (place === 'skycity' ? 1 : 0);
          expect(count, `${ride} ${place}`).toBeLessThanOrEqual(RACING2_PAINTINGS - 2);
        }
    });

    it('has them too when the world could not be described', async () => {
      const world = worldFromDesign(called('Skyscraper City Dash'), { tailored: true });
      expect(world.tailored!.city).not.toBeNull();
      const { list } = await made({ ...world, place: 'city' });
      expect(list.things!.list.length).toBeGreaterThan(4);
      expect(worldFromDesign(design).tailored).toBeUndefined();
    }, 60_000);
  });

  it('has stand-ins for its own calls only', async () => {
    expect(await mockRacing2Painting('hshooter2-ship')).toBeNull();
    expect(await mockRacing2Painting('racing2-road')).toBeNull();
    const board = await boardPicture('kart', 'player', 'green');
    expect((await mockRacing2Painting('racing2-player', board))!.length).toBeGreaterThan(1000);
  });
});
