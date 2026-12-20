// The player body library, as the server sees it: which bodies a game may use
// and which one best fits a game's hero. The on-disk format is documented in
// docs/library/player-bodies.md; a chosen body becomes the platformer2 hero
// through `heroManifestFromBody` in packages/archetypes/src/platformer2/manifest.ts.
//
// Choosing is deterministic by default: a word scorer over each body's name,
// keywords, style and outfit picks a body the brief names; when none is named,
// the nearest look (outfit silhouette, era, implied way of fighting) wins; ties
// follow `bodyTieRule`, never the seed. A caller may inject one cheap text-model
// call; its answer is accepted only among the scorer's shortlist, and the
// scorer's choice is used on any failure.

import { readdir, readFile, stat } from 'node:fs/promises';
import path from 'node:path';

/** The seven hero animations (mirrors HERO_ANIMATIONS in the platformer2 manifest). */
export const BODY_ANIMATIONS = [
  'idle',
  'run',
  'jump',
  'attack',
  'shoot',
  'run-shoot',
  'jump-shoot',
] as const;
export type BodyAnimation = (typeof BODY_ANIMATIONS)[number];

/** Every usable body has these (mirrors REQUIRED in the platformer2 manifest). */
export const REQUIRED_BODY_ANIMATIONS: readonly BodyAnimation[] = ['idle', 'run', 'jump'];

/** Bodies whose id names them as test material; never offered to a game. */
const TEST_BODY_SLUGS = new Set(['synthetic', 'test', 'fixture', 'sample']);
/** Id words that mark a body without an outfit as a plain mannequin. */
const MANNEQUIN_WORDS = new Set(['mannequin', 'dummy', 'blank', 'template']);

export interface BodySheet {
  scale: number;
  /** Absolute path of the sheet file. */
  path: string;
}

export interface BodyEntry {
  id: string;
  /** Display name: `meta.name`, or the id's theme word for an undescribed body. */
  name: string;
  /** `meta.keywords`, or the id's theme words for an undescribed body. */
  keywords: string[];
  /** `meta.outfit.description`, or null when the body has none. */
  outfit: string | null;
  build: string | null;
  style: string[];
  /** Template body the outfit was drawn over, when recorded. */
  template: string | null;
  /** Which of the seven hero animations the body has, in manifest order. */
  animations: BodyAnimation[];
  /** No outfit and named as a mannequin/dummy: a plain grey figure. */
  mannequin: boolean;
  /** Has a `meta` block (name, keywords, outfit) rather than only an id. */
  described: boolean;
  /** Absolute paths. `sheets` is sheet.png and its @2x, `front` the near-arm layer. */
  bodyJson: string;
  sheets: BodySheet[];
  front: BodySheet[];
  /** The body's `frames/` folder when it has one: the source frames its
   * sheet was cut from (`<animation>-<sourceFrame>.png`, magenta head ball
   * included), which make sharper boards than the sheet does. */
  frames?: string | null;
}

export interface SkippedBody {
  id: string;
  reason: string;
}

export interface BodyCatalogue {
  dir: string;
  /** Usable bodies, sorted by id. */
  entries: BodyEntry[];
  /** Folders that were not offered, sorted by id, with the reason. */
  skipped: SkippedBody[];
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);
const stringList = (value: unknown): string[] =>
  Array.isArray(value)
    ? value
        .filter((v): v is string => typeof v === 'string' && v.trim() !== '')
        .map((v) => v.trim())
    : [];
const text = (value: unknown): string | null =>
  typeof value === 'string' && value.trim() ? value.trim() : null;

/** Theme words of an id: `pirate-01` -> ['pirate'], `ice-mage-02` -> ['ice', 'mage']. */
function idWords(id: string): string[] {
  return id
    .toLowerCase()
    .replace(/-\d+$/, '')
    .split(/[^a-z]+/)
    .filter((w) => w.length > 1);
}

async function exists(file: string): Promise<boolean> {
  try {
    return (await stat(file)).isFile();
  } catch {
    return false;
  }
}

async function isDirectory(dir: string): Promise<boolean> {
  try {
    return (await stat(dir)).isDirectory();
  } catch {
    return false;
  }
}

async function sheetList(dir: string, value: unknown): Promise<BodySheet[]> {
  if (!isRecord(value)) return [];
  const out: BodySheet[] = [];
  for (const [file, scale] of Object.entries(value)) {
    if (typeof scale !== 'number' || !(scale > 0) || file.includes('/') || file.includes('\\'))
      continue;
    const full = path.join(dir, file);
    if (await exists(full)) out.push({ scale, path: full });
  }
  return out.sort((a, b) => a.scale - b.scale);
}

/** Read `<dir>/bodies/*\/body.json` into the usable bodies. Never throws: a
 * missing folder gives an empty catalogue, and each body left out is listed in
 * `skipped` with the reason. */
export async function loadBodyCatalogue(dir: string): Promise<BodyCatalogue> {
  const root = path.resolve(dir);
  const bodiesDir = path.join(root, 'bodies');
  const entries: BodyEntry[] = [];
  const skipped: SkippedBody[] = [];
  let names: string[] = [];
  try {
    const dirents = await readdir(bodiesDir, { withFileTypes: true });
    names = dirents.filter((d) => d.isDirectory()).map((d) => d.name);
  } catch {
    return { dir: root, entries, skipped };
  }
  names.sort();
  for (const id of names) {
    const bodyDir = path.join(bodiesDir, id);
    const bodyJson = path.join(bodyDir, 'body.json');
    let raw: unknown;
    try {
      raw = JSON.parse(await readFile(bodyJson, 'utf8'));
    } catch (error) {
      const code = isRecord(error) ? error.code : undefined;
      skipped.push({
        id,
        reason: code === 'ENOENT' ? 'no body.json' : 'body.json is unreadable or not valid JSON',
      });
      continue;
    }
    const result = await toEntry(id, bodyDir, bodyJson, raw);
    if (typeof result === 'string') skipped.push({ id, reason: result });
    else entries.push(result);
  }
  return { dir: root, entries, skipped };
}

