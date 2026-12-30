// What a V2 racer's world says beside what is painted over a template, so that
// two races of the same kind stop looking alike: how its city is built, which
// the game does in 3D (archetypes/racing2/city.ts), how what flows there moves,
// and what is on its one large sheet of objects (assets/racing2-things.ts).
// Asked for with `Racing2Ask.tailored`.
import {
  RACING2_ACROSS,
  RACING2_RISES,
  RACING2_SIGNS,
  RACING2_TOPS,
  RACING2_WIDTHS,
  type Racing2City,
  type Racing2Liquid,
} from '@sparkade/shared';
import { PROP_CELLS, propCells, rgb, type PropCell, type Scenery } from '../assets/racing2-places';
import { THING_ROWS, type Spot } from '../assets/racing2-things';
import { PLACES } from './racing2-templates';
import { object, plain, text } from './shooter2-world';

export interface CityWords extends Omit<Racing2City, 'buildings'> {
  /** `look` is for whoever paints its front, `colour` what that mostly is. */
  buildings: ReadonlyArray<Racing2City['buildings'][number] & { look: string; colour: string }>;
}
export interface Racing2Tailored {
  city: CityWords | null;
  liquid: { foam: string; glow: Glow; thick: Thick };
  things: ReadonlyArray<{ spot: Spot; look: string }>;
}
const GLOWS = ['none', 'some', 'strong'] as const;
const THICKS = ['thin', 'creamy', 'thick'] as const;
type Glow = (typeof GLOWS)[number];
type Thick = (typeof THICKS)[number];

/** Where the far view is the painter's own: the others have planets, or windows,
 * in places the game counts on. */
export const ownSky = (place: Scenery): boolean => place !== 'space' && place !== 'ship';
const OWN_SKY =
  'no template: open sky, and small and far away all round the track what this world has on its horizon, in three layers. Its outlines are yours to invent';
export const skySaid = (place: Scenery): string => (ownSky(place) ? OWN_SKY : PLACES[place].sky.is);

export const isCity = (place: unknown): boolean => place === 'city' || place === 'skycity';

// ------------------------------------------------------------------ schema

const HEX = '^#[0-9a-fA-F]{6}$';
const colour = (description: string) => ({
  type: 'string',
  pattern: HEX,
  minLength: 7,
  maxLength: 7,
  description,
});
const list = (items: object, minItems: number, maxItems: number) => ({
  type: 'array',
  items,
  minItems,
  maxItems,
});
export const TAILORED = {
  city: object({
    knownBy: text(260, 'what a stranger knows this city by at one glance'),
    buildings: list(
      object({
        look: text(420, 'its front, for a painter'),
        colour: colour('what its walls mostly are'),
        share: { type: 'integer', minimum: 1, maximum: 3 },
        top: { enum: [...RACING2_TOPS] },
        tall: { type: 'number', minimum: 0.5, maximum: 1.6 },
      }),
      4,
      4,
    ),
    rise: { enum: [...RACING2_RISES] },
    width: { enum: [...RACING2_WIDTHS] },
    signs: { enum: [...RACING2_SIGNS] },
    across: { enum: [...RACING2_ACROSS] },
    roof: colour('its roofs'),
    lights: colour('its lights at night: along edges, on strings, round gates'),
  }),
  liquid: object({
    foam: colour('its spray and the crests of its waves'),
    glow: { enum: [...GLOWS] },
    thick: { enum: [...THICKS] },
  }),
  things: list(
    object({
      spot: { enum: [...PROP_CELLS, 'sign'] },
      look: text(260, 'the thing, for a painter'),
    }),
    12,
    19,
  ),
};

// ------------------------------------------------------------------ prompt

const nameOf = (spot: Spot) => (spot === 'sign' ? spot : PROP_CELLS[spot]!);
const countOf = (place: Scenery, spot: Spot) =>
  THING_ROWS[place].flat().filter((other) => other === spot).length;
