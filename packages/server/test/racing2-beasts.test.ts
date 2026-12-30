// Races on the backs of animals: which requests ask for one, what the world
// says of them, and how a painted animal is checked, cut and laid in the water.
// No provider: the paintings are the packaged models themselves.
import sharp from 'sharp';
import { describe, expect, it } from 'vitest';
import {
  RACING2_BEASTS,
  RACING2_DEPTHS,
  type DesignDoc,
  type Racing2Beast,
  type Racing2Creatures,
} from '@sparkade/shared';
import {
  RACER_BODIES,
  RIVAL_BODIES,
  angleLook,
  anglePicture,
  angleRow,
  angleSize,
  boardDepths,
  boardModels,
  boardPicture,
  boardSize,
  dotsOf,
  racerBoard,
  shapeOf,
} from '../src/assets/racing2-boards';
import { depthsOf } from '../src/assets/racing2-depths';
import { cutRacer, packRacers, racerPortrait } from '../src/assets/racing2-racers';
import { ridesFor } from '../src/pipeline/racing2-asked';
import { BEASTS, nameOf } from '../src/pipeline/racing2-beasts';
import { cardPrompt, coverPrompt, racerPrompt } from '../src/pipeline/racing2-prompts';
import {
  RIVALS,
  racing2WorldPrompt,
  racing2WorldSchema,
  rideOf,
  settledWorld,
} from '../src/pipeline/racing2-world';

const KINDS = Object.keys(RACING2_BEASTS) as Racing2Creatures[];
const ALL = KINDS.flatMap((ride) =>
  RACING2_BEASTS[ride].map((beast): [Racing2Creatures, Racing2Beast] => [ride, beast]),
);
const design = (words: Partial<Record<'title' | 'craft', string>> = {}) =>
  ({
    title: words.title ?? 'Harbour Dash',
    tagline: 'A baker races round the harbour',
    heroConcept: 'a cheerful baker in a teal jacket',
    levelPlan: [1, 2, 3].map((n) => ({ name: `Race ${n}`, summary: 'over the hills' })),
    musicBrief: { bpm: 120, key: 'A minor', themeMood: 'salty brass', bossMood: 'storm drums' },
    cast: [],
    ...(words.craft
      ? {
          racingIdentity: {
            playerCraftConcept: words.craft,
            worldConcept: 'hills',
            rivalCrafts: [],
          },
        }
      : {}),
  }) as unknown as DesignDoc;

describe('a race on animals somebody asked for', () => {
  it.each([
    ['a horse race through the desert', 'mount'],
    ['I want to ride a giant hamster', 'mount'],
    ['dinosaur racing', 'mount'],
    ['a race on the backs of insects', 'mount'],
    ['jockeys at the derby', 'mount'],
    ['knights on horseback', 'mount'],
    ['racing on the back of a giant beetle', 'mount'],
    ['riding dolphins through a flooded city', 'swimmer'],
    ['a shark race', 'swimmer'],
    ['ride on the back of a giant sea turtle', 'swimmer'],
    ['ride a turtle', 'mount swimmer'],
    ['ride a dragon through the clouds', 'plane mount'],
    ['me and my dog racing planes', 'plane'],
  ])('%s: %s', (request, rides) => expect(ridesFor({ request }).join(' ')).toBe(rides));

  it.each([
    'hamsters driving go-karts',
    'a Mustang race in Detroit',
    'VW beetle race',
    'race my jaguar car',
    'a kart race with my dog',
    'jet ski race with dolphins',
    'race a speedboat past whales',
    'my cat races against dogs on foot',
    'a race on a rainbow with bears watching',
    'motorcycle race, no horses',
  ])('%s: leaves it open', (request) => {
    expect(ridesFor({ request })).toContain('kart');
    expect(ridesFor({ request })).toContain('mount');
  });

  it('is offered to nobody who cannot play it, in no word', () => {
    for (const request of ['a horse race', 'riding dolphins', 'a race on the moon']) {
      const asked = { request, creatures: false };
      const rides = ridesFor(asked);
      expect(rides).toContain('kart');
      expect(rides).not.toContain('mount');
      expect(rides).not.toContain('swimmer');
      const { system } = racing2WorldPrompt(design(), asked);
      expect(system).not.toMatch(/"mount"|"swimmer"|beast|ANIMALS/);
      expect(JSON.stringify(racing2WorldSchema(asked))).not.toContain('beast');
      expect(settledWorld({ ride: 'mount' }, design(), asked).ride).not.toBe('mount');
    }
    expect(ridesFor({ request: 'ride a dragon', creatures: false })).toContain('plane');
  });

  it('is found in the design where the request leaves it open', () => {
    const rides = ridesFor({});
    expect(rideOf(design({ craft: 'a giant hamster with a tiny saddle' }), rides)).toBe('mount');
    expect(rideOf(design({ craft: 'a singing whale' }), rides)).toBe('swimmer');
    expect(rideOf(design({ craft: 'a kart shaped like a hamster' }), rides)).toBe('kart');
    expect(rideOf(design({ title: 'The Great Horse Race' }), rides)).toBe('mount');
    // Not where nobody can play it.
    expect(rideOf(design({ craft: 'a singing whale' }))).toBe('hover');
  });
});

