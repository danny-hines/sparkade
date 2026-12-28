// What an adventure2 game looks and sounds like, written by a text model right
// after the design and before anything is painted: what its idea is here (the
// two worlds and what crosses between them, or the hook and the place it is
// thrown in), the three areas, the hero, the foes, the guardian, the music and
// the story scenes, each in words a painter can work from
// (adventure2-prompts.ts). It also picks what the rules leave open: the law of
// the other world or of the place, the guardian's temper, the weapon.
//
// It works as the shooters' worlds do (shooter2-world.ts): whatever the answer
// lacks is filled from the design itself, so this step can make a game plainer
// but never stop one.
import { makeDungeon } from '@sparkade/archetypes';
import {
  ADVENTURE2_LAWS,
  ADVENTURE2_TEMPERS,
  ADVENTURE2_WEAPONS,
  WEATHER_KINDS,
  worldsOf,
  type Adventure2Idea,
  type Adventure2Law,
  type Adventure2Temper,
  type Adventure2Weapon,
  type DesignDoc,
  type Shooter2MusicTrack,
  type WeatherKind,
} from '@sparkade/shared';
import type { GroundColours, GroundEdges } from '../assets/adventure2-grounds';
import { sha256 } from './painting';
import { each, object, overlay, plain, text, track } from './shooter2-world';

export const ADVENTURE2_WORLD_VERSION = 'adventure2-world-v5';

const WORLDS = ['here', 'there'] as const;
/** World 0 of the rules, and world 1, which a game of the hook has not. */
export type Adventure2SideName = (typeof WORLDS)[number];
export const ADVENTURE2_AREA_KEYS = ['area1', 'area2', 'area3'] as const;
const AREAS = ADVENTURE2_AREA_KEYS;
export type Adventure2AreaKey = (typeof AREAS)[number];

export const sidesOf = (idea: Adventure2Idea): readonly Adventure2SideName[] =>
  WORLDS.slice(0, worldsOf(idea));

/** One area, as one of the worlds has it. */
export interface Adventure2Face {
  /** The whole place, in a phrase. */
  is: string;
  floor: string;
  walls: string;
  drop: string;
  light: string;
  weather: WeatherKind;
  /** For one the computer has to draw. */
  colours: GroundColours;
}
export interface Adventure2AreaLook extends Record<Adventure2SideName, Adventure2Face> {
  name: string;
  line: string;
  /** Cut and built, or grown and broken. */
  edges: GroundEdges;
}
interface Thing {
  name: string;
  look: string;
}
/** The one world of a game of the hook is `here`; what is said of `there` is the
 * same again and nothing reads it. */
export interface Adventure2WorldLook {
  idea: Adventure2Idea;
  /** What its rooms are made from. */
  seed: number;
  /** What each world is called on screen. */
  names: Record<Adventure2SideName, string>;
  /** The light of each, `#rrggbb`. */
  glow: Record<Adventure2SideName, string>;
  law: Adventure2Law;
  temper: Adventure2Temper;
  weapon: { kind: Adventure2Weapon; look: string };
  hero: string;
  /** The foes of each world; with the hook, those that come close and those that
   * throw. */
  foes: Record<Adventure2SideName, string>;
  guardian: Thing;
  tool: Thing;
  shard: Thing;
  /** Crosses over; with the hook, the hatch that leads back from a dead end. */
  pool: string;
  /** Is pushed; with the hook, the crate that is pulled. */
  stone: string;
  /** What some foes hold before them. */
  shield: string;
  /** What the hook holds on to, and what it pulls out of a wall. */
  post: string;
  ring: string;
  areas: Record<Adventure2AreaKey, Adventure2AreaLook>;
  music: Record<Shooter2MusicTrack, { mood: string; bpm: number; key: string }>;
  scenes: Record<'intro' | 'boss' | 'victory' | 'defeat', string>;
}

// ------------------------------------------------------------------ schema

const hex = { type: 'string', minLength: 7, maxLength: 7, description: '#rrggbb' };
const thing = (what: string, name = 18, look = 200) =>
  object({ name: text(name, 'its name on screen, one to three words'), look: text(look, what) });
