// What a V2 vertical shooter looks and sounds like, written by a text model
// right after the design and before anything is painted: the ship, three enemy
// fleets, the places flown over, the flagship, the music and the story scenes,
// each in words a painter can work from (shooter2-prompts.ts).
//
// The answer is held to a schema and then to `settledWorld`: whatever is
// missing or too short is filled from the design itself (`worldFromDesign`),
// so this step can make a game plainer but never stop one. The mock provider's
// games use the design's world as it is.
import {
  WEATHER_KINDS,
  type CraftSizes,
  type DesignDoc,
  type Shooter2MusicTrack,
  type WeatherKind,
} from '@sparkade/shared';
import type { Shooter2Newcomer } from '../assets/shooter2-cast';

export const SHOOTER2_WORLD_VERSION = 'shooter2-world-v2';

export type Shooter2Level = 'level1' | 'level2' | 'level3';
const LEVELS = ['level1', 'level2', 'level3'] as const;
export type Shooter2Place = Shooter2Level | 'boss';
/** How many strips each place is painted in: the first level is the shortest. */
export const GROUND_STRIPS: Readonly<Record<Shooter2Place, number>> = {
  level1: 3,
  level2: 4,
  level3: 4,
  boss: 1,
};

export interface Shooter2Fleet {
  /** Its colours and make. */
  look: string;
  popcorn: string;
  weaver: string;
  tank: string;
  turret: string;
  kamikaze: string;
  /** The flagship's escort drone on level 1, the level's newcomer later. */
  sixth: string;
}
export interface Shooter2Ground {
  place: string;
  middle: string;
  sides: string;
  strips: string[];
}
export interface Shooter2World {
  ship: {
    /** In a dozen words, for the game's other pictures. */
    name: string;
    look: string;
    /** What it is made of, listed: "the same ..." */
    parts: string;
    underside: string;
    /** What sits on top of it and cannot be seen from below. */
    onTop: string;
  };
  pilot: string;
  /** The whole world, in a sentence. */
  place: string;
  /** The newcomer of level 2; level 3 brings the other. */
  newcomer: Shooter2Newcomer;
  fleets: Record<Shooter2Level, Shooter2Fleet>;
  mine: string;
  boss: { look: string; material: string };
  pickups: { frame: string; missile: string };
  shots: { player: string; enemy: string };
  grounds: Record<Shooter2Place, Shooter2Ground>;
  sky: Record<Shooter2Place, { weather: WeatherKind; cloud: number }>;
  lightning: 'level2' | 'level3' | 'none';
  sizes: CraftSizes;
  music: Record<Shooter2MusicTrack, { mood: string; bpm: number; key: string }>;
  scenes: Record<'intro' | 'boss' | 'victory' | 'defeat', string>;
}

/** The sizes a design may choose between, as `CraftSizes`. */
export const SIZES = { small: 0.74, usual: 0.85, large: 0.98 } as const;
export type SizeWord = keyof typeof SIZES;

// ------------------------------------------------------------------ schema

export const text = (maxLength: number, description?: string) => ({
  type: 'string',
  minLength: 3,
  maxLength,
  ...(description ? { description } : {}),
});
export const object = (properties: Record<string, object>) => ({
  type: 'object',
  properties,
  required: Object.keys(properties),
  additionalProperties: false,
});
export const each = <K extends string>(names: readonly K[], schema: (name: K) => object) =>
  object(Object.fromEntries(names.map((name) => [name, schema(name)])));

const fleet = (sixth: string) =>
  object({
    look: text(420, 'colours, make and the one glowing accent of the whole fleet'),
    popcorn: text(240, 'the smallest and plainest'),
    weaver: text(240, 'broad and light, wider than it is long'),
    tank: text(240, 'the largest and heaviest, two stubby cannons at the front'),
    turret: text(240, 'a round gun platform, one thick barrel pointing to the bottom'),
    kamikaze: text(240, 'a long thin ram, nearly twice as long as it is wide'),
    sixth: text(260, sixth),
  });
export const track = object({
  mood: text(160),
  bpm: { type: 'integer', minimum: 90, maximum: 180 },
  key: text(16),
});