/** What there is to invent for a place: each spot, how many, and its job. */
export function spotsSaid(place: Scenery): string[] {
  const cells = propCells(place).flatMap((cell) => {
    const count = countOf(place, PROP_CELLS.indexOf(cell));
    return count ? [`${count} for "${cell}": ${PLACES[place].objects[cell]!.job}`] : [];
  });
  const signs = countOf(place, 'sign');
  return signs
    ? [
        ...cells,
        `${signs} for "sign": hangs on the walls of the buildings, flat and seen from the front. A shape and a picture without any writing: what this city sells, serves, forbids or believes in. Some tall and slim, one round, one wide`,
      ]
    : cells;
}

export const TAILORED_SAID = `CITY: only for "city" and "skycity"; for any other place write it as short as the form allows, it is not used. The game builds the city in 3D from what you say here, so this is where two cities stop looking alike. First write in "knownBy" what a stranger would know THIS city by at one glance, from its century, its climate, its people and what they live by. Then everything else follows from that:
- "buildings": four kinds, all of the time and the kind of city the player asked for, and then as unlike each other as that allows: a futuristic city has no old stone houses and no clock towers, an old town has no glass offices. They differ in what they are for, in shape, colour and windows. "look" is all a painter hears of its front, in 35 to 55 words: what kind of building it is, its walls, the SHAPE of its windows and what is between them, and what sticks out of or hangs on it (balconies, pipes, shutters, laundry, plants, buttresses, cables). In "skycity" describe one storey, which is repeated all the way up: no roof, no street door. In "city" describe its storeys, but not how many there are nor how it ends, and then, after the words "Ground floor:", what is at the street: an open kitchen, a workshop, a shuttered stall, a stable gate. No two have the same windows. "colour" is what its walls mostly are: four clearly different ones that suit each other, and none nearly white or nearly black. Nothing is said of signs or writing: signs are things. "Ground floor:" is written for "city" only.
- "share": how often each is met, from 1, rare, to 3. "top": how it ends: "flat", "steps" (set back twice, with a narrow top), "gable" (a pitched roof), "spire" (a needle), "dome". "tall": its height against the rest, 0.5 to 1.6.
- "rise": "low" is two or three storeys, "middling" five, "high" ten, "towering" as far as one can see. "width": in "narrow" the walls stand right beside the racers, as in an alley or a canyon, "grand" is a wide avenue. "signs": how many hang on the walls, from "none" to "everywhere". "across": what leads over the track from wall to wall: "strings" of little lanterns, "bridges", or "nothing".
- "roof" and "lights" are two colours that no other city of its kind would have together.
Towers of dark glass with pink and turquoise neon are what everybody thinks of first. Write that only when the player asked for it in so many words; a city of the future can as well be of white shells and hanging gardens, of brass, of paper, of coral or of toy bricks.

FAR VIEWS: where a sky has no template, "view" ends with what stands on the horizon. Say first the ONE thing this world is known by from afar, which the race is about or named after, and what it is doing: a castle on a crag with all its windows lit, the wreck of an ocean liner, a mountain with a hole through it. It towers over the rest and is in all three skies, nearer each time. Then two or three smaller kinds of thing around it, each with an outline of its own. In a city it is a building no other city has.

THREE SKIES, THREE HOURS: violet and orange dusk is the sky everybody writes first, whatever the game. At most one of the three is that, and never the first unless the player asked for an evening. Others are a white noon with towering clouds, a green storm, a cold blue morning with mist, a night with a huge moon, falling snow, a yellow dust haze: what this world would have.

LIQUID: "water" among the surfaces is whatever flows in this world, and it is what jet skis race on: lava on a volcano, syrup in a sweet shop, slime in a laboratory, and water only where nothing better belongs. Its "look" is what its surface shows when seen from exactly above and what tells it from every other liquid, in 30 to 60 words: plates of dark crust with glowing cracks between them, fat bubbles and stringy folds, slow marbled swirls. "liquid" is how it behaves: "glow" is strong for what is molten or shines by itself, "thick" is thin like water, creamy, or thick like syrup, "foam" the colour of its spray.

THINGS: what a racer passes, painted together on one large sheet and cut out one by one. They have no template, so this is where a world becomes unlike any other: you invent each one, shape and all, for a spot in the list of the place you chose, exactly as many for each spot as that list says. Ask first what only THIS game would have there: look at the hero's trade, what is being raced for, the rivals and the names of the races, and only then at what any place of its kind has. A race for a stolen recipe passes a pepper mill as tall as a house; one between clockmakers passes a cuckoo leaning out of a tower. But the world stays what the player asked for: most of what stands in a jungle grows, most of what stands in a street belongs in one.
- Several for one spot are different THINGS, never two versions or colours of one: whoever drives a whole lap should keep seeing something new. No two of the whole sheet have the same outline, and each is known by its outline alone.
- Say in 15 to 28 words what it is, its outline, its parts, materials and colours. Its proportions are those of its spot, but write only what is seen: nothing of the spot, the sizes or these rules.
- Each is ONE solid thing in one piece: nothing loose around it, no smoke or steam, no beam of light, no puddle or shadow, nothing as thin as a wire standing alone. It is seen whole, straight from the side, and may be seen in a mirror.
- No lettering or signs of writing on any of them, not even on a sign, and no people. An animal or a statue is welcome where it fits. A sun, a moon or a planet belongs in a sky, never among the things of open land or a city.
- "lamp" is yes when the things for "first" give light.`;

