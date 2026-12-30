import { RACING2_TOPS } from '@sparkade/shared';
import { describe, expect, it } from 'vitest';
import sharp from 'sharp';
import {
  SCENERIES,
  liquidGuide,
  skyGuide,
  skySize,
  wallsGuide,
  wallsPicture,
  wallsSize,
  type Scenery,
} from '../src/assets/racing2-places';
import { THING_ROWS } from '../src/assets/racing2-things';
import {
  liquidPrompt,
  ownSkyPrompt,
  thingsPrompt,
  wallsPrompt,
} from '../src/pipeline/racing2-prompts';
import {
  cityOf,
  isCity,
  isWater,
  laidOut,
  liquidOf,
  ownSky,
  rowsOf,
  skySaid,
  spotsSaid,
} from '../src/pipeline/racing2-tailored';
import {
  racing2WorldPrompt,
  racing2WorldSchema,
  settledWorld,
} from '../src/pipeline/racing2-world';

const design = {
  title: 'Steam Alley Cup',
  tagline: 'Hot soup, cold rivals.',
  heroConcept: 'a cook in a red work jacket',
  racingIdentity: {
    worldConcept: 'a night market in a city of alleys',
    artDirection: 'warm lanterns',
    playerCraftConcept: 'a delivery scooter',
    rivalCrafts: [],
  },
  cast: [],
  levelPlan: [],
  story: {},
  musicBrief: { bpm: 130, key: 'A minor', themeMood: 'driving', bossMood: 'tense' },
} as never;
const asked = { tailored: true };
const settled = (answer: unknown) => settledWorld(answer, design, asked);