export const SHOOTER2_WORLD_SCHEMA: Record<string, unknown> = object({
  ship: object({
    name: text(150, 'the ship in a dozen words'),
    look: text(460, 'hull, wings, canopy, engines, nose; colours of each'),
    parts: text(300, 'a plain list of its parts and colours'),
    underside: text(240, 'what is seen from below: plain plating, the same wings'),
    onTop: text(140, 'the parts on top that cannot be seen from below'),
  }),
  pilot: text(260),
  place: text(220),
  newcomer: { enum: ['minelayer', 'lancer'] },
  fleets: object({
    level1: fleet('the escort drone of the flagship: compact, one large round lens'),
    level2: fleet('the newcomer of level 2'),
    level3: fleet('the other newcomer'),
  }),
  mine: text(260),
  boss: object({ look: text(620), material: text(160, 'what its wings or sides are made of') }),
  pickups: object({ frame: text(120), missile: text(120) }),
  shots: object({ player: text(60), enemy: text(60) }),
  grounds: each(['level1', 'level2', 'level3', 'boss'] as const, (name) =>
    object({
      place: text(420),
      middle: text(100),
      sides: text(120),
      strips: {
        type: 'array',
        minItems: GROUND_STRIPS[name],
        maxItems: GROUND_STRIPS[name],
        items: text(280),
      },
    }),
  ),
  sky: each(['level1', 'level2', 'level3', 'boss'] as const, () =>
    object({
      weather: { enum: [...WEATHER_KINDS] },
      cloud: { type: 'number', minimum: 0, maximum: 0.6 },
    }),
  ),
  lightning: { enum: ['level2', 'level3', 'none'] },
  sizes: object({
    ship: { enum: Object.keys(SIZES) },
    enemies: { enum: Object.keys(SIZES) },
  }),
  music: each(['level1', 'level2', 'level3', 'boss'] as const, () => track),
  scenes: each(['intro', 'boss', 'victory', 'defeat'] as const, () => text(520)),
});

// ------------------------------------------------------------------ prompt

/** What is asked of the pilot, in both kinds of shooter. */
export const pilotLines = (photo: boolean): string =>
  photo
    ? "the player, in what they wear below the neck, with its colours. The head is painted after the player's photo, which you do not see: name no hair, no face, no age and nothing worn on the head, here or in the scenes, also where the design does."
    : 'who they are, with their hair, their face and what they wear, each with its colours.';

const systemFor = (
  photo: boolean,
) => `You are the art director of a painted vertical arcade shooter. The game is already designed; you write what every picture shows and how the music sounds. Painters who know nothing of the game work from each of your descriptions ALONE, so every one is concrete and complete: shapes, materials, colours. Never write "the same as", "see above", a level's name or a plot point where a look belongs.

Everything in play is seen from STRAIGHT ABOVE. The player's ship flies up the screen, the enemies come down it.

COLOURS decide whether the game can be played. Work them out first:
- The player's ship owns two or three bright colours. No enemy, enemy shot or mine uses them.
- Each fleet has two bright main colours of its own that stand out strongly from the ground it flies over, and from the other two fleets. Name the main colours, and the colours it must avoid.
- Enemy shots, and the one glowing lamp or lens every enemy carries, share one hot colour that appears nowhere else in the game. The player's shots are pale and of a clearly different hue.
- Grounds are dark to middling and quiet. Each of the four differs from the others in both main colour and kind of place, so that each level is plainly somewhere new; the last level is the grandest.
- Pure bright green appears on nothing that flies: it is the painters' cut-out colour.

ENEMIES: each fleet is one family with its own shape idea (moths, beetles, kites, bells, sharks...), different from level to level. Within it, each kind keeps the shape its schema entry asks for, so a player always knows it. Two newcomers join later: a MINELAYER, a very wide, short, blunt carrier with a row of three round mines in open bays along its rear edge; and a LANCER, longer than it is wide, two long parallel prongs pointing to the bottom with a large round glowing lens held between them at their root. "newcomer" says which of them level 2 brings; level 3 brings the other. Describe it as "sixth" in that fleet.

SHIP: symmetrical left to right, a slender round hull clearly narrower than its wings, wings clearly thinner than the hull. It barrel-rolls, so its underside is seen too. Follow the design's vehicle. MINE: a perfectly round ball with a broad band, short blunt spikes and one round lamp in the exact middle.

FLAGSHIP: much wider than it is long, one large round glowing core in the exact middle of its hull.

GROUNDS: what lies far below, as on a map, with no horizon and no sides of buildings: say what the place is made of, what fills its calm middle, what stands at its left and right, and what it does NOT have (whatever a painter would add from habit, and the other levels' features). "strips" is the journey from the start of the level to its end, one entry a stretch, each with something new to see; the last leads up to what comes next. The boss is fought over one place, more dangerous than all before, that can repeat without end.

SKY: weather and thin low cloud (0 none, 0.2 a little, 0.5 a lot) that suit each place; "none" in space or indoors. lightning: the one later level, if any, where strikes hit the field.

SIZES: small ship and enemies for swarms and close dodging, large for heavy craft; "usual" otherwise.

MUSIC: one instrumental track each. The mood in a dozen words, for a composer; each level faster and more urgent than the last (about 130, 142, 154, boss 166 beats a minute).

PILOT: ${pilotLines(photo)}

SCENES: four story pictures, each one moment with its light and place. Write {pilot} where the pilot appears (intro, victory and defeat; not boss). The ship is whole and large in every one, and always shut: nobody is ever seen in it, so {pilot} is outside it, close by, while it waits where such a craft would (a landing pad, a deck, a dock, a ledge). boss: the flagship looms at the upper right, the ship small at the lower left. defeat: sad but hopeful, nobody is hurt.

Every string is plain ASCII. No brand names, no real people, no living artists.`;

