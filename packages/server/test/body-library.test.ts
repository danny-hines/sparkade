import { existsSync, readFileSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  BODY_ANIMATIONS,
  bodyTieRule,
  buildBodyChoicePrompt,
  chooseBody,
  chooseBodyByScore,
  describeBodyForArt,
  loadBodyCatalogue,
  sameWord,
  stem,
  words,
  type BodyCatalogue,
  type BodyEntry,
  type HeroBrief,
} from '../src/assets/body-library';
import { HERO_ANIMATIONS, heroManifestFromBody } from '../../archetypes/src/platformer2/manifest';

// ---------------------------------------------------------------------------
// Synthetic library on disk (sheets are empty placeholder files: only their
// presence is checked, no art is copied).

interface FakeBody {
  id: string;
  ok?: boolean;
  animations?: readonly string[];
  meta?: Record<string, unknown> | null;
  front?: boolean;
  sheets?: boolean;
  raw?: string;
}

const ALL = BODY_ANIMATIONS;
const dressed = (
  name: string,
  keywords: string[],
  outfit: string,
  style: string[] = [],
): Record<string, unknown> => ({
  madeBy: 'test',
  name,
  keywords,
  build: 'average build, neutral presentation',
  style,
  outfit: { description: outfit, model: 'test' },
  template: { id: 'mannequin-01' },
});

function bodyJson(body: FakeBody): Record<string, unknown> {
  const animations = Object.fromEntries(
    (body.animations ?? ALL).map((name, row) => [
      name,
      { row, frameMs: 83, loop: name === 'run', frames: [{ column: 0 }, { column: 1 }] },
    ]),
  );
  return {
    version: 'body-library-lab-v1',
    id: body.id,
    standingHeight: 116,
    canvas: { width: 156, height: 142, anchorX: 78, baseline: 141 },
    scales: { 'sheet.png': 1, 'sheet@2x.png': 2 },
    front: body.front === false ? null : { 'sheet-front.png': 1, 'sheet-front@2x.png': 2 },
    facing: 'right',
    animations,
    ok: body.ok ?? true,
    redo: {},
    warnings: [],
    ...(body.meta ? { meta: body.meta } : {}),
  };
}

async function writeLibrary(root: string, bodies: FakeBody[]): Promise<void> {
  for (const body of bodies) {
    const dir = path.join(root, 'bodies', body.id);
    await mkdir(dir, { recursive: true });
    await writeFile(
      path.join(dir, 'body.json'),
      body.raw ?? JSON.stringify(bodyJson(body), null, 2),
    );
    if (body.sheets !== false) {
      for (const file of ['sheet.png', 'sheet@2x.png']) await writeFile(path.join(dir, file), '');
      if (body.front !== false)
        for (const file of ['sheet-front.png', 'sheet-front@2x.png'])
          await writeFile(path.join(dir, file), '');
    }
  }
}

const NINJA = dressed(
  'Ninja',
  ['ninja', 'shinobi', 'assassin'],
  'a ninja in a dark navy wrapped gi with a red sash',
  ['gi', 'sash', 'dark'],
);
const PIRATE = dressed(
  'Pirate captain',
  ['pirate', 'captain', 'sailor', 'buccaneer'],
  'a pirate captain in a long dark red coat with gold buttons and tall brown boots',
  ['coat', 'boots', 'historical'],
);
const ASTRONAUT = dressed(
  'Astronaut',
  ['astronaut', 'space', 'spaceman', 'cosmonaut'],
  'an astronaut in a bulky white space suit with orange stripes',
  ['suit', 'white', 'sci-fi'],
);
const WIZARD = dressed(
  'Wizard',
  ['wizard', 'mage', 'sorcerer', 'magic'],
  'a wizard in a long deep blue robe with gold star embroidery',
  ['robe', 'fantasy'],
);
const BRAWLER = dressed(
  'Street brawler',
  ['brawler', 'fighter', 'boxer', 'street'],
  'a street brawler in a sleeveless orange vest and navy cargo trousers',
  ['vest', 'bare-arms', 'modern'],
);
const CHEF = dressed('Chef', ['chef', 'cook'], 'a chef in a white double-breasted jacket', [
  'apron',
]);

const brief = (text: string, extra: Partial<HeroBrief> = {}): HeroBrief => ({
  prompt: text,
  heroConcept: text,
  ...extra,
});

let tmp: string;
const libs: Record<string, BodyCatalogue> = {};

