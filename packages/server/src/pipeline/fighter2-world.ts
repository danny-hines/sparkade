// What a V2 fighter looks and sounds like, written by a text model right after
// the design and before anything is painted: who fights and what they wear, how
// each carries themselves, the arenas, the music and the story scenes, each in
// words a painter can work from (fighter2-prompts.ts).
//
// The rest of the game is written at the same time by the usual passes, which
// know nothing of this one. What both decide, the opponents' names and builds,
// is taken from here when the game is stored (`castInto`), because these are
// the people who were painted.
//
// Whatever the answer lacks is filled from the design itself, so this step can
// make a game plainer but never stop one.
import {
  FIGHTER_VOICES,
  FIGHTER2_PLACES,
  FIGHTER2_SLOTS,
  type DesignDoc,
  type Fighter2Place,
  type Fighter2Slot,
  type FighterVoice,
  type FighterCharacter,
  type FighterSpec,
  type Shooter2MusicTrack,
} from '@sparkade/shared';
import { castMoves, type FighterTemper, type MoveMix } from '@sparkade/archetypes';
import type { StoryArtRole } from '../assets/game-art';
import { FIGHTER2_LOOKS, FIGHTER2_LOOK_NAMES, looksFor, type Fighter2Look } from './fighter2-looks';
import { sha256 } from './painting';
import { each, object, overlay, plain, text, track } from './shooter2-world';

export const FIGHTER2_WORLD_VERSION = 'fighter2-world-v4';

export const RIVALS = FIGHTER2_SLOTS.filter((slot) => slot !== 'player') as Exclude<
  Fighter2Slot,
  'player'
>[];
export type Fighter2Rival = (typeof RIVALS)[number];

export interface Fighter2Person {
  /** Age, skin, hair, face and bearing: everything but the clothes. */
  who: string;
  /** Every piece of clothing, with its colour. */
  outfit: string;
  temper: FighterTemper;
  /** Whose grunts and shouts they have. */
  voice: FighterVoice;
}
export interface Fighter2Arena {
  /** What stands behind the floor, from left to right, and far behind that. */
  scene: string;
  floor: string;
  light: string;
}

export interface Fighter2World {
  /** The one look everything in the game is painted in. */
  look: Fighter2Look;
  place: string;
  /** Who the player is; `body` is not asked for: it is never the heavy one. */
  player: Fighter2Person;
  rivals: Record<Fighter2Rival, Fighter2Person & { name: string; body: 'lean' | 'heavy' }>;
  arenas: Record<Fighter2Place, Fighter2Arena>;
  music: Record<Shooter2MusicTrack, { mood: string; bpm: number; key: string }>;
  scenes: Record<StoryArtRole, string>;
}

// ------------------------------------------------------------------ schema

const TEMPERS = ['quick', 'calm', 'showy', 'rough'] as const satisfies readonly FighterTemper[];
const person = {
  who: text(420, 'adult age, skin, hair, face, bearing; no clothes'),
  outfit: text(480, 'every piece of clothing with its colour, top to bottom, ending at the shoes'),
  temper: { enum: [...TEMPERS] },
  voice: { enum: [...FIGHTER_VOICES] },
};

const NAME = { type: 'string', minLength: 2, maxLength: 16 };

export const FIGHTER2_WORLD_SCHEMA: Record<string, unknown> = object({
  look: { enum: FIGHTER2_LOOK_NAMES },
  place: text(220),
  player: object(person),
  rivals: each(RIVALS, () => object({ name: NAME, ...person, body: { enum: ['lean', 'heavy'] } })),
  arenas: each(FIGHTER2_PLACES, () =>
    object({
      scene: text(620, 'what stands behind the floor from left to right, then what is far behind'),
      floor: text(160, 'what the floor is made of'),
      light: text(140, 'time of day, light and sky'),
    }),
  ),
  music: each(FIGHTER2_PLACES, () => track),
  scenes: each(['intro', 'boss', 'victory', 'defeat'] as const, () => text(520)),
});

// ------------------------------------------------------------------ prompt