export function shooter2WorldPrompt(
  design: DesignDoc,
  photo = false,
): { system: string; user: string } {
  const [first, second, third, boss] = design.levelPlan;
  const brief = {
    title: design.title,
    tagline: design.tagline,
    vehicle: design.vehicleConcept,
    pilot: design.heroConcept,
    story: design.story,
    levels: [first, second, third],
    boss,
    enemies: design.cast,
    music: design.musicBrief,
    difficulty: design.difficulty,
  };
  return {
    system: systemFor(photo),
    user: `THE GAME'S DESIGN:\n${JSON.stringify(brief, null, 1)}\n\nWrite its world. Reply with only the JSON.`,
  };
}

// ---------------------------------------------------------- filling the gaps

/** Text a painter or the screen can use: plain ASCII, `most` long. What is longer
 * ends with its last whole sentence, or else its last whole phrase. */
export const plain = (value: unknown, least: number, most: number): string | null => {
  if (typeof value !== 'string') return null;
  const clean = value
    .normalize('NFKD')
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u2013\u2014]/g, '-')
    .replace(/[^ -~]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (clean.length < least) return null;
  if (clean.length <= most) return clean;
  const cut = clean.slice(0, most);
  const sentence = cut.lastIndexOf('. ') + 1;
  if (sentence > most * 0.6) return cut.slice(0, sentence);
  const phrase = Math.max(cut.lastIndexOf('; '), cut.lastIndexOf(', '));
  return cut.slice(0, phrase > most * 0.5 ? phrase : cut.lastIndexOf(' ')).trim();
};

const FLEETS: readonly Omit<Shooter2Fleet, 'sixth'>[] = [
  {
    look: 'raiders in polished crimson lacquer and pale bone-white plates, black iron joints, and one hot pink glowing lamp each. Bright crimson and bone white are by far the largest colours.',
    popcorn:
      'a small, simple dart: a rounded crimson body between two short bone-white swept wings, one pink lamp in the middle. The lightest, plainest one.',
    weaver:
      'a manta-like glider: one broad curved crimson wing with bone-white edges and a slim body, wider than it is long.',
    tank: 'a heavy armoured barge: a big, thick, almost square hull of overlapping bone-white armour plates over crimson, with two stubby cannons at the front. The largest and heaviest one.',
    turret:
      'a round floating gun platform: a circular crimson disc with a bone-white ring and four short fins, and one thick cannon barrel at the centre pointing to the bottom.',
    kamikaze:
      'a long thin spike of a craft: a needle-sharp bone-white ram pointing to the bottom, a narrow crimson body and two big back-swept fins at the rear. Nearly twice as long as it is wide.',
  },
  {
    look: 'a second wing built like great moths: deep royal purple lacquer and pale cream plates with bold crimson eye-spots, black iron joints, and one hot pink glowing lamp each. Cream and royal purple are by far the largest colours.',
    popcorn:
      'a small, simple moth: a short purple body between two rounded cream wings, one pink lamp in the middle. The lightest, plainest one.',
    weaver:
      'a broad four-winged moth: two large cream upper wings with a crimson eye-spot on each and two small purple lower wings, much wider than it is long.',
    tank: 'a heavy cargo barge like a fat cocoon: a big, thick, long oval hull of overlapping cream plates banded with purple, with two stubby cannons at the front. The largest and heaviest one.',
    turret:
      'a round gun platform like an open flower: six broad cream petal plates around a purple disc, and one thick cannon barrel at the centre pointing to the bottom.',
    kamikaze:
      'a hawk-moth ram: a long needle-sharp cream spike pointing to the bottom, a narrow purple body and two short swept-back wings held tight. Nearly twice as long as it is wide.',
  },
  {
    look: 'an iron guard of bat-like machines: pale ice-blue steel and bone-white armour plates with cobalt blue panels, black iron ribs, and one hot pink glowing lamp each. Pale ice blue and bone white are by far the largest colours.',
    popcorn:
      'a small bat-winged dart: a slim bone-white body between two short scalloped ice-blue wings, one pink lamp in the middle. The lightest, plainest one.',
    weaver:
      'a broad bat glider: two long scalloped ice-blue wings with black iron ribs like fingers and a small bone-white body, much wider than it is long.',
    tank: 'a siege barge: a big, thick, square hull of heavy bone-white armour with cobalt panels and rivets, and a domed gun turret in its middle with two cannons to the front. The largest and heaviest one.',
    turret:
      'a sentry platform: a sturdy eight-sided ice-blue steel plate with four short thick arms ending in bone-white shields, and one long cannon barrel at the centre pointing to the bottom.',
    kamikaze:
      'a diving bat: ribbed ice-blue wings folded flat along a narrow bone-white body, ending in a sharp black beak pointing to the bottom. Nearly twice as long as it is wide.',
  },
];
const SIXTH = {
  pod: 'a compact escort gun drone: a rounded shield plate with claws curving forward on both sides around one large round pink lens.',
  minelayer:
    'a mine carrier: a wide, flat, blunt wing with pale edges, and a row of three round black iron mines sitting in open bays along its rear edge at the top. Very wide and short.',
  lancer:
    'a beam lancer like a giant tuning fork: two long parallel pale prongs pointing to the bottom, with a large round glowing pink lens held between them at their root and a short tail with two fins at the top. Longer than it is wide.',
} as const;
const JOURNEYS = [
  'the quiet edge of the place, open and simple',
  'more and larger features at both sides, with paths and channels between them',
  'the busiest and richest part, close on both sides',
  'it opens out, darker and emptier, toward what comes next',
] as const;