beforeAll(async () => {
  tmp = await mkdtemp(path.join(tmpdir(), 'body-library-test-'));
  const make = async (name: string, bodies: FakeBody[]) => {
    const root = path.join(tmp, name);
    await writeLibrary(root, bodies);
    libs[name] = await loadBodyCatalogue(root);
  };
  await make('full', [
    { id: 'wizard-01', meta: WIZARD },
    { id: 'ninja-01', meta: NINJA },
    { id: 'pirate-01', meta: PIRATE },
    { id: 'astronaut-01', meta: ASTRONAUT },
    { id: 'brawler-01', meta: BRAWLER },
    { id: 'mannequin-01', meta: null },
    { id: 'knight-01', meta: dressed('Knight', ['knight'], 'a knight in plate'), ok: false },
    { id: 'runner-01', animations: ['run'], meta: null },
    { id: 'noattack-01', animations: ['idle', 'run', 'jump'], meta: null },
    { id: 'broken-01', raw: '{ not json' },
    { id: 'nosheet-01', sheets: false, meta: null },
    { id: 'synthetic-01', meta: null },
  ]);
  await make('themed', [
    { id: 'wizard-01', meta: WIZARD },
    { id: 'pirate-01', meta: PIRATE },
    { id: 'mannequin-01', meta: null },
  ]);
  await make('themed-only', [
    { id: 'wizard-01', meta: WIZARD },
    { id: 'pirate-01', meta: PIRATE },
  ]);
  await make('mannequins', [{ id: 'mannequin-01', meta: null }]);
  await make('twins', [
    { id: 'pirate-01', meta: PIRATE },
    { id: 'pirate-02', meta: PIRATE },
  ]);
  await make('shooters', [
    { id: 'ninja-01', meta: NINJA, animations: ['idle', 'run', 'jump', 'attack'] },
    { id: 'ninja-02', meta: NINJA },
  ]);
  await make('chef', [
    { id: 'chef-01', meta: CHEF },
    { id: 'brawler-01', meta: BRAWLER },
  ]);
  await mkdir(path.join(tmp, 'empty', 'bodies'), { recursive: true });
});

afterAll(async () => {
  await rm(tmp, { recursive: true, force: true });
});

// ---------------------------------------------------------------------------

describe('loadBodyCatalogue', () => {
  it('keeps only ok bodies with idle, run and jump, sorted by id', () => {
    const lib = libs.full!;
    expect(lib.entries.map((e) => e.id)).toEqual([
      'astronaut-01',
      'brawler-01',
      'mannequin-01',
      'ninja-01',
      'noattack-01',
      'pirate-01',
      'wizard-01',
    ]);
    expect(Object.fromEntries(lib.skipped.map((s) => [s.id, s.reason]))).toEqual({
      'broken-01': 'body.json is unreadable or not valid JSON',
      'knight-01': 'body is not marked ok',
      'nosheet-01': 'no sheet file found',
      'runner-01': 'missing required animations: idle, jump',
      'synthetic-01': 'test body, not for games',
    });
  });

  it('reads name, keywords, outfit, style, animations and sheet paths', () => {
    const lib = libs.full!;
    const pirate = lib.entries.find((e) => e.id === 'pirate-01')!;
    expect(pirate).toMatchObject({
      name: 'Pirate captain',
      keywords: ['pirate', 'captain', 'sailor', 'buccaneer'],
      outfit: expect.stringContaining('long dark red coat'),
      build: 'average build, neutral presentation',
      style: ['coat', 'boots', 'historical'],
      template: 'mannequin-01',
      animations: [...HERO_ANIMATIONS],
      mannequin: false,
      described: true,
    });
    const dir = path.join(lib.dir, 'bodies', 'pirate-01');
    expect(pirate.bodyJson).toBe(path.join(dir, 'body.json'));
    expect(pirate.sheets).toEqual([
      { scale: 1, path: path.join(dir, 'sheet.png') },
      { scale: 2, path: path.join(dir, 'sheet@2x.png') },
    ]);
    expect(pirate.front.map((s) => s.scale)).toEqual([1, 2]);

    const mannequin = lib.entries.find((e) => e.id === 'mannequin-01')!;
    expect(mannequin).toMatchObject({
      name: 'Mannequin',
      keywords: ['mannequin'],
      outfit: null,
      mannequin: true,
      described: false,
    });
    // A body without meta is named from its id but is not a mannequin.
    const legacy = lib.entries.find((e) => e.id === 'noattack-01')!;
    expect(legacy).toMatchObject({ name: 'Noattack', mannequin: false, outfit: null });
    expect(legacy.animations).toEqual(['idle', 'run', 'jump']);
  });

  it('never throws: a missing or empty folder is an empty catalogue', async () => {
    const missing = await loadBodyCatalogue(path.join(tmp, 'does-not-exist'));
    expect(missing.entries).toEqual([]);
    expect(missing.skipped).toEqual([]);
    const empty = await loadBodyCatalogue(path.join(tmp, 'empty'));
    expect(empty.entries).toEqual([]);
  });

  it('agrees with the platformer2 manifest on what a usable body is', async () => {
    expect([...BODY_ANIMATIONS]).toEqual([...HERO_ANIMATIONS]);
    const lib = libs.full!;
    for (const entry of lib.entries) {
      const body = JSON.parse(await readFile(entry.bodyJson, 'utf8'));
      expect(() => heroManifestFromBody(body)).not.toThrow();
    }
    const runner = JSON.parse(
      await readFile(path.join(lib.dir, 'bodies', 'runner-01', 'body.json'), 'utf8'),
    );
    expect(() => heroManifestFromBody(runner)).toThrow(/missing/);
  });
});