const SYSTEM = `You are the art director of a painted one-on-one fighting game seen from the side. The game is already designed; you write what every picture shows and how the music sounds. Painters who know nothing of the game work from each of your descriptions ALONE, so every one is concrete and complete: shapes, materials, colours. Never write "the same as", "see above", a level's name or a plot point where a look belongs.

There are five fighters: the player, three rivals met in the order of the levels (opponent1, opponent2, opponent3) and the boss. Keep every name the design or its story gives a rival; otherwise invent one. A name is one or two words, 16 letters at most.

LOOK: choose the one look, among those offered, that this game's premise and mood call for. If the design itself names an art style, take the offered look closest to it. Describe people, clothes and places the same way whatever the look: never write about brushwork, outlines or rendering.

PAINTABLE FIGHTERS. Each fighter is drawn about fifty times in different poses by a painter who must get every detail the same each time, over a jointed dummy with one round head, two arms and two legs. So:
- Everyone is an adult of ordinary proportions, fully and practically dressed. Robots, golems, ghosts, animal people and masked champions are welcome, but they too have one head no larger than a person's, two arms with hands and two legs with feet.
- Hands are EMPTY: no weapon, tool, shield, staff, lantern or instrument. Turn a weapon the design mentions into clothing, a colour or a badge.
- Nothing long hangs loose or floats: no cape, cloak, long scarf, wings, tail, chains or stilts. A short collar, a sash tied tight, a waistcoat are fine. Long hair is tied back or cut short.
- Nothing sits high on the head: no hat, tall crown, plume or big horns. A close-fitting mask or helmet, a headband or short stubby horns are fine for a rival. The player's head is painted after a photo you do not see: their "outfit" names nothing worn on it.
- The outfit has few, large, plain pieces: name each with its colour. No lettering, no tiny ornaments. Say what the arms wear ("bare arms with a red band on each wrist"): both arms are dressed alike, and both legs.
- The player's outfit follows the design's hero concept as closely as these rules allow.

COLOURS decide whether the game can be read. Every fighter owns two main colours, and no two fighters share either; the player's stand out most from every arena. Pure bright green and pure magenta or hot pink appear on nothing: they are the painters' cut-out colours.

"body": "heavy" is a big, broad, round-bellied fighter about a head taller; at most two of the four rivals are heavy, only those it suits. "temper" is how a fighter moves: quick (light on the feet), calm (a patient old school), showy (dances, spins, plays to the crowd) or rough (a street brawler). Use at least three different ones among the four rivals.

"who" never mentions clothes; "outfit" never mentions face or hair. The four rivals differ plainly from one another and from the player in age, face, hair and outline, and women and men are mixed.

"voice" is whose grunts and shouts a fighter has, and it fits who they are: woman (a young or bright woman's), womanLow (an older or huskier woman's), man (a young or light man's), manRough (an older or gruff man's), giant (a very deep man's, for a huge one) or robot (a machine's, only for one made of metal). The four rivals have at least three different voices.

ARENAS: four different places, one a level and one for the boss, each following its level in the design, each with other main colours and another light. Every one has a sky or far wall of strong colour, also by day: never a white, pale grey or empty one. An arena is one long level floor with open space on it, and scenery behind the floor. "scene" goes from left to right in four or five concrete things, with the most open and calm part in the middle, then says what is hazy and far behind. Nobody is in it. "floor" is flat and plain and carries nothing. The boss's arena is the grandest.

MUSIC: one instrumental track each, and every one is music to fight to, the first level's too, however warm or funny the story is: a minor key, hard driving drums, a heavy bass line, tension and danger. The mood in a dozen words, for a composer: how hard it hits first, then the one or two instruments that carry it. The place only decides those instruments (war drums and low strings, distorted guitar, congas and brass stabs, a growling bass synth): never whether it is a fight. Each is more dangerous than the last (about 125, 135, 145, boss 155 beats a minute), and the four differ plainly in their instruments. No light, playful, festive, cheerful, sweet or heroic melody, and no flute, whistle or bells in the lead. Each is one steady groove on a firm drum beat that stays the same from the first second to the last, so that it can loop: never one that builds, swells, slows or ends.

SCENES: four story pictures, each one moment with its light and place. Write {hero} where the player appears (in all four) and {boss} where the boss appears (in boss; not in intro). boss: the two face each other. victory: warm and joyful. defeat: sad but hopeful, nobody is hurt. Never mention the player's hair, or anything on their head. No blood, wounds or weapons anywhere.

Every string is plain ASCII. No brand names, no real people, no living artists, no fighter of an existing game.`;