/** A world put together from the design alone. */
export function worldFromDesign(design: DesignDoc): Shooter2World {
  const vehicle = plain(design.vehicleConcept, 12, 180) ?? 'a nimble little sky ship';
  const levels = design.levelPlan;
  const ground = (ix: number, strips: number): Shooter2Ground => ({
    place: plain(levels[ix]?.look ?? levels[ix]?.summary, 3, 420) ?? design.tagline,
    middle: 'open and calm',
    sides: 'its features',
    strips: JOURNEYS.slice(0, strips).map(String),
  });
  const { bpm, key, themeMood, bossMood } = design.musicBrief;
  const fast = (by: number) => Math.max(90, Math.min(180, bpm + by));
  return {
    ship: {
      name: vehicle,
      look: vehicle,
      parts: 'the same hull, wings, trim, canopy and engines',
      underside:
        'plain riveted hull plating with a dark keel line and the plain undersides of the same wings',
      onTop: 'the canopy',
    },
    pilot: plain(design.heroConcept, 3, 260) ?? 'a pilot in a flight jacket and scarf',
    place: plain(design.tagline, 3, 220) ?? 'a wide sky',
    newcomer: 'minelayer',
    fleets: {
      level1: { ...FLEETS[0]!, sixth: SIXTH.pod },
      level2: { ...FLEETS[1]!, sixth: SIXTH.minelayer },
      level3: { ...FLEETS[2]!, sixth: SIXTH.lancer },
    },
    mine: 'a round black iron mine seen from straight above: a perfectly round ball with a broad bone-white band, eight short thick blunt spikes evenly around it, and one large round hot pink lamp in the exact middle',
    boss: {
      look:
        plain(
          `${levels[3]?.name ?? ''}: ${levels[3]?.look ?? levels[3]?.summary ?? ''}`,
          12,
          420,
        ) ??
        'a colossal armoured flagship with broad wings, rows of cannons and two big round engine drums at the rear.',
      material: 'wings and armour plates',
    },
    pickups: {
      frame: 'round brass-framed glass medallion',
      missile: 'a slim brass rocket with fins',
    },
    shots: { player: 'pale mint and turquoise light', enemy: 'hot pink and magenta' },
    grounds: {
      level1: ground(0, GROUND_STRIPS.level1),
      level2: ground(1, GROUND_STRIPS.level2),
      level3: ground(2, GROUND_STRIPS.level3),
      boss: { ...ground(3, 1), strips: ['one dangerous place that goes on and on'] },
    },
    sky: {
      level1: { weather: 'none', cloud: 0 },
      level2: { weather: 'none', cloud: 0.4 },
      level3: { weather: 'rain', cloud: 0.2 },
      boss: { weather: 'rain', cloud: 0 },
    },
    lightning: 'level3',
    sizes: { ship: SIZES.usual, enemies: SIZES.usual },
    music: {
      level1: { mood: themeMood, bpm: fast(0), key },
      level2: { mood: `${themeMood}, higher and quicker`, bpm: fast(10), key },
      level3: { mood: `${themeMood}, darker and relentless`, bpm: fast(20), key },
      boss: { mood: bossMood, bpm: fast(30), key },
    },
    scenes: {
      intro:
        'dawn. The ship stands ready in the foreground, seen from the front and slightly above, turned three quarters to the right, its lamp just lit. {pilot} stands beside its wing looking up at the sky.',
      boss: 'a storm. The colossal flagship comes out of torn cloud at the upper right, facing us and filling more than half of the picture. The small ship flies toward it from the lower left, seen from behind and above, banking, dwarfed by it.',
      victory:
        'clear bright sunrise. The ship has just landed in the foreground, seen from the front and slightly above, turned three quarters to the left. {pilot} stands beside its wing with one arm raised high, waving. Warm, joyful light.',
      defeat:
        'blue night with low mist. The ship sits dark and tired on the ground, seen from the front and slightly above, turned three quarters to the left, thin smoke from one engine. {pilot} sits beside it, resting by one small lantern. A thin line of dawn far away: sad but hopeful, nobody is hurt.',
    },
  };
}