describe('words', () => {
  it('handles plurals, -ing, -ed, possessives, spelling and hyphens', () => {
    expect(stem('ninjas')).toBe('ninja');
    expect(stem('stories')).toBe('story');
    expect(stem('running')).toBe('run');
    expect(stem('flooded')).toBe('flood');
    expect(stem('armour')).toBe('armor');
    expect(words("A dragon's sci-fi castles")).toEqual(['dragon', 'scifi', 'castle']);
    expect(words('kung-fu')).toEqual(['kung', 'fu', 'kungfu']);
    expect(sameWord('fight', 'fighter')).toBe(true);
    expect(sameWord('magic', 'magical')).toBe(true);
    expect(sameWord('cat', 'catapult')).toBe(false);
  });
});

describe('chooseBodyByScore', () => {
  const pick = (lib: string, text: string, extra: Partial<HeroBrief> = {}, seed?: string) =>
    chooseBodyByScore(libs[lib]!, brief(text, extra), { seed });

  it.each([
    ['A ninja sneaks through the palace', 'ninja-01'],
    ['Three pirates sail for gold', 'pirate-01'],
    ['An astronaut lost on the moon', 'astronaut-01'],
    ['A young sorcerer learns a spell', 'wizard-01'],
    ['A boxer trains for the big fight', 'brawler-01'],
  ])('picks the named body: %s', (text, id) => {
    const choice = pick('full', text);
    expect(choice.bodyId).toBe(id);
    expect(choice.method).toBe('keywords');
    expect(choice.fit).toBe('good');
    expect(choice.reason).toMatch(/^Chose the .+ because the brief mentions .+\.$/);
  });

  it('uses keywords of bodies it has no theme table for', () => {
    const choice = pick('chef', 'A cook runs a busy kitchen while cooking');
    expect(choice.bodyId).toBe('chef-01');
    expect(choice.method).toBe('keywords');
  });

  it('never chooses a body that is not ok', () => {
    const choice = pick('full', 'A knight in shining armour');
    expect(choice.bodyId).not.toBe('knight-01');
  });

  it('with no named body, picks the nearest look: silhouette, then era, then weapon', () => {
    const choice = pick('full', "A knight in chainmail and a tabard storms a dragon's castle");
    // Plate armour: a sword-carrying long coat from history beats a fantasy robe.
    expect(choice.bodyId).toBe('pirate-01');
    expect(choice.method).toBe('nearest');
    expect(choice.fit).toBe('poor');
    expect(choice.settled).toBe(true);
    expect(choice.reason).toMatch(
      /^Poor fit: .*Pirate captain body \(pirate-01\).*nearest look: the hero suggests plate armour.*this body shows a long coat/,
    );
    expect(pick('full', 'A deep-sea diver in a heavy diving suit').bodyId).toBe('astronaut-01');
    expect(pick('full', 'A firefighter in a turnout coat and helmet').bodyId).toBe(
      'astronaut-01',
    );
    expect(pick('full', 'A detective in a long trench coat over a shirt and trousers').bodyId).toBe(
      'pirate-01',
    );
    for (const text of [
      'A chef in a double-breasted jacket and apron',
      'A gardener in overalls tends tomatoes',
      'A kid on a skateboard in the suburbs',
    ])
      expect(pick('full', text).bodyId, text).toBe('brawler-01');
  });

  it('with nothing in the brief to go on, picks a dressed body in an everyday outfit, unsettled', () => {
    const choice = pick('full', 'A wobbly jelly bounces about');
    expect(choice.bodyId).toBe('brawler-01');
    expect(choice.method).toBe('nearest');
    expect(choice.settled).toBe(false);
    expect(choice.reason).toMatch(/^Poor fit: .*most everyday outfit\.$/);
  });

  it('uses the plain mannequin only when no dressed body is defensible', () => {
    const choice = pick('themed', 'A gardener tends tomatoes');
    expect(choice.bodyId).toBe('mannequin-01');
    expect(choice.method).toBe('mannequin-fallback');
    expect(choice.settled).toBe(false);
    expect(choice.reason).toMatch(/plain mannequin \(mannequin-01\)/);
    // A near look still beats the mannequin.
    expect(pick('themed', 'A knight storms a castle').bodyId).toBe('pirate-01');
    expect(pick('themed', 'A sorceress brews potions').bodyId).toBe('wizard-01');
    // Without a mannequin, a themed body by the defined order, still deterministic.
    const last = pick('themed-only', 'A gardener tends tomatoes');
    expect(last.method).toBe('nearest');
    expect(last.bodyId).toBe(pick('themed-only', 'A gardener tends tomatoes').bodyId);
    // Only mannequins: the mannequin.
    expect(pick('mannequins', 'A pirate captain').method).toBe('mannequin-fallback');
  });

  it('ranks a body lacking an animation the abilities need lower', () => {
    const plain = pick('shooters', 'A ninja on the run');
    expect(plain.bodyId).toBe('ninja-02'); // more animations wins the tie
    const shooting = pick('shooters', 'A ninja on the run', { abilities: ['shoot'] });
    expect(shooting.bodyId).toBe('ninja-02');
    const lacking = shooting.candidates.find((c) => c.bodyId === 'ninja-01')!;
    expect(lacking.missing).toEqual(['shoot', 'run-shoot', 'jump-shoot']);
    expect(lacking.score).toBeLessThan(shooting.candidates[0]!.score);
    // A body that lacks it can still be chosen, and the reason says so.
    const onlyLacking: BodyCatalogue = {
      ...libs.shooters!,
      entries: libs.shooters!.entries.filter((e) => e.id === 'ninja-01'),
    };
    const forced = chooseBodyByScore(onlyLacking, brief('A ninja', { playStyle: 'run and gun' }));
    expect(forced.bodyId).toBe('ninja-01');
    expect(forced.reason).toMatch(/has no shoot, run-shoot and jump-shoot animations/);
  });

  it('breaks exact ties by the stated rule, never by the seed', () => {
    const text = 'A pirate captain hunts treasure';
    for (let i = 0; i < 20; i++) {
      const choice = pick('twins', text, {}, `game-${i}`);
      expect(choice.bodyId).toBe('pirate-01'); // identical bodies: the lowest id
      expect(choice.settled).toBe(true);
      expect(choice.reason).toMatch(/pirate-02 fits equally well; pirate-01 is used by the tie rule/);
    }
    expect(pick('twins', text).bodyId).toBe('pirate-01');
    expect(bodyTieRule).toMatch(/described outfit.*animations.*lowest id/);
    // The seed never overrides a better score.
    for (let i = 0; i < 20; i++)
      expect(pick('full', 'A ninja', {}, `s${i}`).bodyId).toBe('ninja-01');
  });

  it('gives the same body for the same brief, whatever the seed', () => {
    const briefs = [
      'A ninja courier on moonlit rooftops',
      "A knight storms a dragon's castle",
      'A wobbly jelly bounces about',
      'A chef chases runaway ingredients',
    ];
    for (const text of briefs) {
      const first = pick('full', text, {}, 'seed-a');
      for (const seed of ['seed-a', 'seed-b', undefined]) {
        const again = pick('full', text, {}, seed);
        expect(again.bodyId).toBe(first.bodyId);
        expect(again.shortlist).toEqual(first.shortlist);
      }
    }
  });

  it('shortlists the choice and the next nearest dressed bodies', () => {
    const choice = pick('full', "A knight storms a dragon's castle");
    expect(choice.shortlist).toHaveLength(3);
    expect(choice.shortlist![0]).toBe(choice.bodyId);
    expect(choice.shortlist).not.toContain('mannequin-01');
  });

  it('returns the built-in mannequin for an empty catalogue', async () => {
    const empty = await loadBodyCatalogue(path.join(tmp, 'empty'));
    const choice = chooseBodyByScore(empty, brief('A ninja'));
    expect(choice).toMatchObject({ bodyId: null, method: 'builtin', candidates: [] });
    expect(choice.reason).toMatch(/built-in mannequin/);
  });

  it('lists every usable body as a candidate, best first', () => {
    const choice = pick('full', 'A pirate');
    expect(choice.candidates).toHaveLength(libs.full!.entries.length);
    expect(choice.candidates[0]).toMatchObject({ bodyId: 'pirate-01' });
    expect(choice.candidates[0]!.matched).toContain('pirate (name)');
  });
});