const face = object({
  is: text(180, 'the whole place in one phrase'),
  floor: text(220, 'what the floor is made of and its main colour; calm and even'),
  walls: text(220, 'what the walls are made of and their main colour, unlike the floor'),
  drop: text(170, 'a deep open drop: what its sides are, sinking into darkness'),
  light: text(120, 'the kind and colour of the light'),
  weather: { enum: [...WEATHER_KINDS] },
  colours: object({ floor: hex, wall: hex, drop: hex }),
});

const cast = {
  temper: { enum: [...ADVENTURE2_TEMPERS] },
  weapon: object({
    kind: { enum: [...ADVENTURE2_WEAPONS] },
    look: text(200, 'the one thing the hero swings: its shape, materials and colours'),
  }),
  hero: text(420, 'build, head as asked for above, every piece of clothing with its colour'),
  guardian: thing('what it is made of, the colour of each part, its glowing eyes', 24, 520),
  shard: thing('a small precious thing; several of them open a gate'),
};
const area = (faces: Record<string, object>) =>
  each(AREAS, () =>
    object({
      name: text(26, 'its name on screen'),
      line: text(90, 'said on arrival, about the place and what lies ahead in the story'),
      edges: { enum: ['built', 'natural'] },
      ...faces,
    }),
  );
const telling = {
  music: each(['level1', 'level2', 'level3', 'boss'] as const, () => track),
  scenes: each(['intro', 'boss', 'victory', 'defeat'] as const, () => text(520)),
};
const foe = (which: string) => text(420, `${which}, with the colour of each part`);
const POOL = text(200, 'a low round ring lying flat, with a glowing surface inside it');
const STONE = text(160, 'what a heavy square block is made of, and the sign on its top');
const SHIELD = text(160, 'the shield some foes carry: its shape, material and colours');
const POST = text(200, 'one stout upright post with something on its top that a hook can catch');
const RING = text(160, 'a large ring on a small plate, seen from the front');

const WORLDS_SCHEMA = object({
  names: each(WORLDS, () => text(14, 'one or two words')),
  glow: each(WORLDS, () => hex),
  law: { enum: [...ADVENTURE2_LAWS.worlds] },
  ...cast,
  foes: each(WORLDS, (name) =>
    foe(name === 'here' ? "this world's foes" : "the other world's foes"),
  ),
  tool: thing('a small thing held in one hand that lets the hero cross over'),
  pool: POOL,
  stone: STONE,
  shield: SHIELD,
  areas: area({ here: face, there: face }),
  ...telling,
});
/** Its own words, so that the model never reads of a second world. */
const HOOK_SCHEMA = object({
  name: text(14, 'what the whole place is called, one or two words'),
  glow: { ...hex, description: "#rrggbb, the colour of the hook's line and its light" },
  law: { enum: [...ADVENTURE2_LAWS.hook] },
  ...cast,
  brawlers: foe('the foes that come close and hit'),
  throwers: foe('the foes that stay where they are and throw'),
  hook: thing('the head of the hook alone, no line on it: its shape, material and colours'),
  hatch: text(200, 'a low round open hatch lying flat in the floor, warm light coming out of it'),
  crate: text(160, 'what a heavy square crate is made of, and what is on its top'),
  shield: SHIELD,
  post: POST,
  ring: RING,
  areas: area({ look: face }),
  ...telling,
});
export const adventure2WorldSchema = (idea: Adventure2Idea): Record<string, unknown> =>
  idea === 'hook' ? HOOK_SCHEMA : WORLDS_SCHEMA;
/** What an answer is held to once it is in the words of `Adventure2WorldLook`. */
const LOOK_SCHEMA = object({
  ...WORLDS_SCHEMA.properties,
  law: { enum: [...new Set([...ADVENTURE2_LAWS.worlds, ...ADVENTURE2_LAWS.hook])] },
  post: POST,
  ring: RING,
});

// ------------------------------------------------------------------ prompt

const FIRST = (what: string) =>
  `You are the art director of a painted top-down action adventure. The game is already designed; you decide ${what}, and write what every picture shows and how the music sounds. Painters who know nothing of the game work from each of your descriptions ALONE, so every one is concrete and complete: shapes, materials, colours. Never write "the same as above", an area's name or a plot point where a look belongs. Keep every description within its length: one that is too long is cut off at the end.`;