// ---------------------------------------------------------- filling the gaps

const DEFAULT_CITY: CityWords = {
  buildings: [
    { look: PLACES.city.surfaces.rock!.like, colour: '#8a5a4a', share: 3, top: 'flat', tall: 1 },
    {
      look: 'smooth rendered walls with wide white windows and narrow balconies. Ground floor: a lit shop window under a plain awning',
      colour: '#5a6a80',
      share: 2,
      top: 'steps',
      tall: 1.1,
    },
    {
      look: 'ribbed stone piers from top to bottom with tall narrow windows between them. Ground floor: a row of round arches',
      colour: '#a08a68',
      share: 2,
      top: 'spire',
      tall: 1.2,
    },
    {
      look: 'plaster with small shuttered windows and flower boxes. Ground floor: a wide wooden gate',
      colour: '#7a6a8a',
      share: 1,
      top: 'gable',
      tall: 0.8,
    },
  ],
  rise: 'high',
  width: 'ordinary',
  signs: 'few',
  across: 'nothing',
  roof: '#4a5470',
  lights: '#ffc878',
};

type Answer = Partial<Record<string, unknown>>;
const asked = (value: unknown): Answer =>
  typeof value === 'object' && value !== null ? (value as Answer) : {};
const one = <T extends string>(of: readonly T[], value: unknown, or: T): T =>
  of.includes(value as T) ? (value as T) : or;
const hex = (value: unknown, or: string) =>
  typeof value === 'string' && new RegExp(HEX).test(value) ? value : or;
const number = (value: unknown, low: number, high: number, or: number) =>
  typeof value === 'number' && Number.isFinite(value) ? Math.max(low, Math.min(high, value)) : or;

/** A tower's storey is stacked all the way up: a street door said of it would
 * be too. */
const frontOf = (look: string, place: Scenery) =>
  place === 'skycity' ? look.replace(/\s*\bground floor:.*$/is, '') : look;