describe('chooseBody with a model', () => {
  const lib = () => libs.full!;
  const ninja = brief('A ninja courier on moonlit rooftops');

  it('asks once with the catalogue and the brief, and uses a valid answer', async () => {
    const prompts: string[] = [];
    const scored = chooseBodyByScore(lib(), ninja);
    const second = scored.shortlist![1]!;
    const choice = await chooseBody(lib(), ninja, {
      ask: async (prompt) => {
        prompts.push(prompt);
        return `\`\`\`json\n{"bodyId": "${second}", "reason": "A courier wears street clothes. Extra."}\n\`\`\``;
      },
    });
    expect(prompts).toHaveLength(1);
    expect(prompts[0]).toContain('id: pirate-01; name: Pirate captain');
    expect(prompts[0]).toContain('long dark red coat');
    expect(prompts[0]).toContain('Hero concept: A ninja courier on moonlit rooftops');
    expect(prompts[0]).toContain('"bodyId"');
    expect(prompts[0]).not.toContain('knight-01');
    expect(prompts[0]).toContain(`Choose one of: ${scored.shortlist!.join(', ')}.`);
    expect(prompts[0]).toMatch(/outfit type and silhouette/);
    expect(choice).toMatchObject({
      bodyId: second,
      method: 'model',
      reason: 'A courier wears street clothes.',
      scorer: { bodyId: 'ninja-01', method: 'keywords' },
    });
    expect(choice.candidates[0]!.bodyId).toBe('ninja-01');
  });

  const failures: [string, () => Promise<string>, RegExp][] = [
    ['bad JSON', async () => 'ninja-01 is best', /no JSON object/],
    [
      'a body off the shortlist',
      async () => '{"bodyId": "mannequin-01", "reason": "x"}',
      /not on the shortlist/,
    ],
    ['an unknown id', async () => '{"bodyId": "knight-01", "reason": "x"}', /unknown body/],
    ['a thrown error', () => Promise.reject(new Error('rate limited')), /rate limited/],
    ['a timeout', () => new Promise<string>(() => {}), /no answer within/],
  ];
  it.each(failures)('falls back to the scorer on %s', async (_name, ask, error) => {
    let calls = 0;
    const choice = await chooseBody(lib(), ninja, {
      askTimeoutMs: 30,
      ask: (prompt) => {
        calls++;
        expect(prompt).toBe(
          buildBodyChoicePrompt(lib(), ninja, chooseBodyByScore(lib(), ninja).shortlist),
        );
        return ask();
      },
    });
    expect(calls).toBe(1);
    expect(choice.bodyId).toBe('ninja-01');
    expect(choice.method).toBe('keywords');
    expect(choice.modelError).toMatch(error);
  });

  it('writes its own reason when the model gives none', async () => {
    const choice = await chooseBody(lib(), ninja, { ask: async () => '{"bodyId":"ninja-01"}' });
    expect(choice.method).toBe('model');
    expect(choice.reason).toBe(
      'The model chose the Ninja body (ninja-01) as the best fit for this hero.',
    );
  });

  it('does not ask when the catalogue is empty', async () => {
    let calls = 0;
    const empty = await loadBodyCatalogue(path.join(tmp, 'empty'));
    const choice = await chooseBody(empty, ninja, {
      ask: async () => {
        calls++;
        return '{}';
      },
    });
    expect(calls).toBe(0);
    expect(choice).toMatchObject({ bodyId: null, method: 'builtin' });
  });

  it('makes at most one call, and a varying model never leaves the shortlist', async () => {
    const jelly = brief('A wobbly jelly bounces about');
    const scored = chooseBodyByScore(lib(), jelly, { seed: 's' });
    const answers = lib().entries.map((e) => e.id);
    let calls = 0;
    for (const id of answers) {
      const before = calls;
      const choice = await chooseBody(lib(), jelly, {
        seed: 's',
        ask: async () => {
          calls++;
          return JSON.stringify({ bodyId: id, reason: 'Because.' });
        },
      });
      expect(calls - before).toBe(1);
      expect(scored.shortlist).toContain(choice.bodyId);
      expect(choice.bodyId).toBe(scored.shortlist!.includes(id) ? id : scored.bodyId);
    }
  });

  it('without ask, gives the scorer result', async () => {
    const choice = await chooseBody(lib(), ninja, { seed: 'x' });
    expect(choice.bodyId).toBe('ninja-01');
    expect(choice.scorer.bodyId).toBe('ninja-01');
    expect(choice.modelError).toBeUndefined();
  });
});