/** Fills `into`'s every field from `from` where that has a usable one: a text
 * of sensible length, a number within its limits, one of the listed words. */
export function overlay<T>(into: T, from: unknown, schema: Record<string, unknown>): T {
  if (typeof into === 'string' && !schema.enum)
    return (plain(from, Math.min(8, into.length), Number(schema.maxLength ?? 400)) ?? into) as T;
  if (schema.enum) return ((schema.enum as unknown[]).includes(from) ? from : into) as T;
  if (typeof into === 'number')
    return (
      typeof from === 'number' && Number.isFinite(from)
        ? Math.max(Number(schema.minimum), Math.min(Number(schema.maximum), from))
        : into
    ) as T;
  if (Array.isArray(into)) {
    const given = Array.isArray(from) ? from : [];
    return into.map((entry, n) =>
      overlay(entry, given[n], schema.items as Record<string, unknown>),
    ) as T;
  }
  const given = (typeof from === 'object' && from !== null ? from : {}) as Record<string, unknown>;
  const properties = schema.properties as Record<string, Record<string, unknown>>;
  return Object.fromEntries(
    Object.entries(into as Record<string, unknown>).map(([name, value]) => [
      name,
      overlay(value, given[name], properties[name]!),
    ]),
  ) as T;
}

export const sizeWord = (size: number): SizeWord =>
  (Object.keys(SIZES) as SizeWord[]).find((word) => SIZES[word] === size) ?? 'usual';

/** The model's answer as a world every later step can rely on. */
export function settledWorld(answer: unknown, design: DesignDoc): Shooter2World {
  const base = worldFromDesign(design);
  const worded = {
    ...base,
    sizes: { ship: sizeWord(base.sizes.ship), enemies: sizeWord(base.sizes.enemies) },
  };
  const world = overlay(worded, answer, SHOOTER2_WORLD_SCHEMA);
  const newcomers: Record<'level2' | 'level3', Shooter2Newcomer> = shooter2Newcomers(world);
  // A newcomer the answer left out is described as itself, whichever level it
  // comes on.
  const given = (answer as { fleets?: Record<string, { sixth?: unknown }> } | null)?.fleets;
  for (const level of ['level2', 'level3'] as const)
    if (!plain(given?.[level]?.sixth, 8, 260))
      world.fleets[level] = { ...world.fleets[level], sixth: SIXTH[newcomers[level]] };
  for (const name of ['intro', 'victory', 'defeat'] as const)
    if (!world.scenes[name].includes('{pilot}')) world.scenes[name] += ' {pilot} is with it.';
  return {
    ...world,
    sizes: { ship: SIZES[world.sizes.ship], enemies: SIZES[world.sizes.enemies] },
  };
}

/** Which new enemy each later level brings. */
export const shooter2Newcomers = ({
  newcomer,
}: Pick<Shooter2World, 'newcomer'>): Record<'level2' | 'level3', Shooter2Newcomer> => ({
  level2: newcomer,
  level3: newcomer === 'minelayer' ? 'lancer' : 'minelayer',
});

export { LEVELS as SHOOTER2_LEVELS };