const TWO_WORLDS = `THE IDEA OF THE GAME: every room exists twice, in two worlds that share one place. A wall in one is open floor in the other; a drop in one has a bridge in the other. The hero crosses between them, first at standing pools, later anywhere, with a tool. "here" is the world the story starts in, "there" is the other one.

THE TWO WORLDS are the heart of it. Take them from this game's own story: the same place now and a hundred years on, in high summer and under ice, standing and drowned, awake and dreamt, full-sized and as a toy, lit and burnt out, or whatever THIS story asks for. Plain day and night is the weakest choice. Someone who sees one picture of each must know at once which is which: other main colours, other light, another season or element. Yet it is one place: each area is the same building or landscape in both, so say in "there" what became of the floor and walls of "here".

THE LAW is the one rule that holds only in "there"; choose what the place itself explains:
- breath: there is no air (under water, in smoke, in space), so the hero must cross back in time
- ice: the ground is slick
- slow: everything but the hero moves slowly (a dream, honey, stopped time)
- calm: none of these fits`;

const THE_HOOK = `THE IDEA OF THE GAME: the hero throws a hook on a long line. It pulls the hero across deep drops to posts that stand on the far side, and it pulls heavy crates, rings in the walls, the shields of foes and the foes themselves to the hero. There are deep drops everywhere, and flying across them is the joy of the game.

THE PLACE is the heart of it: somewhere that hangs, gapes and towers, where someone with a hook feels free. Take it from this game's own story: the inside of a giant clock, ships' masts and rigging above a chasm, a city on stilts, a theatre behind the scenes, a canyon of old mine works, treetops, a giant's kitchen shelves, or whatever THIS story asks for. Someone who sees one picture must know at once that it could be no other game.

THE HOOK is the hero's own and fits who they are and where they are: a small anchor, a fishing hook, a clock's hand bent to a claw, a thorn, a candy cane, a magnet. "hook" describes only its head, with its points at the top and the place where the line is tied at the bottom.

THE LAW is the one rule of the whole place; choose what the place itself explains:
- gale: a strong wind blows in gusts and pushes whoever stands in it (heights, sails, a storm)
- dark: only a small light round the hero shows the way (mines, caves, a house at night)
- ice: the ground is slick
- calm: none of these fits`;

const COLOURS = (idea: Adventure2Idea) => {
  const two = idea === 'worlds';
  return `COLOURS decide whether the game can be played. Work them out first:
- The floor is calm, even and middling in brightness, because small figures run on it. The walls are clearly darker or stronger, and of another hue than the floor (pale cream flagstones and deep rust-red brick; blue-green sand and dark violet coral). Drops are nearly black. No wall is plain blue or indigo: the painters' plan is drawn in blue, and they would leave it as it is. Also in a dark or ruined ${two ? 'world' : 'place'} the floor is light enough to see small figures on: dim the light, not the ground.
- The three areas differ from each other in main colour and in kind of place, so that each is plainly somewhere new; the last is the grandest.
- The hero owns two bright colours that no floor and no foe has.
- FOES MUST STAND OUT FROM THE FLOOR they walk on, or the player is hit by what they never saw. Name to yourself the hue of the three floors ${two ? "of a world, then give that world's foes" : ', then give both kinds of foe'} a main colour of another hue AND of another brightness than every one of them: no purple or pink foe on a pink, lilac or violet floor, no brown foe on sand or wood, no grey foe on stone. Where a floor is pale the foes are dark and strong in colour; where it is dark they are light. The same goes for the guardian and the third area${two ? ' in both worlds' : ''}.
- Pure bright green appears on nobody and on no object: it is the painters' cut-out colour. Dark or yellowish greens are fine.`;
};