/** The model's answer as something every later step can rely on. */
export function settledTailored(
  answer: unknown,
  place: Scenery,
  objects: Readonly<Record<PropCell, string>>,
  foam: string,
): Racing2Tailored {
  const given = asked(answer);
  const city = asked(given.city);
  const kinds = Array.isArray(city.buildings) ? city.buildings : [];
  const liquid = asked(given.liquid);
  const said = (Array.isArray(given.things) ? given.things : []).map(asked).flatMap((thing) => {
    const look = plain(thing.look, 8, 260);
    const cell = PROP_CELLS.indexOf(thing.spot as PropCell);
    const spot: Spot | null = thing.spot === 'sign' ? 'sign' : cell >= 0 ? cell : null;
    return look && spot !== null ? [{ spot, look }] : [];
  });
  // As many for each spot as the sheet has room for, and at least one.
  const things = [...new Set(THING_ROWS[place].flat())].flatMap((spot) => {
    const own = said.filter((thing) => thing.spot === spot).slice(0, countOf(place, spot));
    return own.length || spot === 'sign' ? own : [{ spot, look: objects[PROP_CELLS[spot]!] }];
  });
  return {
    city: isCity(place)
      ? {
          buildings: DEFAULT_CITY.buildings.map((or, n) => {
            const kind = asked(kinds[n]);
            return {
              look: frontOf(plain(kind.look, 8, 420) ?? or.look, place),
              colour: hex(kind.colour, or.colour),
              share: Math.round(number(kind.share, 1, 3, or.share)),
              top: one(RACING2_TOPS, kind.top, or.top),
              tall: number(kind.tall, 0.5, 1.6, or.tall),
            };
          }),
          rise: one(RACING2_RISES, city.rise, DEFAULT_CITY.rise),
          width: one(RACING2_WIDTHS, city.width, DEFAULT_CITY.width),
          signs: one(RACING2_SIGNS, city.signs, DEFAULT_CITY.signs),
          across: one(RACING2_ACROSS, city.across, DEFAULT_CITY.across),
          roof: hex(city.roof, DEFAULT_CITY.roof),
          lights: hex(city.lights, DEFAULT_CITY.lights),
        }
      : null,
    liquid: {
      foam: hex(liquid.foam, foam),
      glow: one(GLOWS, liquid.glow, 'none'),
      thick: one(THICKS, liquid.thick, 'thin'),
    },
    things,
  };
}

/** The rows of a game's sheet: a place's, without what was not invented. */
export function rowsOf(place: Scenery, { things }: Racing2Tailored): Spot[][] {
  const left = new Map<Spot, number>();
  for (const { spot } of things) left.set(spot, (left.get(spot) ?? 0) + 1);
  return THING_ROWS[place]
    .map((row) =>
      row.filter((spot) => {
        const count = left.get(spot) ?? 0;
        left.set(spot, count - 1);
        return count > 0;
      }),
    )
    .filter((row) => row.length);
}
/** The words in the order their things are on the sheet. */
export function laidOut(
  place: Scenery,
  tailored: Racing2Tailored,
): { spot: Spot; look: string }[][] {
  const left = [...tailored.things];
  return rowsOf(place, tailored).map((row) =>
    row.map(
      (spot) =>
        left.splice(
          left.findIndex((thing) => thing.spot === spot),
          1,
        )[0]!,
    ),
  );
}

// ---------------------------------------------------- as the game is told it

export const cityOf = ({ buildings, ...city }: CityWords): Racing2City => ({
  buildings: buildings.map(({ share, top, tall }) => ({ share, top, tall })),
  rise: city.rise,
  width: city.width,
  signs: city.signs,
  across: city.across,
  roof: city.roof,
  lights: city.lights,
});
const GLOWING: Record<Glow, number> = { none: 0, some: 0.35, strong: 1 };
const THICKNESS: Record<Thick, number> = { thin: 0, creamy: 0.5, thick: 0.85 };
export function liquidOf({ liquid }: Racing2Tailored): Racing2Liquid {
  const glow = GLOWING[liquid.glow];
  // Its spray is lit, and shines where it does.
  const [r, g, b] = rgb(liquid.foam).map((v) => +((v / 255) * (1.2 + glow * 0.6)).toFixed(3));
  return { foam: [r!, g!, b!], glow, thick: THICKNESS[liquid.thick] };
}
/** Plain water, which has a template of its own. */
export const isWater = ({ liquid }: Racing2Tailored) =>
  liquid.glow === 'none' && liquid.thick === 'thin';
export { nameOf };