describe('describeBodyForArt', () => {
  it('gives one outfit sentence, or null for a plain mannequin', () => {
    const pirate = libs.full!.entries.find((e) => e.id === 'pirate-01')!;
    expect(describeBodyForArt(pirate)).toBe(
      'The hero is dressed as a pirate captain in a long dark red coat with gold buttons and tall brown boots.',
    );
    const mannequin = libs.full!.entries.find((e) => e.id === 'mannequin-01')!;
    expect(describeBodyForArt(mannequin)).toBeNull();
    expect(describeBodyForArt({ outfit: '  a chef in white.  ' } as BodyEntry)).toBe(
      'The hero is dressed as a chef in white.',
    );
  });
});

// ---------------------------------------------------------------------------
// The real library, when this machine has it (git-ignored; CI skips this).

const REPO = path.resolve(__dirname, '../../..');
const LIBRARY = path.join(REPO, 'data/experiments/body-library');
const BRIEFS = path.join(REPO, 'data/experiments/runs/platformer-v2-gen/bar/briefs.json');
const hasLibrary = existsSync(path.join(LIBRARY, 'bodies'));

describe.skipIf(!hasLibrary)('the real body library', () => {
  let lib: BodyCatalogue;
  beforeAll(async () => {
    lib = await loadBodyCatalogue(LIBRARY);
  });

  it('excludes knight-01 and offers only bodies the manifest accepts', async () => {
    expect(lib.entries.length).toBeGreaterThan(0);
    expect(lib.entries.map((e) => e.id)).not.toContain('knight-01');
    expect(lib.skipped.map((s) => s.id)).toContain('knight-01');
    for (const entry of lib.entries) {
      const body = JSON.parse(await readFile(entry.bodyJson, 'utf8'));
      expect(() => heroManifestFromBody(body), entry.id).not.toThrow();
    }
  });

  it.each([
    ['A ninja courier races across moonlit rooftops.', /^ninja-/],
    ['A pirate captain hunts a lost treasure.', /^pirate-/],
    ['An astronaut explores an abandoned moon base.', /^astronaut-/],
    ['A young wizard climbs a tower of floating books.', /^wizard-/],
    ['A boxer fights through a neon city.', /^brawler-/],
    ['A street brawler cleans up the docks.', /^brawler-/],
  ])('picks the obvious body for: %s', (text, id) => {
    const first = chooseBodyByScore(lib, brief(text), { seed: 'real' });
    expect(first.bodyId).toMatch(id);
    expect(first.method).toBe('keywords');
    expect(chooseBodyByScore(lib, brief(text), { seed: 'real' }).bodyId).toBe(first.bodyId);
  });

  it.skipIf(!existsSync(BRIEFS))('gives every bar brief a body and a reason', () => {
    const briefs: string[] = JSON.parse(readFileSync(BRIEFS, 'utf8'));
    const rows = briefs.map((text) => {
      const choice = chooseBodyByScore(lib, brief(text));
      expect(choice.bodyId).toBeTruthy();
      expect(choice.reason).toMatch(/^[A-Z].*\.$/);
      expect(choice.bodyId).not.toBe('knight-01');
      return { brief: text, body: choice.bodyId, method: choice.method, reason: choice.reason };
    });
    console.log(
      [
        'brief -> body [method]: reason',
        ...rows.map((r) => `${r.brief}\n  -> ${r.body} [${r.method}]: ${r.reason}`),
      ].join('\n'),
    );
  });
});
