// What a V2 horizontal shooter looks and sounds like, written by a text model
// right after the design and before anything is painted: the ship in profile,
// three enemy fleets, the caves flown through and what lies behind them, the
// flagship, the music and the story scenes, each in words a painter can work
// from (hshooter2-prompts.ts).
//
// It works as the vertical shooter's does (shooter2-world.ts), whose fields it
// shares: whatever the answer lacks is filled from the design itself, so this
// step can make a game plainer but never stop one.
import { WALL_FORMS, type WallForm } from '@sparkade/archetypes';
import { WEATHER_KINDS, type DesignDoc } from '@sparkade/shared';
import {
  SIZES,
  each,
  object,
  overlay,
  pilotLines,
  plain,
  shooter2Newcomers,
  sizeWord,
  text,
  track,
  worldFromDesign as worldFromAbove,
  type Shooter2Fleet,
  type Shooter2Place,
  type Shooter2World,
} from './shooter2-world';

export const HSHOOTER2_WORLD_VERSION = 'hshooter2-world-v4';

/** How many strips each place's walls are painted in. */
export const CAVE_STRIPS: Readonly<Record<Shooter2Place, number>> = {
  level1: 4,
  level2: 4,
  level3: 4,
  boss: 1,
};

export interface HShooter2Cave {
  /** What its roof and floor are made of, all along. */
  walls: string;
  /** What kind of outline that makes: the one they are painted over. */
  form: WallForm;
  /** What is new in them in each stretch, from its start to its end. */
  strips: string[];
  /** What is seen far behind it, through the opening. */
  far: string;
  /** The walls' own middling colour, for one the computer has to draw. */
  colour: string;
}

export interface HShooter2World extends Pick<
  Shooter2World,
  | 'pilot'
  | 'place'
  | 'newcomer'
  | 'fleets'
  | 'mine'
  | 'boss'
  | 'pickups'
  | 'shots'
  | 'sky'
  | 'lightning'
  | 'sizes'
  | 'music'
  | 'scenes'
> {
  ship: { name: string; look: string };
  /** What fills the way between the walls: `open water`, `open air`. */
  open: string;
  caves: Record<Shooter2Place, HShooter2Cave>;
}

// ------------------------------------------------------------------ schema

const fleet = (sixth: string) =>
  object({
    look: text(420, 'colours, make and the one glowing accent of the whole fleet'),
    popcorn: text(240, 'the smallest and plainest, short and rounded'),
    weaver: text(240, 'light and slender, with fins, wings or a tail that ripple'),
    tank: text(240, 'the largest and heaviest, tall and thick, two stubby cannons at the front'),
    turret: text(
      240,
      'a squat gun on a wide flat foot that stands on rock, one thick barrel pointing up and to the left',
    ),
    kamikaze: text(240, 'a long thin ram, more than twice as long as it is tall'),
    sixth: text(260, sixth),
  });
const PLACES = ['level1', 'level2', 'level3', 'boss'] as const;