const FIGURES = (
  idea: Adventure2Idea,
  /** The hero's head is painted after the player's photo. */
  photo: boolean,
) => `THE FIGURES are painted over fixed poses, so their build is given and you choose the rest:
- HERO: an adult or young person of ordinary build who runs and swings with the right hand${idea === 'hook' ? ' and throws the hook with the left' : ''}. Follow the design. Clothes that let the legs be seen: at most a knee-length coat, no long cloak, no gown, no wings, nothing on the back that is wider than the body. Never describe anything in the hands here: the weapon is described apart. ${
  photo
    ? "The head is painted after the player's photo, which you do not see: name no hair, no face and nothing worn on the head, here or in the scenes, also where the design does."
    : 'Say what the hair is like.'
}
- FOES: ${
  idea === 'hook'
    ? 'two kinds, "brawlers" that come close and hit, and "throwers" that stay on a ledge and hurl things,'
    : 'one kind for each world,'
} and both have this body: squat and hunched, two short legs, two long heavy arms with big fists, a round head without a neck. Say what they are made of, their colours, their eyes, and one piece of clothing or growth. End with the parts and their colours, left and right alike: head, trunk, arms, fists, legs, feet ("both arms and fists are rust-red clay, both legs and feet dark brown root"). Nothing in their hands, no wings, no tails, no more limbs. The two kinds ${
  idea === 'hook'
    ? 'are told apart at once, also by colour'
    : 'belong to their own worlds and look nothing alike'
}.
- GUARDIAN: a towering figure as broad as a door with huge arms and fists, a small head and two short thick legs${idea === 'hook' ? '; it charges like a bull' : ''}. Follow the design's boss, turned into this body. Say what it is made of and its glowing eyes, what its chest and its broad back show, and end with the parts and their colours, left and right alike: head, chest, back, arms, fists, legs, feet.`;

const WEAPON =
  'The weapon follows the design\'s own primary weapon: "kind" says how it is swung (sword: quick and long; axe: wide; hammer: heavy; staff: longest), "look" what it looks like: one plain thing with a handle for one fist and one working end, about as long as an arm, in colours that stand out from the hero\'s clothes. If the design\'s hero fights bare-handed, give them something that suits them.';
const OBJECTS: Readonly<Record<Adventure2Idea, string>> = {
  worlds: `THE OBJECTS: the tool is a small thing held upright in one hand. The shard is a small precious thing. The pool is a low round ring lying flat on the ground around a glowing surface. The stone is a heavy square block. ${WEAPON}`,
  hook: `THE OBJECTS: the shard is a small precious thing. The crate is a heavy square box that fills a hole when it falls into one. The post stands alone, stout and upright, about as high as a person's chest, with a knob, a cleat or a ring on its top, in one bright colour that is seen from afar on every floor. The ring hangs on a small plate in a wall and is of that same bright colour, because both are what the hook takes hold of. The hatch lies flat in the floor and leads back. ${WEAPON}`,
};

const REST = (
  idea: Adventure2Idea,
) => `TEMPER is what the guardian brings to the later parts of the fight: embers rain down, orbs circle and chase, or guards are called up${idea === 'worlds' ? ' from both worlds' : ''}.

AREAS: "edges" is built for masonry, metal, wood and anything cut, natural for earth, roots, rock, ice and coral. "line" is one short sentence the hero might hear on arrival. weather: what falls or drifts there, or none.

MUSIC: one instrumental track each. The mood in a dozen words, for a composer: the three areas each with a character of its own (about 100, 112 and 124 beats a minute), the guardian urgent (about 150).

SCENES: four story pictures, each one moment with its light and place, showing the hero as described. Write {hero} where the hero appears (all four). intro: at the edge of the first area${
  idea === 'hook'
    ? ', looking out over the first great drop, the hook ready'
    : ', with a sign of the other world showing through'
}. boss: the guardian looms at the right, the hero small at the lower left. victory: warm and joyful. defeat: sad but hopeful, nobody is hurt.

Names on screen are short: ${idea === 'hook' ? 'the place' : 'a world'} one or two words, an area up to four. Every string is plain ASCII. No brand names, no real people, no living artists.`;

const systemFor = (idea: Adventure2Idea, photo: boolean) =>
  [
    FIRST(
      idea === 'hook'
        ? 'what place it is played in and what hook its hero has'
        : 'which two worlds it is played in',
    ),
    idea === 'hook' ? THE_HOOK : TWO_WORLDS,
    COLOURS(idea),
    FIGURES(idea, photo),
    OBJECTS[idea],
    REST(idea),
  ].join('\n\n');

export function adventure2WorldPrompt(
  design: DesignDoc,
  idea: Adventure2Idea,
  photo = false,
): { system: string; user: string } {
  const brief = {
    title: design.title,
    tagline: design.tagline,
    hero: design.heroConcept,
    weapon: design.combatKit?.primary,
    story: design.story,
    places: design.levelPlan,
    cast: design.cast,
    music: design.musicBrief,
    difficulty: design.difficulty,
  };
  return {
    system: systemFor(idea, photo),
    user: `THE GAME'S DESIGN:\n${JSON.stringify(brief, null, 1)}\n\nWrite ${idea === 'hook' ? 'its place' : 'its two worlds'}. Reply with only the JSON.`,
  };
}