/** Which looks this design may have. */
const offered = (design: DesignDoc): Fighter2Look[] =>
  looksFor(parseInt(sha256(design.title).slice(0, 7), 16));

export function fighter2WorldPrompt(design: DesignDoc): { system: string; user: string } {
  const [first, second, third, boss] = design.levelPlan;
  const brief = {
    title: design.title,
    tagline: design.tagline,
    hero: design.heroConcept,
    heroFightsLike: design.fighterStyle,
    artDirection: design.fighterArtDirection,
    story: design.story,
    levels: [first, second, third],
    boss,
    cast: design.cast,
    music: design.musicBrief,
    difficulty: design.difficulty,
  };
  const looks = offered(design).map((look) => `${look}: ${FIGHTER2_LOOKS[look].suits}`);
  return {
    system: SYSTEM,
    user: `THE GAME'S DESIGN:\n${JSON.stringify(brief, null, 1)}\n\nTHE LOOKS OFFERED:\n${looks.join('\n')}\n\nWrite its world. Reply with only the JSON.`,
  };
}

// ---------------------------------------------------------- filling the gaps

const STOCK: Record<Fighter2Rival, Fighter2World['rivals'][Fighter2Rival]> = {
  opponent1: {
    name: 'ROOK',
    who: 'a lean, quick man of about twenty-five with brown skin, short black curls, sharp cheekbones and a cocky half smile',
    outfit:
      'an orange zipped training jacket with the sleeves pushed up to the elbow, a plain white collar, black loose trousers gathered at the ankle, white wraps on both forearms, and orange canvas shoes',
    temper: 'quick',
    voice: 'man',
    body: 'lean',
  },
  opponent2: {
    name: 'GRANITE',
    who: 'a huge, broad man of about forty with light skin, a shaved head, a thick short brown beard and a heavy brow',
    outfit:
      'a dark brown leather waistcoat over a bare chest, a wide black belt, heavy grey work trousers, thick bands of white cloth around both wrists, and black boots',
    temper: 'rough',
    voice: 'giant',
    body: 'heavy',
  },
  opponent3: {
    name: 'KEI',
    who: 'a dignified, wiry woman of about sixty with light skin, fine lines around calm eyes and silver-grey hair in a small tight bun',
    outfit:
      'a deep crimson long-sleeved jacket that reaches the hips, with a high collar and black trim, a wide black sash tied tight at the waist, long loose slate-grey trousers gathered at the ankle, and flat black shoes',
    temper: 'calm',
    voice: 'womanLow',
    body: 'lean',
  },
  boss: {
    name: 'THE CHAMPION',
    who: 'a tall, proud man of about fifty with dark skin, close-cropped white hair, a short white beard and a hard stare',
    outfit:
      'a royal purple sleeveless coat that ends at the hips with a broad gold border, a gold belt with a round plate, black trousers with a gold stripe down each side, gold bands on both forearms, and black boots with gold tips',
    temper: 'showy',
    voice: 'manRough',
    body: 'lean',
  },
};