/** One body.json to an entry, or the reason it is not usable. */
async function toEntry(
  id: string,
  bodyDir: string,
  bodyJson: string,
  body: unknown,
): Promise<BodyEntry | string> {
  if (!isRecord(body)) return 'body.json is not an object';
  if (body.ok !== true) return 'body is not marked ok';
  const slug = idWords(id);
  if (slug.some((w) => TEST_BODY_SLUGS.has(w))) return 'test body, not for games';
  const anims = isRecord(body.animations) ? body.animations : {};
  const animations = BODY_ANIMATIONS.filter((name) => isRecord(anims[name]));
  const missing = REQUIRED_BODY_ANIMATIONS.filter((name) => !animations.includes(name));
  if (missing.length)
    return `missing required animation${missing.length > 1 ? 's' : ''}: ${missing.join(', ')}`;
  if (!isRecord(body.canvas) || typeof body.standingHeight !== 'number')
    return 'body.json has no canvas or standing height';
  const sheets = await sheetList(bodyDir, body.scales);
  if (!sheets.length) return 'no sheet file found';
  const front = await sheetList(bodyDir, body.front);

  const meta = isRecord(body.meta) ? body.meta : null;
  const outfit = meta && isRecord(meta.outfit) ? text(meta.outfit.description) : null;
  const metaKeywords = meta ? stringList(meta.keywords) : [];
  const keywords = metaKeywords.length ? metaKeywords : slug;
  const name =
    (meta && text(meta.name)) ||
    slug.map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(' ') ||
    id;
  const template =
    (meta && isRecord(meta.template) && text(meta.template.id)) || text(body.template) || null;
  const identity = [...slug, ...keywords.map((k) => k.toLowerCase())];
  return {
    id,
    name,
    keywords,
    outfit,
    build: meta ? text(meta.build) : null,
    style: meta ? stringList(meta.style) : [],
    template,
    animations,
    mannequin: outfit === null && identity.some((w) => MANNEQUIN_WORDS.has(w)),
    described: meta !== null,
    bodyJson,
    sheets,
    front,
    frames: (await isDirectory(path.join(bodyDir, 'frames'))) ? path.join(bodyDir, 'frames') : null,
  };
}

// ---------------------------------------------------------------------------
// Words

const STOPWORDS = new Set(
  (
    'a an the and or but of to in on at by for from with without into onto over under through ' +
    'across along around about after before behind between during off out up down back away ' +
    'is are was were be been being has have had do does did will would can could should may ' +
    'this that these those it its his her their them they he she who whom whose which what ' +
    'when where while as than then so very just only also each both all any some no not ' +
    'one two three own same other more most such there here hero player game level world ' +
    'win wins get gets make makes save saves help helps find finds new old big small'
  ).split(' '),
);

/** British/variant spellings folded to one form before stemming. */
const SPELLING: Record<string, string> = {
  armour: 'armor',
  armoured: 'armored',
  colour: 'color',
  grey: 'gray',
  harbour: 'harbor',
};

/** A light stemmer: plurals, -ing, -ed. Both sides of a comparison use it. */
export function stem(word: string): string {
  let w = SPELLING[word] ?? word;
  const undouble = (s: string) =>
    /([b-df-hj-np-tv-z])\1$/.test(s) && !/(ll|ss|zz)$/.test(s) ? s.slice(0, -1) : s;
  if (w.length > 4 && w.endsWith('ies')) w = w.slice(0, -3) + 'y';
  else if (w.length > 4 && /(sses|ches|shes|xes)$/.test(w)) w = w.slice(0, -2);
  else if (w.length > 3 && w.endsWith('s') && !/(ss|us|is)$/.test(w)) w = w.slice(0, -1);
  if (w.length > 5 && w.endsWith('ing')) w = undouble(w.slice(0, -3));
  else if (w.length > 4 && w.endsWith('ed') && !w.endsWith('eed')) w = undouble(w.slice(0, -2));
  return SPELLING[w] ?? w;
}