// ---------------------------------------------------------- filling the gaps

const PLAIN: Readonly<Record<Adventure2AreaKey, Record<Adventure2SideName, Adventure2Face>>> = {
  area1: {
    here: {
      is: 'a walled courtyard on a bright summer afternoon',
      floor: 'large worn flagstones of pale cream-grey limestone, calm and even',
      walls: 'thick old walls of deep rust-red brick, much darker than the floor',
      drop: 'a deep dry shaft whose stone sides sink into darkness',
      light: 'warm late-afternoon sunlight',
      weather: 'none',
      colours: { floor: '#c4b9a2', wall: '#8f4a36', drop: '#2a2119' },
    },
    there: {
      is: 'the very same courtyard deep in a frozen night, long after everyone has left',
      floor: 'the same flagstones under smooth blue-grey frost',
      walls: 'the same walls, now of dark blue ice with a few pale icicles along their tops',
      drop: 'a black chasm whose ice sides sink out of sight',
      light: 'cold blue moonlight',
      weather: 'snow',
      colours: { floor: '#7f93ab', wall: '#33456e', drop: '#10182c' },
    },
  },
  area2: {
    here: {
      is: 'old halls half taken back by a garden, on a misty morning',
      floor: 'packed sand and short dry grass in quiet yellow-browns',
      walls: 'thick tangles of dark roots and rounded boulders grown together',
      drop: 'a deep ravine whose earth sides, full of hanging roots, sink into darkness',
      light: 'soft golden morning light',
      weather: 'leaves',
      colours: { floor: '#b3a071', wall: '#4d4a34', drop: '#1f1a12' },
    },
    there: {
      is: 'the very same halls turned to crystal in a violet night',
      floor: 'the same ground under smooth pale lilac frost',
      walls: 'the same roots and boulders, now of deep violet crystal with sharp clean facets',
      drop: 'a bottomless chasm of deep indigo',
      light: 'cold violet starlight',
      weather: 'fireflies',
      colours: { floor: '#a59cc0', wall: '#53357c', drop: '#150f2b' },
    },
  },
  area3: {
    here: {
      is: 'the high halls of a great tower at sunset',
      floor: 'broad smooth slabs of rose-grey stone',
      walls: 'massive walls of dark slate with narrow bands of old bronze',
      drop: 'an open shaft that falls the whole height of the tower into darkness',
      light: 'deep orange evening light',
      weather: 'none',
      colours: { floor: '#b99d97', wall: '#3e4654', drop: '#1a1517' },
    },
    there: {
      is: 'the very same halls of the tower, burnt out, with embers still alive in the stone',
      floor: 'the same slabs, now ash-grey and smooth with soot',
      walls: 'the same walls, now black cracked rock with thin lines of glowing orange',
      drop: 'a pit of smoke with a faint red glow far below',
      light: 'dim red ember light',
      weather: 'embers',
      colours: { floor: '#7d7a79', wall: '#2f2023', drop: '#150a0a' },
    },
  },
};

const clipped = (value: unknown, most: number, or: string) => plain(value, 3, most) ?? or;

/** What a game of the hook has in place of two worlds. */
const PLAIN_HOOK = {
  names: { here: 'The Heights', there: 'The Heights' },
  glow: { here: '#ffd27a', there: '#ffd27a' },
  tool: {
    name: 'Grapnel',
    look: 'a small steel grapnel: a short shaft with three curved claws at its top and a round eye at its bottom end',
  },
  pool: 'a low round open hatch with a riveted bronze rim, warm yellow light coming out of it',
  stone: 'dark oak planks with bronze corners and a simple hook carved into the top',
} as const;
const HOOK_LINES = [
  'It is a long way down.',
  'The gaps are wider here.',
  'Something heavy walks at the top.',
] as const;