describe('a world with its own city, liquid and sheet', () => {
  it('asks for them only where that is wanted', () => {
    const [plain, own] = [racing2WorldSchema({}), racing2WorldSchema(asked)] as {
      required: string[];
    }[];
    expect(plain!.required).toContain('objects');
    expect(plain!.required).not.toContain('things');
    expect(own!.required).toEqual(expect.arrayContaining(['city', 'liquid', 'things']));
    expect(own!.required).not.toContain('objects');
    const [before, now] = [racing2WorldPrompt(design), racing2WorldPrompt(design, asked)];
    expect(before.system).toContain('OBJECTS: the things a racer passes.');
    expect(before.system).not.toMatch(/CITY|LIQUID|THINGS/);
    expect(now.system).toMatch(/CITY: only for[\s\S]*LIQUID:[\s\S]*THINGS:/);
    expect(now.system).not.toMatch(/OBJECTS|objects\./);
  });

  it('is whole whatever the answer says', () => {
    for (const place of SCENERIES)
      for (const answer of [
        { place },
        { place, city: 'big', liquid: 7, things: [null, 'x', { spot: 'roof', look: 'a tile' }] },
      ]) {
        const { tailored } = settled(answer);
        expect(!!tailored!.city).toBe(isCity(place));
        // One for each spot the place has, in the words of its template.
        const spots = [...new Set(THING_ROWS[place].flat())].filter((spot) => spot !== 'sign');
        expect(tailored!.things.map(({ spot }) => spot)).toEqual(spots);
        expect(isWater(tailored!)).toBe(true);
      }
  });

  it('keeps as many things for a spot as the sheet has room for', () => {
    const thing = (spot: string, n: number) => ({ spot, look: `a brass ${spot} number ${n}` });
    const many = ['first', 'second', 'third', 'fourth', 'wide', 'last', 'sign'].flatMap((spot) =>
      [1, 2, 3, 4, 5, 6, 7].map((n) => thing(spot, n)),
    );
    for (const place of SCENERIES) {
      const { tailored } = settled({ place, things: many });
      expect(rowsOf(place, tailored!)).toEqual(THING_ROWS[place]);
      expect(laidOut(place, tailored!).map((row) => row.map(({ spot }) => spot))).toEqual(
        THING_ROWS[place],
      );
      const said = tailored!.things.map(({ look }) => look);
      expect(new Set(said).size).toBe(said.length);
    }
  });

  it('builds the city that was described', () => {
    const { tailored } = settled({
      place: 'city',
      city: {
        buildings: RACING2_TOPS.slice(0, 4).map((top, n) => ({
          look: `walls of kind ${n}, round windows. Ground floor: a gate`,
          colour: `#40${n}0${n}0`,
          share: n * 2,
          top,
          tall: n,
        })),
        rise: 'low',
        width: 'narrow',
        signs: 'everywhere',
        across: 'strings',
        roof: '#123456',
        lights: 'warm',
      },
    });
    const city = cityOf(tailored!.city!);
    expect(city.buildings.map(({ share }) => share)).toEqual([1, 2, 3, 3]);
    expect(city.buildings.map(({ tall }) => tall)).toEqual([0.5, 1, 1.6, 1.6]);
    expect(city).toMatchObject({ rise: 'low', width: 'narrow', roof: '#123456' });
    expect(city.lights).toMatch(/^#[0-9a-f]{6}$/);
    expect(Object.keys(city.buildings[0]!)).toEqual(['share', 'top', 'tall']);
  });

  it('gives a tower in the air no street door', () => {
    const buildings = [{ look: 'cream shells with round windows. Ground floor: a cafe' }];
    const lookIn = (place: Scenery) =>
      settled({ place, city: { buildings } }).tailored!.city!.buildings[0]!.look;
    expect(lookIn('skycity')).toBe('cream shells with round windows.');
    expect(lookIn('city')).toContain('Ground floor: a cafe');
  });

  it('tells the game how a liquid moves', () => {
    const lava = { foam: '#ffb040', glow: 'strong', thick: 'thick' };
    const { tailored } = settled({ place: 'land', liquid: lava });
    const { foam, glow, thick } = liquidOf(tailored!);
    expect(glow).toBe(1);
    expect(thick).toBeGreaterThan(0.5);
    expect(foam[0]).toBeGreaterThan(foam[2]);
    expect(Math.max(...foam)).toBeLessThanOrEqual(2);
    expect(isWater(tailored!)).toBe(false);
  });
});

describe('what its painters are asked for', () => {
  const worldOf = (place: Scenery) => settled({ place });
  it('names every thing in its row', () => {
    for (const place of SCENERIES) {
      const world = worldOf(place);
      const prompt = thingsPrompt(world, world.tailored!, 'green');
      for (const { look } of world.tailored!.things) expect(prompt).toContain(look.slice(0, 40));
      expect(prompt).not.toMatch(/undefined|null|NaN/);
      expect(spotsSaid(place).join()).not.toContain('undefined');
    }
  });
  it('says what is between the lines of its plans', () => {
    for (const place of ['city', 'skycity'] as const) {
      const world = worldOf(place);
      const prompt = wallsPrompt(world, world.tailored!.city!, place === 'skycity');
      for (const { look } of world.tailored!.city!.buildings)
        expect(prompt).toContain(look.slice(0, 40));
      expect(prompt).toContain(place === 'city' ? 'six upper storeys' : 'nine storeys');
    }
    const land = worldOf('land');
    expect(liquidPrompt(land, land.tailored!)).toContain('seen from exactly above');
  });

  it('leaves the far view open but where the game counts on its template', () => {
    for (const place of SCENERIES) {
      expect(skySaid(place).startsWith('no template')).toBe(ownSky(place));
      expect(ownSkyPrompt(worldOf(place), 'level1')).not.toMatch(/undefined|null/);
    }
    expect(SCENERIES.filter((place) => !ownSky(place))).toEqual(['ship', 'space']);
  });
});

describe('templates that say next to nothing', () => {
  const colours = ['#804030', '#406080', '#708040', '#604070'];
  const meanAt = async (picture: Buffer, left: number, top: number, side: number) => {
    const { channels } = await sharp(
      await sharp(picture).extract({ left, top, width: side, height: side }).png().toBuffer(),
    ).stats();
    return channels.slice(0, 3).map(({ mean }) => mean);
  };
  it('come back as four walls, each in its own quarter', async () => {
    for (const air of [true, false]) {
      const { width, height } = wallsSize(air);
      const guide = await wallsGuide(air, colours);
      expect(await sharp(guide).metadata()).toMatchObject({ width, height });
      // Painted eleven pixels off its plan.
      const strayed = await sharp(guide)
        .extract({ left: 0, top: 0, width: width - 11, height })
        .extend({ left: 11, extendWith: 'copy' })
        .png()
        .toBuffer();
      const made = await wallsPicture(strayed, air);
      expect(await sharp(made).metadata()).toMatchObject({ width: 2048, height: 1024 });
      const [plain, moved] = [await wallsPicture(guide, air), made];
      for (const n of [0, 1, 2, 3])
        for (const x of [n * 512 + 12, n * 512 + 470]) {
          const [a, b] = [await meanAt(plain, x, 150, 28), await meanAt(moved, x, 150, 28)];
          a.forEach((v, k) => expect(Math.abs(v - b[k]!)).toBeLessThan(6));
        }
    }
  });
  it('are soft: nothing on them has an edge to copy', async () => {
    const tones = { top: '#203060', glow: '#ffe0a0', low: '#604060' };
    const steepest = async (picture: Buffer) => {
      const { data, info } = await sharp(picture)
        .greyscale()
        .raw()
        .toBuffer({ resolveWithObject: true });
      let most = 0;
      for (let i = 1; i < data.length; i++)
        if (i % info.width) most = Math.max(most, Math.abs(data[i]! - data[i - 1]!));
      return most;
    };
    const soft = await skyGuide('skycity', tones, 'plain', true);
    expect(await sharp(soft).metadata()).toMatchObject(skySize('skycity'));
    expect(await steepest(soft)).toBeLessThan(6);
    expect(await steepest(await skyGuide('skycity', tones, 'plain'))).toBeGreaterThan(20);
    expect(await steepest(await liquidGuide({ dark: '#301008', light: '#ffc040' }))).toBeLessThan(
      8,
    );
  });
});