describe('the animals of a world', () => {
  it('are the ones the model chose, and all may be of one kind', () => {
    const rival = { beast: 'horse', vehicle: 'a black stallion: glossy black coat, white socks' };
    const world = settledWorld(
      {
        ride: 'mount',
        player: { beast: 'horse', vehicle: 'a unicorn: white coat, silver mane, golden horn' },
        rivals: Object.fromEntries(RIVALS.map((slot) => [slot, { ...rival, body: 'fin' }])),
      },
      design(),
    );
    expect(world.player.beast).toBe('horse');
    expect(nameOf(world.player)).toBe('unicorn');
    for (const slot of RIVALS) expect(world.rivals[slot]).toMatchObject(rival);
    // The riders are four different ones all the same.
    expect(new Set(RIVALS.map((slot) => world.rivals[slot].body)).size).toBe(4);
  });

  it('are there when the answer lacks them, or names one that cannot move like this', () => {
    const world = settledWorld(
      {
        ride: 'swimmer',
        player: { beast: 'horse', vehicle: 'a glittering orca: black and white skin' },
        rivals: { rival1: { beast: 'none' }, rival2: { beast: 'whale', vehicle: 'a whale: blue' } },
      },
      design(),
    );
    expect(world.player.beast).toBe('dolphin');
    expect(world.player.vehicle).toContain('orca');
    expect(world.rivals.rival2.beast).toBe('whale');
    for (const slot of RIVALS) {
      const { beast, vehicle } = world.rivals[slot];
      expect(RACING2_BEASTS.swimmer).toContain(beast);
      expect(vehicle.length).toBeGreaterThan(8);
    }
    // Asked for, and never mentioned again; or described without its shape.
    const asked = { request: 'an ostrich race' };
    expect(settledWorld(null, design(), asked).player.beast).toBe('ostrich');
    expect(
      settledWorld({ ride: 'mount', player: { vehicle: 'a beetle: green shell' } }, design(), asked)
        .player,
    ).toMatchObject({ beast: 'beetle', vehicle: 'a beetle: green shell' });
    const land = settledWorld({ ride: 'kart', player: { beast: 'horse' } }, design());
    expect(land.player.beast).toBeUndefined();
  });

  it('are offered with every shape they can have', () => {
    const { system } = racing2WorldPrompt(design(), {});
    for (const [, beast] of ALL) expect(system).toContain(`- ${beast}: ${BEASTS[beast].is}`);
    expect(system).toContain('ANIMALS:');
    const only = JSON.stringify(racing2WorldSchema({ request: 'a horse race' }));
    expect(only).toContain('"horse"');
    expect(only).not.toMatch(/"dolphin"|"none"/);
  });

  it.each(ALL)('%s, a %s: has words for its painters', (ride, beast) => {
    const racer = {
      who: 'a tall woman',
      outfit: 'a red coat',
      vehicle: 'a moon beast: silver all over',
      colour: '#cc2222',
      beast,
    };
    const angles = BEASTS[beast].byAngle ? [0, 1, 2] : [undefined];
    for (const body of ['player', 'wing'] as const)
      for (const angle of angles) {
        const prompt = racerPrompt(ride, body, racer, 'green', angle);
        expect(prompt).toContain('moon beast');
        expect(prompt).toContain('smooth and decent');
        expect(prompt).not.toMatch(/undefined|\[object|NaN/);
        expect(/@Image2/.test(prompt)).toBe(body === 'player' || !!angle);
        if (ride === 'swimmer') expect(prompt).toContain('no water anywhere');
      }
    const world = settledWorld({ ride, player: racer }, design());
    expect(coverPrompt(world)).toContain('riding the moon beast');
    expect(cardPrompt(world, 'intro')).toContain('moon beast');
  });
});

describe('the models of the animals', () => {
  it.each(ALL)(
    '%s, a %s: under every rider, and no larger than can be painted',
    async (ride, beast) => {
      for (const body of RACER_BODIES) {
        const shape = shapeOf(body, beast);
        const board = racerBoard(ride, shape);
        const { width, height } = boardSize(board);
        expect(width % 16 || height % 16).toBe(0);
        expect(width * height).toBeLessThanOrEqual(4_608_000);
        expect(width / height).toBeLessThanOrEqual(4);
        const row = angleSize(board);
        expect(row.width % 16 || row.height % 16).toBe(0);
        expect(row.width * row.height).toBeLessThanOrEqual(4_608_000);
        const depths = await boardDepths(ride, shape);
        if (ride === 'swimmer') expect([depths!.w, depths!.h]).toEqual([width / 2, height / 2]);
        else expect(depths).toBeNull();
      }
    },
  );
});

/** The board of a racer as a painter gets it wrong: straight from behind, one of
 * its flanks is seen and the other is not. */
async function turned(ride: Racing2Creatures, shape: ReturnType<typeof shapeOf>) {
  const { cell, cols } = racerBoard(ride, shape);
  const models = await boardModels(ride, shape);
  const { data, info } = await sharp(await boardPicture(ride, shape, 'green'))
    .removeAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  const { width, height, channels } = info;
  const solid = (x: number, y: number) => models.data[(y * models.w + x) * 4 + 3]! > 128;
  for (let n = 0; n < cols; n++) {
    const from = n * cell[0];
    let [left, right] = [cell[0], 0];
    for (let y = 0; y < cell[1]; y++)
      for (let x = 0; x < cell[0]; x++)
        if (solid(from + x, y)) [left, right] = [Math.min(left, x), Math.max(right, x)];
    for (let y = 0; y < cell[1]; y++)
      for (let x = left; x < (left + right) / 2; x++)
        if (solid(from + x, y)) data.set([70, 20, 10], (y * width + from + x) * channels);
  }
  return sharp(data, { raw: { width, height, channels } }).png().toBuffer();
}

describe('a painted animal', () => {
  it('is refused when the views from straight behind are turned', async () => {
    const shape = shapeOf('wing', 'horse');
    const straight = await boardPicture('mount', shape, 'green');
    const cut = (picture: Buffer, demand: boolean) =>
      cutRacer(picture, 'mount', shape, 'green', { straight: demand });
    expect(Math.min(...(await cut(straight, true)).fits)).toBeGreaterThan(0.95);
    const bad = await turned('mount', shape);
    await expect(cut(bad, true)).rejects.toThrow(/turned/);
    // On the last try a little turned is better than none.
    expect((await cut(bad, false)).views).toHaveLength(33);
  });

  it('can be painted angle by angle, and is then the same', async () => {
    const shape = shapeOf('player', 'ostrich');
    const board = racerBoard('mount', shape);
    const models = await boardPicture('mount', shape, 'green');
    const whole = await cutRacer(models, 'mount', shape, 'green');
    for (const row of [0, 2]) {
      const guide = await anglePicture(models, board, row, 'green');
      expect(await sharp(guide).metadata()).toMatchObject(angleSize(board));
      const strip = await angleRow(guide, board, 'green');
      const { views, fits } = await cutRacer(strip, 'mount', shape, 'green', {
        row,
        straight: true,
      });
      expect(views).toHaveLength(11);
      expect(Math.min(...fits)).toBeGreaterThan(0.95);
      views.forEach((view, n) =>
        view.place.forEach((at, k) =>
          expect(Math.abs(at - whole.views[row * 11 + n]!.place[k]!)).toBeLessThan(0.02),
        ),
      );
      if (row === 0)
        expect((await sharp(await angleLook(strip, board)).metadata()).width).toBe(
          angleSize(board).width / 4,
        );
    }
  });

  it('is packed with four others, those that swim with their depths beside them', async () => {
    const beasts = RACING2_BEASTS.swimmer;
    const racers = await Promise.all(
      (['player', ...RIVAL_BODIES] as const).map(async (body, n) => {
        const shape = shapeOf(body, beasts[n]!);
        const { views } = await cutRacer(
          await boardPicture('swimmer', shape, 'green'),
          'swimmer',
          shape,
          'green',
        );
        return { shape, views };
      }),
    );
    const { webp, sheet, depths, wheels } = await packRacers('swimmer', racers);
    expect(wheels).toBeUndefined();
    expect(await sharp(webp).metadata()).toMatchObject({ width: 2048, height: 2048 });
    expect(sheet.racers.map(({ same }) => !!same)).toEqual([true, false, true, true, false]);
    const { data, info } = await sharp(depths!).raw().toBuffer({ resolveWithObject: true });
    expect([info.width, info.height]).toEqual([1024, 1024]);
    // Along a view of the dolphin swimming, its belly is under the water and its
    // rider above: the heights are the ones its place on the sheet says.
    const [x, y, w, h, , low, , high] = sheet.racers[0]!.blocks[0]!.cuts![0]!;
    const heightAt = (part: number) => {
      const at = Math.floor((y + h * part) / 2) * info.width + Math.floor((x + w / 2) / 2);
      const red = data[at * info.channels]! / 255;
      return RACING2_DEPTHS.low + red * (RACING2_DEPTHS.high - RACING2_DEPTHS.low);
    };
    expect(heightAt(0.1)).toBeGreaterThan(1);
    expect(heightAt(0.97)).toBeLessThan(0);
    expect(high).toBeGreaterThan(low);
    expect(
      (await sharp(await racerPortrait('swimmer', racers[0]!.shape, racers[0]!)).metadata()).width,
    ).toBeGreaterThan(100);
  });

  it('is as deep below its model as it is painted past it', async () => {
    const shape = shapeOf('player', 'dolphin');
    const board = racerBoard('swimmer', shape);
    const model = (await boardDepths('swimmer', shape))!;
    const [w, h] = board.cell;
    const cell = { x: 0, y: 0, w, h };
    const dots = dotsOf('swimmer', board);
    const map = depthsOf(model, cell, { x: 0, y: 0, w, h: h + 60 }, 0, 0, dots);
    const at = (j: number) => map[(j * w + w / 2) * 3]!;
    // Down the middle it only gets lower from its belly on.
    expect(at(h + 50)).toBeLessThanOrEqual(at(h + 10));
    expect(at(h + 50)).toBeLessThan(at(Math.round(h * 0.4)));
  });
});