export const HSHOOTER2_WORLD_SCHEMA: Record<string, unknown> = object({
  ship: object({
    name: text(150, 'the ship in a dozen words'),
    look: text(460, 'hull, canopy, fins, engines, nose, seen from the side; colours of each'),
  }),
  pilot: text(260),
  place: text(220),
  open: text(40, 'what the ship flies through: open water, open air, empty space'),
  newcomer: { enum: ['minelayer', 'lancer'] },
  fleets: object({
    level1: fleet('the escort drone of the flagship: compact, one large round lens at its front'),
    level2: fleet('the newcomer of level 2'),
    level3: fleet('the other newcomer'),
  }),
  mine: text(260),
  boss: object({ look: text(620), material: text(160, 'what its hull and sides are made of') }),
  pickups: object({ frame: text(120), missile: text(120) }),
  shots: object({ player: text(60), enemy: text(60) }),
  caves: each(PLACES, (name) =>
    object({
      walls: text(260, 'what roof and floor are made of'),
      form: { enum: [...WALL_FORMS] },
      strips: {
        type: 'array',
        minItems: CAVE_STRIPS[name],
        maxItems: CAVE_STRIPS[name],
        items: text(300),
      },
      far: text(360, 'its main colour first, then what is seen far behind the walls'),
      colour: { type: 'string', maxLength: 7, description: 'the walls in one colour, #rrggbb' },
    }),
  ),
  sky: each(PLACES, () =>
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
  music: each(PLACES, () => track),
  scenes: each(['intro', 'boss', 'victory', 'defeat'] as const, () => text(520)),
});

// ------------------------------------------------------------------ prompt

const systemFor = (
  photo: boolean,
) => `You are the art director of a painted horizontal arcade shooter. The game is already designed; you write what every picture shows and how the music sounds. Painters who know nothing of the game work from each of your descriptions ALONE, so every one is concrete and complete: shapes, materials, colours. Never write "the same as", "see above", a level's name or a plot point where a look belongs.

Everything in play is seen EXACTLY FROM THE SIDE. The player's ship flies to the right through a long passage with a roof and a floor; the enemies come from the right and face left.

COLOURS decide whether the game can be played. Work them out first:
- The player's ship owns two or three bright colours. No enemy, enemy shot or mine uses them.
- Each fleet has two bright main colours of its own that stand out strongly from the walls and the far view of its level, and from the other two fleets. Name the main colours, and the colours it must avoid.
- Enemy shots, and the one glowing lamp or lens every enemy carries, share one hot colour that appears nowhere else in the game. The player's shots are pale and of a clearly different hue.
- Walls are middling to dark with modest colour. Far views are quiet and hazy, and plainly paler than the walls in front of them, so that the way through can always be seen. A far view also has a main colour of its own, a different hue from the walls of its level (warm behind cold rock, cold behind warm), and no two of the four far views share one: at most ONE of them is blue, and none comes near the colours of the player's ship (nothing red, orange or peach behind a red one). Say it first in "far". Each of the four places differs from the others in both main colour and kind of place, so that each level is plainly somewhere new; the last level is the grandest.
- Pure bright green and pure magenta or hot purple-pink appear on nothing solid: they are the painters' cut-out colours. Walls never contain magenta, pink or bright purple.

ENEMIES: each fleet is one family with its own shape idea (moths, fish, beetles, kites, bats, sharks...), different from level to level. Within it, each kind keeps the shape its schema entry asks for, so a player always knows it. The TURRET does not fly: it stands on the floor, and hangs from the roof, on a wide flat foot. Two newcomers join later: a MINELAYER, a long low blunt carrier with a row of three round mines in open bays along its underside; and a LANCER, longer than it is tall, two long parallel prongs pointing to the left with a large round glowing lens held between them at their root. "newcomer" says which of them level 2 brings; level 3 brings the other. Describe it as "sixth" in that fleet.

SHIP: seen in profile, nose to the right: about three times as long as it is tall, a bold simple outline. Follow the design's vehicle. MINE: a perfectly round ball with a broad band, short blunt spikes and one round lamp in the exact middle.

FLAGSHIP: seen in profile, facing left: a giant about one and a half times as long as it is tall, filling most of the height of the screen, with one large round glowing core low in the front half of its hull, in open view.

CAVES: each place is a passage between solid masses: rock, roots, ruins, ice, machinery, wreckage, coral, city undersides, even walls of thick storm cloud - whatever the level's own place is made of. "walls" says what both roof and floor are made of from start to end: the material and its colours, never how its edge runs. "form" says how the edge runs, and follows from what most of the wall is made of: "built" for what hands or machines made, with flat runs, square steps and pillars (steel, machinery, brick, cut stone, houses, a ship's hull); "jagged" for what breaks into flat faces and sharp points (crystal, ice, glass, slate, torn wreckage); "grown" for what swells into round bulges (coral, cloud, fungus, sweets, flesh); "rock" for what is rough and uneven (boulders, earth, sand, bark, roots, heaps of things). "strips" is the journey, one entry a stretch, each naming four or five concrete things set INTO that same material, with their colours, and each with something new to see; the last leads up to what comes next, and the way runs on through it: no end wall, and no gate, door, hatch or arch that would stand across it. Never describe anything that floats, hangs down on a chain or crosses the passage: the way through stays open. "far" is what is seen a long way behind, layer after layer, hazy and calm; nothing near. The boss is fought in one chamber, more dangerous than all before, that can repeat without end.

SKY: weather and thin drifting mist (0 none, 0.2 a little, 0.5 a lot) that suit each place; "none" indoors, under water or in space. lightning: the one later level, if any, where strikes burst between roof and floor.

SIZES: small ship and enemies for swarms and close dodging, large for heavy craft; "usual" otherwise.

MUSIC: one instrumental track each. The mood in a dozen words, for a composer; each level faster and more urgent than the last (about 130, 142, 154, boss 166 beats a minute).

PILOT: ${pilotLines(photo)}

SCENES: four story pictures, each one moment with its light and place. Write {pilot} where the pilot appears (intro, victory and defeat; not boss). The ship is whole and large in every one, and always shut: nobody is ever seen in it, so {pilot} is outside it, close by, while it waits where such a craft would (a landing pad, a deck, a dock, a ledge). boss: the flagship looms at the upper right, the ship small at the lower left. defeat: sad but hopeful, nobody is hurt.

Every string is plain ASCII. No brand names, no real people, no living artists.`;

export function hshooter2WorldPrompt(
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

const FLEETS: readonly Omit<Shooter2Fleet, 'sixth'>[] = [
  {
    look: 'raiders in polished crimson lacquer and pale bone-white plates, black iron joints, and one hot pink glowing lamp each. Bright crimson and bone white are by far the largest colours.',
    popcorn:
      'a small, simple dart: a short rounded crimson body with one bone-white fin above and one below, a pink lamp at its front. The lightest, plainest one.',
    weaver:
      'a slender glider: a slim crimson body with one long bone-white fin rippling along its back and a forked tail.',
    tank: 'a heavy armoured barge: a tall, thick, blunt hull of overlapping bone-white armour plates over crimson, with two stubby cannons at the front. The largest and heaviest one.',
    turret:
      'a squat domed gun: a half-round crimson dome with a bone-white rim on a wide flat iron foot, and one thick cannon barrel pointing up and to the left.',
    kamikaze:
      'a long thin spike of a craft: a needle-sharp bone-white ram pointing to the left, a narrow crimson body and two back-swept fins at the rear. More than twice as long as it is tall.',
  },
  {
    look: 'a second wing built like great moths: deep royal blue lacquer and pale cream plates with bold crimson eye-spots, black iron joints, and one hot pink glowing lamp each. Cream and royal blue are by far the largest colours.',
    popcorn:
      'a small, simple moth: a short blue body with one rounded cream wing raised above it, a pink lamp at its front. The lightest, plainest one.',
    weaver:
      'a broad-winged moth seen from the side: a slim blue body under two large cream wings with a crimson eye-spot each, held up and back.',
    tank: 'a heavy cargo barge like a fat cocoon: a tall thick oval hull of overlapping cream plates banded with blue, with two stubby cannons at the front. The largest and heaviest one.',
    turret:
      'a gun like an opening flower: three broad cream petal plates around a blue bulb on a wide flat iron foot, and one thick cannon barrel pointing up and to the left.',
    kamikaze:
      'a hawk-moth ram: a long needle-sharp cream spike pointing to the left, a narrow blue body and short wings held tight against it. More than twice as long as it is tall.',
  },
  {
    look: 'an iron guard of bat-like machines: pale ice-blue steel and bone-white armour plates with orange panels, black iron ribs, and one hot pink glowing lamp each. Pale ice blue and bone white are by far the largest colours.',
    popcorn:
      'a small bat-winged dart: a slim bone-white body with one short scalloped ice-blue wing raised above it, a pink lamp at its front. The lightest, plainest one.',
    weaver:
      'a bat glider seen from the side: one long scalloped ice-blue wing with black iron ribs like fingers above a small bone-white body.',
    tank: 'a siege barge: a tall, thick, square hull of heavy bone-white armour with orange panels and rivets, and a domed gun turret on top, two cannons to the front. The largest and heaviest one.',
    turret:
      'a sentry gun: a sturdy ice-blue steel block with a bone-white shield in front of it on a wide flat riveted foot, and one long cannon barrel pointing up and to the left.',
    kamikaze:
      'a diving bat: ribbed ice-blue wings folded flat along a narrow bone-white body, ending in a sharp black beak pointing to the left. More than twice as long as it is tall.',
  },
];
const SIXTH = {
  pod: 'a compact escort gun drone: a rounded shield plate with two claws curving forward to the left, one above and one below a large round pink lens.',
  minelayer:
    'a mine carrier: a long, low, blunt hull with pale edges, and a row of three round black iron mines sitting in open bays along its underside.',
  lancer:
    'a beam lancer like a giant tuning fork lying on its side: two long parallel pale prongs pointing to the left, with a large round glowing pink lens held between them at their root and a short tail with two fins at the right. Longer than it is tall.',
} as const;
const JOURNEYS = [
  'the plain material itself, rough and broken, with a few small growths and lights in it',
  'the same, now with larger growths and the first remains of something built set into it',
  'the richest part: big half-buried built pieces, beams, wheels and arches set into it, with small lights',
  'heavier and darker, with worn metal plates, pipes and carved blocks set into it, toward what comes next',
] as const;
const COLOURS: Readonly<Record<Shooter2Place, string>> = {
  level1: '#4a5a4c',
  level2: '#5a5148',
  level3: '#46505e',
  boss: '#54433f',
};

/** A world put together from the design alone. */
export function worldFromDesign(design: DesignDoc): HShooter2World {
  const {
    ship,
    fleets: _fleets,
    grounds,
    lightning: _lightning,
    ...shared
  } = worldFromAbove(design);
  const cave = (place: Shooter2Place): HShooter2Cave => ({
    walls:
      place === 'boss'
        ? `dark scarred rock and iron of this place: ${grounds.boss.place.slice(0, 180)}`
        : `rugged rock of this place: ${grounds[place].place.slice(0, 200)}`,
    form: 'rock',
    strips: JOURNEYS.slice(0, CAVE_STRIPS[place]).map(String),
    far: grounds[place].place.slice(0, 360),
    colour: COLOURS[place],
  });
  return {
    ...shared,
    ship: { name: ship.name, look: ship.look },
    open: 'open air',
    fleets: {
      level1: { ...FLEETS[0]!, sixth: SIXTH.pod },
      level2: { ...FLEETS[1]!, sixth: SIXTH.minelayer },
      level3: { ...FLEETS[2]!, sixth: SIXTH.lancer },
    },
    mine: 'a round black iron mine: a perfectly round ball with a broad bone-white band, eight short thick blunt spikes evenly around it, and one large round hot pink lamp in the exact middle',
    boss: {
      ...shared.boss,
      material: 'hull and armour plates',
    },
    caves: {
      level1: cave('level1'),
      level2: cave('level2'),
      level3: cave('level3'),
      boss: { ...cave('boss'), strips: ['one dangerous chamber that goes on and on'] },
    },
    lightning: 'level3',
  };
}

/** The model's answer as a world every later step can rely on. */
export function settledWorld(answer: unknown, design: DesignDoc): HShooter2World {
  const base = worldFromDesign(design);
  const worded = {
    ...base,
    sizes: { ship: sizeWord(base.sizes.ship), enemies: sizeWord(base.sizes.enemies) },
  };
  const world = overlay(worded, answer, HSHOOTER2_WORLD_SCHEMA);
  const newcomers = shooter2Newcomers(world);
  // A newcomer the answer left out is described as itself, whichever level it
  // comes on.
  const given = (answer as { fleets?: Record<string, { sixth?: unknown }> } | null)?.fleets;
  for (const level of ['level2', 'level3'] as const)
    if (!plain(given?.[level]?.sixth, 8, 260))
      world.fleets[level] = { ...world.fleets[level], sixth: SIXTH[newcomers[level]] };
  for (const name of ['intro', 'victory', 'defeat'] as const)
    if (!world.scenes[name].includes('{pilot}')) world.scenes[name] += ' {pilot} is with it.';
  for (const place of PLACES)
    if (!/^#[0-9a-f]{6}$/i.test(world.caves[place].colour))
      world.caves[place] = { ...world.caves[place], colour: COLOURS[place] };
  return {
    ...world,
    sizes: { ship: SIZES[world.sizes.ship], enemies: SIZES[world.sizes.enemies] },
  };
}