/** A world put together from the design alone. */
export function worldFromDesign(design: DesignDoc, idea: Adventure2Idea): Adventure2WorldLook {
  const hook = idea === 'hook';
  const { bpm, key, themeMood, bossMood } = design.musicBrief;
  const paced = (by: number) => Math.max(90, Math.min(180, Math.round(bpm * 0.85) + by));
  const boss = design.cast.find(({ role }) => /boss|guardian/i.test(role))?.concept;
  const names = ['The First Halls', 'The Deep Halls', 'The High Halls'];
  const area = (key: Adventure2AreaKey, n: number): Adventure2AreaLook => ({
    name: clipped(design.levelPlan[n]?.name, 26, names[n]!),
    line: (hook
      ? HOOK_LINES
      : [
          'Something here is not as it seems.',
          'Both worlds run deeper here.',
          'It waits at the top, in both worlds at once.',
        ])[n]!,
    edges: n === 1 ? 'natural' : 'built',
    here: PLAIN[key].here,
    there: PLAIN[key][hook ? 'here' : 'there'],
  });
  const kit = design.combatKit?.primary;
  return {
    idea,
    seed: parseInt(sha256(JSON.stringify([design.title, design.tagline])).slice(0, 7), 16),
    names: { here: 'The Day', there: 'The Night' },
    glow: { here: '#ffd27a', there: '#8fc4ff' },
    law: 'calm',
    temper: 'embers',
    weapon: {
      kind: 'sword',
      look: clipped(
        kit && !kit.unarmed ? kit.visualConcept : '',
        200,
        'a plain short sword with a leather grip',
      ),
    },
    hero: clipped(
      design.heroConcept,
      420,
      'a young traveller in a teal knee-length coat with a yellow sash, dark trousers and tan boots',
    ),
    foes: {
      here: 'a squat clay guard come to life: cracked terracotta body, a round clay-pot head with two glowing amber eyes and no other face, and a ragged dark red cloth round its waist',
      there:
        'a squat brute of rough grey-white ice: a rounded ice-boulder head with two glowing violet eyes and no other face, and a ragged black pelt over its shoulders',
    },
    guardian: {
      name: clipped(design.levelPlan[3]?.name, 24, 'The Guardian'),
      look: `a towering living statue of cracked dark violet stone, broad as a door, with huge arms and fists, bands of old bronze round its wrists and chest, and a small hooded stone head with two glowing yellow eyes${boss ? `; it is ${clipped(boss, 180, 'the guardian')}` : ''}`,
    },
    tool: {
      name: 'Moon Glass',
      look: 'a small ornate hand mirror with a gold frame and sky-blue glass',
    },
    shard: {
      name: 'Sun Shard',
      look: 'a palm-sized shard of glowing golden crystal in a thin bronze ring',
    },
    pool: 'a low ring of pale carved stone round a disc of glowing sky-blue glass',
    stone: 'pale carved stone with a simple ring carved into the top',
    shield: 'a tall shield of dull grey iron with a wide bronze rim and a round bronze boss',
    post: 'a stout round post of dark oak with a bright brass knob on its top and a brass band round its foot',
    ring: 'a large bright brass ring hanging from a square brass plate',
    ...(hook ? PLAIN_HOOK : {}),
    areas: { area1: area('area1', 0), area2: area('area2', 1), area3: area('area3', 2) },
    music: {
      level1: { mood: themeMood, bpm: paced(0), key },
      level2: { mood: `${themeMood}, deeper and more mysterious`, bpm: paced(8), key },
      level3: { mood: `${themeMood}, darker and driven`, bpm: paced(18), key },
      boss: { mood: bossMood, bpm: Math.max(140, Math.min(180, bpm + 10)), key },
    },
    scenes: {
      intro: hook
        ? 'late afternoon. {hero} stands at the lower right on the edge of a deep chasm, a hook on a line swinging from the left hand, looking across at old towers far away.'
        : 'late afternoon. {hero} stands at the lower right before a tall open gate, seen from behind and turned a little to us. Through the gate the same courtyard shows in another light, frozen and blue.',
      boss: 'a high hall torn between warm and cold light. The guardian fills the right half, both fists raised. {hero} stands small at the lower left, weapon ready, looking up at it.',
      victory:
        'sunrise over the walls. {hero} stands on the highest step at the right, laughing, the last cold shadows melting off the stones all around.',
      defeat:
        'blue dusk. {hero} sits resting against a wall at the right beside one small lantern, tired, looking up at the first stars: sad but hopeful, nobody is hurt.',
    },
  };
}