/** Content words of a text, stemmed, in order (duplicates kept). */
export function words(value: string): string[] {
  const lower = value
    .toLowerCase()
    .replace(/sci-fi/g, 'scifi')
    .replace(/['’]s\b/g, '');
  const out: string[] = [];
  for (const raw of lower.split(/[^a-z0-9-]+/)) {
    if (!raw) continue;
    const parts = raw.split('-').filter(Boolean);
    // "kung-fu" also counts as "kungfu"; "run-and-gun" as its parts.
    const forms = parts.length > 1 ? [...parts, parts.join('')] : parts;
    for (const part of forms) {
      if (part.length < 2 || /^\d+$/.test(part) || STOPWORDS.has(part)) continue;
      out.push(stem(part));
    }
  }
  return out;
}

/** Same word after stemming, or one is a short extension of the other
 * (fight/fighter, magic/magical, space/spaceman). */
export function sameWord(a: string, b: string): boolean {
  if (a === b) return true;
  const [short, long] = a.length <= b.length ? [a, b] : [b, a];
  return short.length >= 5 && long.length - short.length <= 3 && long.startsWith(short);
}

/** Related words per theme. A body is linked to a group when one of its own
 * name, keyword or id words is in the group (strong link) or one of its style
 * tags is (genre link). New bodies need no change here: their own keywords
 * always count, and they inherit a group whenever they share a word with it. */
const THEME_GROUPS: readonly (readonly string[])[] = [
  // ninja
  'ninja shinobi kunoichi assassin stealth stealthy shadow sneak sneaky samurai katana shuriken ' +
    'dojo rooftop roof moonlit spy clan',
  // pirate
  'pirate buccaneer corsair sailor captain ship sea ocean treasure island parrot plunder cutlass ' +
    'galleon harbor cove anchor voyage deckhand shipwreck skull',
  // space
  'astronaut spaceman cosmonaut space moon lunar mars planet rocket galaxy orbit alien spaceship ' +
    'starship station satellite cosmic asteroid scifi nasa gravity',
  // magic
  'wizard mage sorcerer sorceress witch warlock magic magical spell wand potion enchant enchanted ' +
    'arcane tome book tower rune apprentice conjure familiar',
  // fantasy (the genre tag of robes, armour and the like)
  'fantasy knight castle dragon kingdom king queen prince princess medieval sword quest dungeon ' +
    'elf goblin troll paladin armor realm fairy ogre squire',
  // fighting
  'brawler fighter boxer boxing box fight punch kick wrestler wrestling karate kungfu champion ' +
    'tournament ring gym title arena martial bruiser thug gang',
  // modern, everyday, urban
  'modern street city urban neon alley skateboard skater skate kid teen teenager school suburb ' +
    'detective cop police everyday downtown subway rooftop courier parkour casual',
  // bulky protective suits
  'suit spacesuit diver diving scuba firefighter fireman hazmat pilot jumpsuit researcher ' +
    'scientist underwater submarine',
  // historical costume
  'historical victorian musketeer colonial coat explorer adventurer',
  // plain figures
  'mannequin dummy crash blank faceless plain',
].map((group) => group.split(' ').map(stem));

/** Style tags that mark an outfit as everyday rather than tied to a genre. */
const NEUTRAL_STYLE = new Set(
  ['modern', 'casual', 'everyday', 'street', 'urban', 'sporty', 'plain', 'contemporary'].map(stem),
);
const GENRE_STYLE = new Set(
  [
    'fantasy',
    'scifi',
    'historical',
    'medieval',
    'futuristic',
    'steampunk',
    'western',
    'mythic',
  ].map(stem),
);

// ---------------------------------------------------------------------------
// Scoring

export interface HeroBrief {
  /** What the player typed. */
  prompt: string;
  /** The design step's sentence or two about the hero. */
  heroConcept: string;
  /** Optional, e.g. "run-and-gun platformer". */
  playStyle?: string;
  /** Optional abilities the game uses ("shoot", "attack", "punch", or animation names). */
  abilities?: string[];
}

export type BodyChoiceMethod =
  | 'model'
  | 'keywords'
  | 'nearest'
  | 'mannequin-fallback'
  | 'builtin'
  /** A plain mannequin taken as the pose template of a hero redrawn whole. */
  | 'pose-template';

/** The plain mannequin a redrawn hero is posed on: the one with the most of
 * the animations the game needs, then with source frames, then first by id.
 * Null when the library has no mannequin. */
export function poseTemplateBody(
  catalogue: Pick<BodyCatalogue, 'entries'>,
  needed: readonly string[] = [],
): BodyEntry | null {
  const missing = (entry: BodyEntry) =>
    needed.filter((name) => !(entry.animations as readonly string[]).includes(name)).length;
  return (
    catalogue.entries
      .filter((entry) => entry.mannequin)
      .sort(
        (a, b) =>
          missing(a) - missing(b) ||
          Number(!!b.frames) - Number(!!a.frames) ||
          a.id.localeCompare(b.id),
      )[0] ?? null
  );
}

export interface BodyCandidate {
  bodyId: string;
  score: number;
  /** 0..1, how near the body's looks (outfit silhouette, era, way of fighting)
   * are to the hero's, less a little per needed animation it lacks. */
  nearness?: number;
  /** Brief words that counted, with how: `pirate (keyword)`, `castle (related)`. */
  matched: string[];
  /** Animations the brief's abilities need that this body lacks. */
  missing: BodyAnimation[];
}

export interface BodyChoice {
  /** The chosen library body, or null for the built-in mannequin. */
  bodyId: string | null;
  /** One plain sentence for a person reading the game's records. */
  reason: string;
  method: BodyChoiceMethod;
  /** 'poor' when no body matches the hero directly. */
  fit: 'good' | 'poor';
  /** Every usable body, best first (by the deterministic scorer). */
  candidates: BodyCandidate[];
  /** The deterministic scorer's own choice, always computed. */
  scorer: { bodyId: string | null; method: BodyChoiceMethod; reason: string };
  /** Why a model answer was not used, when `ask` was given and failed. */
  modelError?: string;
  /** The scorer's choice rests on the brief (a named body, a nearest look or a
   * related theme) rather than on a fallback order: a model call adds little. */
  settled?: boolean;
  /** The bodies a model answer may name: the scorer's choice and the next
   * nearest dressed bodies, best first. */
  shortlist?: string[];
}

export interface ChooseBodyOptions {
  /** The game's seed. Accepted for the record; it never changes the choice
   * (ties follow `bodyTieRule`), so the same brief always gives the same body. */
  seed?: string;
  /** One cheap text call; its answer is used only when it names a body on the
   * scorer's shortlist, and the scorer is used on any failure. */
  ask?: (prompt: string) => Promise<string>;
  /** Give up on `ask` after this long (default 15 s). */
  askTimeoutMs?: number;
}

const TIER = {
  name: 10, // the body's name or id theme words
  keyword: 7, // the body's other keywords
  style: 3, // the body's style tags
  related: 4, // a word related to the body's name/keywords
  genre: 2, // a word related to the body's style tags
  outfit: 1, // a word in the outfit description
} as const;
type Tier = keyof typeof TIER;
/** A word only in the player's prompt counts a little less than the hero concept. */
const PROMPT_ONLY = 0.8;
/** The first few content words usually name the hero ("A pirate captain ..."). */
const LEAD_WORDS = 3;
const LEAD_BONUS = 1.5;
const MISSING_ANIMATION_PENALTY = 3;
const NEAREST_MIN_SCORE = 2;

interface BodyTerms {
  name: string[];
  identity: string[];
  style: string[];
  outfit: string[];
  related: string[];
  genre: string[];
}

function termsOf(entry: BodyEntry): BodyTerms {
  const name = [...new Set([...words(entry.name), ...words(entry.id.replace(/-\d+$/, ''))])];
  const identity = [...new Set([...name, ...entry.keywords.flatMap(words)])];
  const style = [...new Set(entry.style.flatMap(words))];
  const outfit = [...new Set(entry.outfit ? words(entry.outfit) : [])];
  const linked = (terms: string[]) =>
    THEME_GROUPS.filter((group) => group.some((g) => terms.some((t) => sameWord(g, t)))).flat();
  const related = [...new Set(linked(identity))];
  const genre = [...new Set(linked(style))];
  return { name, identity, style, outfit, related, genre };
}

interface BriefWord {
  word: string;
  weight: number;
}

function briefWords(brief: HeroBrief): BriefWord[] {
  const out = new Map<string, number>();
  const add = (source: string, base: number) => {
    words(source).forEach((word, i) => {
      const weight = base * (i < LEAD_WORDS ? LEAD_BONUS : 1);
      out.set(word, Math.max(out.get(word) ?? 0, weight));
    });
  };
  add(brief.heroConcept ?? '', 1);
  add(brief.prompt ?? '', PROMPT_ONLY);
  add(brief.playStyle ?? '', PROMPT_ONLY);
  return [...out].map(([word, weight]) => ({ word, weight }));
}

/** Animations the brief's abilities and play style call for. */
export function neededAnimations(brief: HeroBrief): BodyAnimation[] {
  const needs = new Set<BodyAnimation>();
  const sources = [...(brief.abilities ?? []), brief.playStyle ?? ''];
  for (const source of sources) {
    const lower = source.toLowerCase();
    for (const name of BODY_ANIMATIONS) if (lower === name) needs.add(name);
    if (/shoot|shot|gun|blast|projectile|ranged|fireball|laser/.test(lower))
      ['shoot', 'run-shoot', 'jump-shoot'].forEach((n) => needs.add(n as BodyAnimation));
    if (/attack|melee|punch|strike|kick|sword|slash|hit\b/.test(lower)) needs.add('attack');
  }
  return BODY_ANIMATIONS.filter((name) => needs.has(name));
}

interface Scored extends BodyCandidate {
  entry: BodyEntry;
  direct: boolean;
  /** Matched words by tier, for the reason. */
  hits: Partial<Record<Tier, string[]>>;
}

function scoreEntry(entry: BodyEntry, brief: BriefWord[], needs: BodyAnimation[]): Scored {
  const terms = termsOf(entry);
  const order: [Tier, string[]][] = [
    ['name', terms.name],
    ['keyword', terms.identity],
    ['related', terms.related],
    ['style', terms.style],
    ['genre', terms.genre],
    ['outfit', terms.outfit],
  ];
  let score = 0;
  const hits: Partial<Record<Tier, string[]>> = {};
  const matched: string[] = [];
  for (const { word, weight } of brief) {
    let best: Tier | null = null;
    for (const [tier, list] of order) {
      // The body's own name and keywords count only as the same word; a
      // looser match (fights/fighter) counts as a related word.
      const exact = tier === 'name' || tier === 'keyword';
      const hit = exact
        ? list.includes(word)
          ? tier
          : list.some((t) => sameWord(t, word))
            ? 'related'
            : null
        : list.some((t) => sameWord(t, word))
          ? tier
          : null;
      if (hit && (best === null || TIER[hit] > TIER[best])) best = hit;
    }
    if (!best) continue;
    score += TIER[best] * weight;
    (hits[best] ??= []).push(word);
    matched.push(`${word} (${best})`);
  }
  const missing = needs.filter((n) => !entry.animations.includes(n));
  score -= missing.length * MISSING_ANIMATION_PENALTY;
  return {
    bodyId: entry.id,
    score: Math.round(score * 100) / 100,
    matched,
    missing,
    entry,
    direct: Boolean(hits.name?.length || hits.keyword?.length),
    hits,
  };
}

// ---------------------------------------------------------------------------
// Looks: what a person comparing the bodies' pictures weighs when none of them
// is the hero. Three things, each read from words: the outfit's silhouette
// (plate armour, a bulky one-piece suit, a robe, a long coat, a wrapped
// martial-arts gi, everyday clothes, or nothing), the era or setting the
// costume belongs to, and how the outfit implies its wearer fights. The brief
// is read from the hero concept and the prompt (not the play style: every
// game shoots or punches, which says nothing about the costume); a body from
// its name, keywords, style tags and outfit description, with the same words.
// The head is the player's, so headgear never counts.

type LookDimension = 'look' | 'era' | 'combat';
type Profile = Record<LookDimension, Map<string, number>>;

const LOOK_WORDS: Record<LookDimension, Record<string, string>> = {
  look: {
    armor:
      'knight armor armored plate chainmail gauntlet cuirass breastplate paladin crusader templar ' +
      'soldier warrior gladiator centurion legionnaire robot android cyborg mech viking',
    suit:
      'astronaut spaceman cosmonaut spacesuit suit diver diving scuba wetsuit drysuit firefighter ' +
      'fireman firefighting turnout hazmat jumpsuit pilot beekeeper bulky coverall coveralls',
    robe:
      'wizard mage sorcerer sorceress witch warlock druid monk priest priestess cleric shaman ' +
      'necromancer alchemist sage oracle robe cloak gown hood hooded cape mystic',
    coat:
      'pirate buccaneer corsair musketeer admiral highwayman detective sleuth inspector ' +
      'investigator cowboy gunslinger sheriff outlaw vampire explorer coat trenchcoat trench ' +
      'overcoat greatcoat duster tricorn fedora',
    gi: 'ninja shinobi kunoichi assassin ronin karate kungfu martial dojo gi sash wraps wrapped',
    everyday:
      'kid child boy girl teen teenager student skateboard skateboarder skater courier messenger ' +
      'delivery gardener farmer chef cook baker waiter janitor plumber mechanic builder worker ' +
      'boxer brawler fighter runner athlete parkour hiker camper tourist reporter journalist ' +
      'photographer scientist doctor nurse vest jacket hoodie jeans trousers cargo trainers ' +
      'sneakers shirt tshirt shorts apron overalls casual modern everyday streetwear',
    plain: 'mannequin dummy blank plain faceless',
  },
  era: {
    fantasy:
      'knight dragon castle kingdom king queen prince princess medieval wizard mage sorcerer ' +
      'witch warlock magic magical spell enchant enchanted fairy elf dwarf goblin troll ogre orc ' +
      'dungeon quest realm paladin fantasy myth mythic legend sorceress druid',
    historical:
      'pirate buccaneer corsair galleon musketeer victorian colonial historical western cowboy ' +
      'sheriff saloon steampunk viking roman gladiator explorer admiral highwayman',
    scifi:
      'astronaut spaceman cosmonaut space moon lunar mars planet rocket galaxy orbit alien ' +
      'spaceship starship satellite cosmic asteroid scifi futuristic robot cyborg android laser',
    modern:
      'city street neon urban suburb suburbs school kid teen teenager skateboard skater detective ' +
      'police cop downtown subway courier delivery modern casual factory office mall firefighter ' +
      'diver scuba research gardener greenhouse chef kitchen boxer brawler trainers sneakers ' +
      'jeans hoodie cargo',
    eastern:
      'ninja shinobi kunoichi samurai ronin dojo shogun katana kungfu karate temple pagoda',
  },
  combat: {
    blade:
      'sword swordsman knight cutlass katana blade saber sabre rapier dagger axe spear lance ' +
      'pirate samurai musketeer',
    magic: 'magic magical spell wizard mage sorcerer sorceress witch warlock wand staff arcane',
    fists:
      'punch punching kick boxer boxing brawler brawl fist fists fight fighter wrestler wrestling ' +
      'karate kungfu martial',
    tech: 'blaster laser gun pistol rifle raygun harpoon extinguisher hose wrench gadget',
    stealth: 'ninja stealth stealthy sneak sneaky shadow assassin spy shuriken',
  },
};

/** word -> [dimension, value] pairs, keyed by stem. */
const LOOK_INDEX = (() => {
  const index = new Map<string, [LookDimension, string][]>();
  for (const [dimension, values] of Object.entries(LOOK_WORDS) as [
    LookDimension,
    Record<string, string>,
  ][])
    for (const [value, list] of Object.entries(values))
      for (const word of list.split(/\s+/).filter(Boolean)) {
        const key = stem(word);
        const at = index.get(key) ?? [];
        if (!at.some(([d, v]) => d === dimension && v === value)) at.push([dimension, value]);
        index.set(key, at);
      }
  return index;
})();

/** How close a body's value is to the brief's (brief value -> body value -> 0..1). */
const LOOK_SIMILARITY: Record<LookDimension, Record<string, Record<string, number>>> = {
  look: {
    armor: { armor: 1, suit: 0.6, coat: 0.55, gi: 0.4, robe: 0.4, plain: 0.3, everyday: 0.15 },
    suit: { suit: 1, armor: 0.6, everyday: 0.35, coat: 0.3, plain: 0.3, gi: 0.2, robe: 0.15 },
    robe: { robe: 1, coat: 0.5, gi: 0.4, armor: 0.3, everyday: 0.2, plain: 0.2, suit: 0.15 },
    coat: { coat: 1, robe: 0.5, everyday: 0.45, armor: 0.35, gi: 0.25, suit: 0.2, plain: 0.2 },
    gi: { gi: 1, everyday: 0.5, robe: 0.4, coat: 0.3, armor: 0.3, plain: 0.2, suit: 0.15 },
    everyday: { everyday: 1, gi: 0.45, coat: 0.4, plain: 0.35, suit: 0.3, robe: 0.2, armor: 0.15 },
    plain: { plain: 1, everyday: 0.4, suit: 0.3, gi: 0.3, armor: 0.3, coat: 0.2, robe: 0.2 },
  },
  era: {
    fantasy: { fantasy: 1, historical: 0.6, eastern: 0.5, modern: 0.1, scifi: 0.1 },
    historical: { historical: 1, fantasy: 0.6, eastern: 0.5, modern: 0.3, scifi: 0.1 },
    scifi: { scifi: 1, modern: 0.5, historical: 0.1, fantasy: 0.1, eastern: 0.1 },
    modern: { modern: 1, scifi: 0.5, historical: 0.3, eastern: 0.2, fantasy: 0.1 },
    eastern: { eastern: 1, historical: 0.5, fantasy: 0.5, modern: 0.2, scifi: 0.1 },
  },
  combat: {
    blade: { blade: 1, stealth: 0.6, fists: 0.4, magic: 0.2, tech: 0.2 },
    magic: { magic: 1, blade: 0.3, stealth: 0.2, fists: 0.2, tech: 0.2 },
    fists: { fists: 1, blade: 0.4, stealth: 0.4, tech: 0.2, magic: 0.2 },
    tech: { tech: 1, blade: 0.2, fists: 0.2, stealth: 0.2, magic: 0.2 },
    stealth: { stealth: 1, blade: 0.6, fists: 0.4, tech: 0.2, magic: 0.2 },
  },
};
/** Silhouette counts most, then era, then the implied way of fighting. */
const LOOK_WEIGHT: Record<LookDimension, number> = { look: 0.65, era: 0.22, combat: 0.13 };
/** Similarity for a dimension the body's words say nothing about. */
const LOOK_UNKNOWN = 0.25;
/** Below this, the looks say too little to call a body the nearest. */
const LOOK_MIN_NEARNESS = 0.45;
/** Taken off a body's nearness for each animation the abilities need that it lacks. */
const LOOK_MISSING_ANIMATION = 0.05;

const LOOK_NAMES: Record<string, string> = {
  armor: 'plate armour',
  suit: 'a bulky protective suit',
  robe: 'a robe',
  coat: 'a long coat',
  gi: 'a wrapped martial-arts gi',
  everyday: 'everyday clothes',
  plain: 'a plain figure',
  fantasy: 'a fantasy setting',
  historical: 'a historical setting',
  scifi: 'a science-fiction setting',
  modern: 'a modern setting',
  eastern: 'a feudal Japanese setting',
  blade: 'a blade fighter',
  magic: 'a spell caster',
  fists: 'a fist fighter',
  tech: 'a gadget or gun user',
  stealth: 'a stealthy fighter',
};

function emptyProfile(): Profile {
  return { look: new Map(), era: new Map(), combat: new Map() };
}

function addLooks(profile: Profile, word: string, weight: number): void {
  for (const [dimension, value] of LOOK_INDEX.get(word) ?? [])
    profile[dimension].set(value, (profile[dimension].get(value) ?? 0) + weight);
}

/** Garments worn under almost any costume (a coat over trousers and a shirt):
 * in a hero concept they say little about the silhouette, so they count less. */
const UNDERNEATH = new Set(
  'trousers pants jeans shirt tshirt shorts sneakers trainers cargo'.split(' ').map(stem),
);
const UNDERNEATH_WEIGHT = 0.3;

function briefProfile(brief: HeroBrief): Profile {
  const profile = emptyProfile();
  const add = (source: string, base: number) =>
    words(source).forEach((word, i) =>
      addLooks(
        profile,
        word,
        base * (i < LEAD_WORDS ? LEAD_BONUS : 1) * (UNDERNEATH.has(word) ? UNDERNEATH_WEIGHT : 1),
      ),
    );
  add(brief.heroConcept ?? '', 1);
  add(brief.prompt ?? '', PROMPT_ONLY);
  return profile;
}

function bodyProfile(entry: BodyEntry): Profile {
  const profile = emptyProfile();
  const terms = termsOf(entry);
  for (const word of terms.identity) addLooks(profile, word, 2);
  for (const word of [...terms.style, ...terms.outfit]) addLooks(profile, word, 1);
  return profile;
}

function strongest(values: Map<string, number>): string | null {
  let best: string | null = null;
  for (const [value, weight] of values)
    if (best === null || weight > values.get(best)! || (weight === values.get(best)! && value < best))
      best = value;
  return best;
}

/** 0..1: how near a body's looks are to the brief's, over the dimensions the brief names. */
function nearness(brief: Profile, body: Profile): number {
  let total = 0;
  let weights = 0;
  for (const dimension of Object.keys(LOOK_WEIGHT) as LookDimension[]) {
    const wanted = brief[dimension];
    if (!wanted.size) continue;
    const have = body[dimension];
    const wantedSum = [...wanted.values()].reduce((a, b) => a + b, 0);
    const haveSum = [...have.values()].reduce((a, b) => a + b, 0);
    let sim = 0;
    for (const [want, ww] of wanted) {
      if (!have.size) {
        sim += (ww / wantedSum) * LOOK_UNKNOWN;
        continue;
      }
      for (const [value, hw] of have)
        sim += (ww / wantedSum) * (hw / haveSum) * (LOOK_SIMILARITY[dimension][want]?.[value] ?? 0);
    }
    total += LOOK_WEIGHT[dimension] * sim;
    weights += LOOK_WEIGHT[dimension];
  }
  return weights ? total / weights : 0;
}

/** "plate armour, fantasy, a blade fighter" for the brief; the body's side likewise. */
function describeLooks(profile: Profile): string[] {
  return (Object.keys(LOOK_WEIGHT) as LookDimension[])
    .map((dimension) => strongest(profile[dimension]))
    .filter((value): value is string => value !== null)
    .map((value) => LOOK_NAMES[value] ?? value);
}

/** The rule for bodies the brief fits equally well, in words (for records and
 * contact sheets). The seed plays no part, so near-duplicates (two ninjas, two
 * pirate captains) always resolve the same way. */
export const bodyTieRule =
  'When bodies fit the brief equally well, the pipeline prefers the one with a described outfit, ' +
  'then the one missing fewer of the animations the game needs, then the one with more of the seven ' +
  'hero animations, then the one with a near-arm layer, then the lowest id.';

/** Order for equal scores (see `bodyTieRule`); missing needed animations are
 * already in the score. Never the seed: the same brief always gives the same order. */
function tieOrder(a: BodyEntry, b: BodyEntry): number {
  return (
    Number(b.outfit !== null) - Number(a.outfit !== null) ||
    b.animations.length - a.animations.length ||
    Number(b.front.length > 0) - Number(a.front.length > 0) ||
    (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)
  );
}

const list = (items: string[]): string =>
  items.length <= 1
    ? (items[0] ?? '')
    : `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`;
const uniq = (items: string[] | undefined) => [...new Set(items ?? [])];
const label = (entry: BodyEntry) => `${entry.name} body (${entry.id})`;
const lacking = (missing: BodyAnimation[]) =>
  missing.length
    ? `, though it has no ${list(missing)} animation${missing.length > 1 ? 's' : ''}`
    : '';
const SHORTLIST_SIZE = 3;

/** The deterministic choice: no model call; the same brief always gives the
 * same body (the seed is accepted but never changes the result). */
export function chooseBodyByScore(
  catalogue: BodyCatalogue,
  brief: HeroBrief,
  _options: Pick<ChooseBodyOptions, 'seed'> = {},
): Omit<BodyChoice, 'scorer' | 'modelError'> {
  if (!catalogue.entries.length) {
    return {
      bodyId: null,
      method: 'builtin',
      fit: 'poor',
      reason: 'The body library has no usable bodies, so the built-in mannequin is used.',
      candidates: [],
      settled: true,
      shortlist: [],
    };
  }
  const bw = briefWords(brief);
  const needs = neededAnimations(brief);
  const wanted = briefProfile(brief);
  const scored = catalogue.entries
    .map((entry) => scoreEntry(entry, bw, needs))
    .sort((a, b) => b.score - a.score || tieOrder(a.entry, b.entry));
  const near = new Map(
    scored.map((s) => [
      s.entry.id,
      Math.max(
        0,
        Math.round(
          (nearness(wanted, bodyProfile(s.entry)) - s.missing.length * LOOK_MISSING_ANIMATION) * 1000,
        ) / 1000,
      ),
    ]),
  );
  const candidates: BodyCandidate[] = scored.map(({ bodyId, score, matched, missing }) => ({
    bodyId,
    score,
    nearness: near.get(bodyId)!,
    matched,
    missing,
  }));
  const dressed = scored.filter((s) => !s.entry.mannequin);
  // Nearest first by looks, then keyword score, then the tie rule.
  const byLooks = [...dressed].sort(
    (a, b) =>
      near.get(b.entry.id)! - near.get(a.entry.id)! || b.score - a.score || tieOrder(a.entry, b.entry),
  );
  const done = (
    s: Scored,
    method: BodyChoiceMethod,
    fit: 'good' | 'poor',
    settled: boolean,
    reason: string,
  ) => ({
    bodyId: s.entry.id,
    method,
    fit,
    reason,
    candidates,
    settled,
    shortlist: [
      s.entry.id,
      ...byLooks.filter((o) => o.entry.id !== s.entry.id).map((o) => o.entry.id),
    ].slice(0, SHORTLIST_SIZE),
  });
  // Near-duplicates (same name, both named by the brief): say why this one.
  const twinNote = (s: Scored) => {
    const twins = scored.filter((o) => o !== s && o.direct && o.entry.name === s.entry.name);
    const tied = twins.filter((o) => o.score === s.score).map((o) => o.entry.id);
    const behind = twins.filter((o) => o.score < s.score).map((o) => o.entry.id);
    return [
      tied.length
        ? ` ${list(tied)} fit${tied.length > 1 ? '' : 's'} equally well; ${s.entry.id} is used by the tie rule (described outfit, then animations, then lowest id).`
        : '',
      behind.length
        ? ` ${list(behind)} is also a ${s.entry.name} body, but ${s.entry.id} matches more of the brief (its keywords, style and described outfit).`
        : '',
    ].join('');
  };

  // 1. A body named by the brief (its name, keywords or id).
  const top = scored[0]!;
  if (top.direct && top.score > 0) {
    return done(
      top,
      'keywords',
      'good',
      true,
      `Chose the ${label(top.entry)} because the brief mentions ${list(uniq([...(top.hits.name ?? []), ...(top.hits.keyword ?? [])]))}${lacking(top.missing)}.${twinNote(top)}`,
    );
  }
  // 2. The nearest look: silhouette, era and way of fighting.
  const nearest = byLooks[0];
  if (nearest && near.get(nearest.entry.id)! >= LOOK_MIN_NEARNESS) {
    const theirs = describeLooks(wanted);
    const its = describeLooks(bodyProfile(nearest.entry));
    return done(
      nearest,
      'nearest',
      'poor',
      true,
      `Poor fit: no library body matches this hero directly, so the ${label(nearest.entry)} was chosen as the nearest look: the hero suggests ${list(theirs)}, and this body shows ${list(its)}${lacking(nearest.missing)}.`,
    );
  }
  // 3. The closest theme by related words and style.
  const related = scored.find(
    (s) =>
      !s.entry.mannequin &&
      s.score >= NEAREST_MIN_SCORE &&
      Boolean(s.hits.related?.length || s.hits.style?.length || s.hits.genre?.length),
  );
  if (related) {
    const why = uniq([
      ...(related.hits.related ?? []),
      ...(related.hits.style ?? []),
      ...(related.hits.genre ?? []),
    ]);
    return done(
      related,
      'nearest',
      'poor',
      true,
      `Poor fit: no library body matches this hero directly, so the ${label(related.entry)} was chosen as the nearest theme because the brief mentions ${list(why)}${lacking(related.missing)}.`,
    );
  }
  // 4. A dressed body in an everyday outfit.
  const neutral = scored.filter((s) => {
    if (s.entry.outfit === null || s.entry.mannequin) return false;
    const style = s.entry.style.flatMap(words);
    return style.some((t) => NEUTRAL_STYLE.has(t)) && !style.some((t) => GENRE_STYLE.has(t));
  });
  if (neutral.length) {
    const pick = neutral[0]!;
    return done(
      pick,
      'nearest',
      'poor',
      false,
      `Poor fit: nothing in the brief matches a library body, so the ${label(pick.entry)} was chosen as the most everyday outfit${lacking(pick.missing)}.`,
    );
  }
  // 5. The plain mannequin.
  const mannequin = scored.find((s) => s.entry.mannequin);
  if (mannequin) {
    return done(
      mannequin,
      'mannequin-fallback',
      'poor',
      false,
      `Poor fit: no dressed library body suits this hero, so the plain mannequin (${mannequin.entry.id}) is used${lacking(mannequin.missing)}.`,
    );
  }
  // 6. Only themed bodies, none related: the first by score, then tie order.
  return done(
    top,
    'nearest',
    'poor',
    false,
    `Poor fit: nothing in the brief matches a library body and there is no everyday outfit or plain mannequin, so the ${label(top.entry)} was used${lacking(top.missing)}.`,
  );
}

// ---------------------------------------------------------------------------
// The optional model call

/** The single prompt sent to `options.ask`. With a shortlist, the answer must
 * be one of its ids (the rest of the catalogue is shown for context). */
export function buildBodyChoicePrompt(
  catalogue: BodyCatalogue,
  brief: HeroBrief,
  shortlist?: readonly string[],
): string {
  const lines = catalogue.entries.map((e) => {
    const parts = [
      `id: ${e.id}`,
      `name: ${e.name}`,
      `keywords: ${e.keywords.join(', ') || '(none)'}`,
      `outfit: ${e.outfit ?? (e.mannequin ? 'none (plain grey mannequin)' : 'not described')}`,
    ];
    if (e.style.length) parts.push(`style: ${e.style.join(', ')}`);
    parts.push(`animations: ${e.animations.join(', ')}`);
    return `- ${parts.join('; ')}`;
  });
  const extra = [
    brief.playStyle ? `Play style: ${brief.playStyle}` : '',
    brief.abilities?.length ? `Abilities the game uses: ${brief.abilities.join(', ')}` : '',
  ].filter(Boolean);
  const choices = shortlist?.length ? shortlist : catalogue.entries.map((e) => e.id);
  return [
    'Pick the costumed body that best fits the hero of a small side-scrolling arcade game.',
    'The player supplies the head, so judge only the body and outfit; headgear does not matter.',
    'If no body is this hero, pick the one a person comparing the pictures would call nearest. Weigh, in order: the outfit type and silhouette (plate armour, a bulky protective suit, a robe, a long coat, a wrapped martial-arts gi, everyday clothes); the era or setting the costume belongs to; and the weapon or way of fighting the outfit implies. Use a plain mannequin only when no costume is defensible.',
    'Between near-identical bodies, prefer a described outfit, then the one with more of the animations the abilities need, then the lowest id.',
    '',
    'Bodies:',
    ...lines,
    '',
    `Player's prompt: ${brief.prompt}`,
    `Hero concept: ${brief.heroConcept}`,
    ...extra,
    '',
    `Choose one of: ${choices.join(', ')}.`,
    'Answer with JSON only, no other text: {"bodyId": "<one id from that list>", "reason": "<one plain sentence a person reading the game\'s records would understand>"}',
  ].join('\n');
}

/** Parse and check the model's answer; throws with a short reason when unusable
 * (no JSON, an unknown body, or a body outside `allowed` when given). */
export function parseBodyChoiceAnswer(
  answer: string,
  catalogue: BodyCatalogue,
  allowed?: readonly string[],
): { bodyId: string; reason: string | null } {
  const cleaned = answer.replace(/```(?:json)?/gi, '');
  const start = cleaned.indexOf('{');
  const end = cleaned.lastIndexOf('}');
  if (start < 0 || end <= start) throw new Error('answer has no JSON object');
  let parsed: unknown;
  try {
    parsed = JSON.parse(cleaned.slice(start, end + 1));
  } catch {
    throw new Error('answer is not valid JSON');
  }
  if (!isRecord(parsed)) throw new Error('answer is not a JSON object');
  const bodyId = typeof parsed.bodyId === 'string' ? parsed.bodyId.trim() : '';
  if (!bodyId) throw new Error('answer has no bodyId');
  if (!catalogue.entries.some((e) => e.id === bodyId))
    throw new Error(`answer names an unknown body "${bodyId.slice(0, 60)}"`);
  if (allowed?.length && !allowed.includes(bodyId))
    throw new Error(`answer names ${bodyId}, which is not on the shortlist (${allowed.join(', ')})`);
  const reason = oneSentence(parsed.reason);
  return { bodyId, reason };
}

function oneSentence(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const flat = value.replace(/\s+/g, ' ').trim();
  if (!flat) return null;
  const first = /^(.+?[.!?])(\s|$)/.exec(flat)?.[1] ?? flat;
  const capped = first.length > 240 ? `${first.slice(0, 237).trimEnd()}...` : first;
  return /[.!?]$/.test(capped) ? capped : `${capped}.`;
}

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(`no answer within ${ms} ms`)), ms);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

/** Pick one library body for a game's hero. With `options.ask`, one text call
 * is made and its answer used when it names a body on the scorer's shortlist
 * (its top few dressed bodies), so a model answer is never further than the
 * scorer's own near choices; otherwise (and on any failure) the deterministic
 * scorer decides. An empty catalogue gives the built-in mannequin. */
export async function chooseBody(
  catalogue: BodyCatalogue,
  brief: HeroBrief,
  options: ChooseBodyOptions = {},
): Promise<BodyChoice> {
  const base = chooseBodyByScore(catalogue, brief, options);
  const scorer = { bodyId: base.bodyId, method: base.method, reason: base.reason };
  if (!options.ask || base.method === 'builtin') return { ...base, scorer };
  const shortlist = base.shortlist ?? [];
  try {
    const answer = await withTimeout(
      Promise.resolve().then(() =>
        options.ask!(buildBodyChoicePrompt(catalogue, brief, shortlist)),
      ),
      options.askTimeoutMs ?? 15_000,
    );
    if (typeof answer !== 'string') throw new Error('answer is not text');
    const { bodyId, reason } = parseBodyChoiceAnswer(answer, catalogue, shortlist);
    const entry = catalogue.entries.find((e) => e.id === bodyId)!;
    const candidate = base.candidates.find((c) => c.bodyId === bodyId);
    return {
      ...base,
      bodyId,
      method: 'model',
      fit: candidate?.matched.some((m) => /\((name|keyword)\)$/.test(m)) ? 'good' : 'poor',
      reason: reason ?? `The model chose the ${label(entry)} as the best fit for this hero.`,
      scorer,
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return { ...base, scorer, modelError: message.slice(0, 200) };
  }
}

// ---------------------------------------------------------------------------
// Art prompts

/** The outfit as one short sentence that key art, portraits and story scenes
 * can include so they draw the same costume; null for a body with no outfit. */
export function describeBodyForArt(entry: Pick<BodyEntry, 'outfit'>): string | null {
  const outfit = entry.outfit
    ?.replace(/\s+/g, ' ')
    .trim()
    .replace(/[.\s]+$/, '');
  if (!outfit) return null;
  return `The hero is dressed as ${outfit}.`;
}