/** The keys of fights. */
const minor = (key: string): string => {
  const note = /^\s*([A-Ga-g])\s*(#|b|sharp\b|flat\b)?/.exec(key);
  if (!note) return 'D minor';
  const sign = { sharp: '#', flat: 'b' }[note[2] ?? ''] ?? note[2] ?? '';
  return `${note[1]!.toUpperCase()}${sign} minor`;
};
/** What makes a fight sound like a fair, in the words a composer is given. */
const JOLLY =
  /\b(light(-?hearted)?|bright|cheer(ful|y)|play(ful|fully)|festive|fun(ny)?|happy|happily|jolly|merry|bouncy|bounce|sweet|cute|whimsical|quirky|sunny|joyful|joyous|carefree|breezy|uplifting|triumphant|heroic|relax(ed|ing)|gentle|soft|warm|silly|goofy|celebrat\w+|carnival|flutes?|whistl\w+|ukuleles?|glockenspiels?|xylophones?|accordions?)\b[\s,]*/gi;
type Track = Fighter2World['music']['boss'];
const fierce = ({ mood, bpm, key }: Track): Track => {
  const left = mood
    .replace(JOLLY, '')
    .replace(/\s+([,.;])/g, '$1')
    .replace(/^[\s,.;]+|[\s,;]+$/g, '');
  return {
    mood: left || 'war drums and a low growling bass',
    bpm: Math.max(120, bpm),
    key: minor(key),
  };
};

/** A voice for someone the answer gave none that is known. */
export function voiceFor(who: string, heavy = false): FighterVoice {
  if (/\b(robots?|androids?|machine|automaton|cyborg|golem)\b/i.test(who)) return 'robot';
  const older =
    /\b(forty|fifty|sixty|seventy|forties|fifties|sixties|seventies|old|older|elderly|aged|gr[ea]y|silver)\b/i;
  if (/\b(woman|lady|girl|she|her)\b/i.test(who)) return older.test(who) ? 'womanLow' : 'woman';
  return heavy ? 'giant' : older.test(who) ? 'manRough' : 'man';
}

/** A world put together from the design alone. */
export function worldFromDesign(design: DesignDoc): Fighter2World {
  const levels = design.levelPlan;
  const arena = (ix: number): Fighter2Arena => ({
    scene:
      plain(levels[ix]?.look ?? levels[ix]?.summary, 3, 620) ??
      'old brick buildings with lit windows on both sides, an open middle, and hills far behind',
    floor: 'worn flat stone paving',
    light: ['warm late afternoon', 'blue dusk', 'grey morning mist', 'a red sunset'][ix]!,
  });
  const { bpm, key, themeMood, bossMood } = design.musicBrief;
  const fast = (by: number) => Math.max(90, Math.min(180, bpm + by));
  return {
    look: offered(design)[0]!,
    place: plain(design.tagline, 3, 220) ?? 'a city of fighters',
    player: {
      who: 'a cheerful, athletic adult of about thirty with an open, friendly face',
      outfit:
        plain(design.heroConcept, 3, 480) ??
        'a teal sleeveless jacket with a gold trim, loose navy trousers, white wraps on both forearms, and white shoes',
      temper: 'quick',
      voice: 'man',
    },
    rivals: STOCK,
    arenas: { level1: arena(0), level2: arena(1), level3: arena(2), boss: arena(3) },
    music: {
      level1: fierce({ mood: `hard and driving, ${themeMood}`, bpm: fast(0), key }),
      level2: fierce({ mood: `tougher and quicker, ${themeMood}`, bpm: fast(8), key }),
      level3: fierce({ mood: `tense and relentless, ${themeMood}`, bpm: fast(16), key }),
      boss: fierce({ mood: `brutal and desperate, ${bossMood}`, bpm: fast(24), key }),
    },
    scenes: {
      intro:
        'early morning light over the place where it all begins. {hero} stands at the start of the way, tightening the wraps on one wrist and looking ahead with a determined smile.',
      boss: 'a tense moment under a dark red sky. {hero} on the left and {boss} on the right face each other across an open floor, both in a ready stance, a few steps apart.',
      victory:
        'golden evening light and falling paper streamers. {hero} raises one fist and laughs, while a happy crowd cheers behind.',
      defeat:
        'quiet blue evening. {hero} sits on a low step, tired, elbows on the knees, looking up at a thin line of warm light in the sky: sad but hopeful, nobody is hurt.',
    },
  };
}

/** The most rivals with the heavy body. */
const HEAVY = 2;

/** The model's answer as a world every later step can rely on. */
export function settledWorld(answer: unknown, design: DesignDoc): Fighter2World {
  const world = overlay(worldFromDesign(design), answer, FIGHTER2_WORLD_SCHEMA);
  if (!offered(design).includes(world.look)) world.look = offered(design)[0]!;
  for (const place of FIGHTER2_PLACES) world.music[place] = fierce(world.music[place]);
  const told = answer as {
    player?: { voice?: unknown };
    rivals?: Partial<Record<string, { name?: unknown; voice?: unknown }>>;
  } | null;
  const spoken = (voice: unknown) => (FIGHTER_VOICES as readonly unknown[]).includes(voice);
  if (!spoken(told?.player?.voice)) world.player.voice = voiceFor(world.player.who);
  // A name may be shorter than any other text `overlay` takes for an answer.
  const named = told?.rivals;
  const heard = new Set<string>();
  let heavy = 0;
  // The boss first: if anyone is to be big, it is the boss.
  for (const slot of [...RIVALS].reverse()) {
    const rival = { ...world.rivals[slot] };
    rival.name = (plain(named?.[slot]?.name, 2, NAME.maxLength) ?? rival.name).toUpperCase();
    if (heard.has(rival.name))
      rival.name = [slot, ...RIVALS]
        .map((who) => STOCK[who].name)
        .find((name) => !heard.has(name))!;
    heard.add(rival.name);
    if (rival.body === 'heavy' && ++heavy > HEAVY) rival.body = 'lean';
    if (!spoken(named?.[slot]?.voice)) rival.voice = voiceFor(rival.who, rival.body === 'heavy');
    world.rivals[slot] = rival;
  }
  for (const [scene, who] of [
    ['intro', '{hero}'],
    ['boss', '{hero}'],
    ['boss', '{boss}'],
    ['victory', '{hero}'],
    ['defeat', '{hero}'],
  ] as const)
    if (!world.scenes[scene].includes(who)) world.scenes[scene] += ` ${who} is there.`;
  return world;
}

// ------------------------------------------------------------ who moves how

/** The version of every move each fighter is dealt, before anyone is painted. */
export function mixesOf(
  world: Pick<Fighter2World, 'player' | 'rivals'>,
): Record<Fighter2Slot, MoveMix> {
  const seed = parseInt(
    sha256(
      RIVALS.map((slot) => `${world.rivals[slot].name}|${world.rivals[slot].who}`).join(),
    ).slice(0, 7),
    16,
  );
  const dealt = castMoves(
    seed,
    { temper: world.player.temper },
    RIVALS.map((slot) => ({
      temper: world.rivals[slot].temper,
      heavy: world.rivals[slot].body === 'heavy',
    })),
  );
  return Object.fromEntries(FIGHTER2_SLOTS.map((slot, n) => [slot, dealt[n]!])) as Record<
    Fighter2Slot,
    MoveMix
  >;
}

/** The fighter's spec with the people who were painted in it: their names,
 * looks and builds. Everything a bout is played by stays as it was written. */
export function castInto(spec: FighterSpec, world: Fighter2World): FighterSpec {
  const cast = <T extends Pick<FighterCharacter, 'name' | 'visualConcept' | 'build'>>(
    character: T,
    slot: Fighter2Rival,
  ): T => {
    const { name, who, outfit, body } = world.rivals[slot];
    return {
      ...character,
      name,
      visualConcept: `${who}; ${outfit}`.slice(0, 220),
      build:
        body === 'heavy' ? 'heavy' : character.build === 'heavy' ? 'balanced' : character.build,
    };
  };
  return {
    ...spec,
    player: {
      ...spec.player,
      build: spec.player.build === 'heavy' ? 'balanced' : spec.player.build,
    },
    levels: spec.levels.map((level, n) => ({
      ...level,
      opponent: cast(level.opponent, `opponent${n + 1}` as Fighter2Rival),
    })),
    boss: cast(spec.boss, 'boss'),
  };
}