/** The rooms of its three areas, always the same ones for the same world. They
 * take a second or more to make, and a job wants them twice: for its painter,
 * and for its spec. */
export function adventure2Rooms({
  seed,
  law,
  idea,
}: Pick<Adventure2WorldLook, 'seed' | 'law' | 'idea'>): ReturnType<typeof makeDungeon> {
  const key = [seed, law, idea].join(':');
  const rooms = lately.get(key) ?? makeDungeon(seed, law, idea);
  lately.delete(key);
  lately.set(key, rooms);
  if (lately.size > 4) lately.delete(lately.keys().next().value!);
  return structuredClone(rooms);
}
const lately = new Map<string, ReturnType<typeof makeDungeon>>();
/** An area's colours when nobody chose any. */
export const plainColours = (area: number, side: Adventure2SideName): GroundColours =>
  PLAIN[AREAS[area]!][side].colours;

const COLOUR = /^#[0-9a-f]{6}$/i;

type Said = Record<string, unknown>;
const said = (value: unknown): Said =>
  typeof value === 'object' && value !== null ? (value as Said) : {};
/** An answer about the hook in the words of `Adventure2WorldLook`. */
function inWorldWords(answer: unknown): Said {
  const { name, glow, brawlers, throwers, hook, hatch, crate, areas, ...rest } = said(answer);
  const places = Object.entries(said(areas)).map(([key, about]) => {
    const { look, ...area } = said(about);
    return [key, { ...area, here: look, there: look }];
  });
  return {
    ...rest,
    names: { here: name, there: name },
    glow: { here: glow, there: glow },
    foes: { here: brawlers, there: throwers },
    tool: hook,
    pool: hatch,
    stone: crate,
    areas: Object.fromEntries(places),
  };
}

/** The model's answer as a world every later step can rely on. */
export function settledWorld(
  reply: unknown,
  design: DesignDoc,
  idea: Adventure2Idea,
): Adventure2WorldLook {
  const base = worldFromDesign(design, idea);
  const { seed, idea: _, ...looks } = base;
  const answer = idea === 'hook' ? inWorldWords(reply) : reply;
  const world: Adventure2WorldLook = {
    idea,
    seed,
    ...overlay(looks, answer, LOOK_SCHEMA),
  };
  // Laws of the other idea are none of this one's.
  if (!(ADVENTURE2_LAWS[idea] as readonly string[]).includes(world.law)) world.law = base.law;
  // Names are often shorter than what counts as a description.
  const given = (answer ?? {}) as {
    names?: Partial<Record<Adventure2SideName, unknown>>;
    areas?: Partial<Record<Adventure2AreaKey, { name?: unknown }>>;
  } & Partial<Record<'guardian' | 'tool' | 'shard', { name?: unknown }>>;
  for (const side of WORLDS)
    world.names[side] = plain(given.names?.[side], 2, 14) ?? world.names[side];
  for (const area of AREAS)
    world.areas[area].name = plain(given.areas?.[area]?.name, 2, 26) ?? world.areas[area].name;
  for (const [what, most] of [
    ['guardian', 24],
    ['tool', 18],
    ['shard', 18],
  ] as const)
    world[what].name = plain(given[what]?.name, 2, most) ?? world[what].name;
  const colour = (given: string, or: string) => (COLOUR.test(given) ? given.toLowerCase() : or);
  for (const side of WORLDS) world.glow[side] = colour(world.glow[side], base.glow[side]);
  for (const area of AREAS)
    for (const side of WORLDS) {
      const { colours } = world.areas[area][side];
      const plainly = PLAIN[area][side].colours;
      world.areas[area][side] = {
        ...world.areas[area][side],
        colours: {
          floor: colour(colours.floor, plainly.floor),
          wall: colour(colours.wall, plainly.wall),
          drop: colour(colours.drop, plainly.drop),
        },
      };
    }
  // One world cannot be called what the other is.
  if (idea === 'worlds' && world.names.here.toLowerCase() === world.names.there.toLowerCase())
    world.names = base.names;
  for (const name of ['intro', 'boss', 'victory', 'defeat'] as const)
    if (!world.scenes[name].includes('{hero}')) world.scenes[name] += ' {hero} is there.';
  return world;
}
