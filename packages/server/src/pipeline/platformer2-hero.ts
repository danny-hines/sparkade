// The platformer2 hero, start to finish: choose a library body for the game's
// hero, draw the player's head on it with a character pipeline, and fall back
// to a defined hero whenever that does not work. Nothing here reads the
// network, the database or the job: the caller injects the paid calls (one
// text call, image edits, face segmentations) and stores what comes back. The
// generation runner (runner.ts) and scripts/platformer2-hero-lab.mts both use
// it.
//
//   const pick = await choosePlatformer2Body(brief, options, deps);   // right after design
//   const hero = await makePlatformer2Hero(pick, head, kit, options, deps);
//   await workspace.storePlatformer2Hero('platformer2', hero);
//
// Fallbacks, in order (each recorded in `hero.record`):
//   - no library folder, an empty catalogue or any error choosing -> the
//     built-in plain mannequin (`outcome: 'builtin-plain'`);
//   - the head step throws, times out, or returns a sheet with a missing or
//     magenta head (a few such frames carry a neighbour's head instead, at no
//     cost, and the hero stays generated: `borrowedHeads`) -> the chosen body
//     with a plain, featureless head painted locally (`outcome: 'plain-head'`);
//   - even that fails -> the built-in plain mannequin.
// A hero is therefore always returned; this module never fails a game.
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import sharp from 'sharp';
import { PipelineSuspended } from './durable';
import {
  BUILTIN_PLAIN_HERO,
  HERO_ANIMATIONS,
  heroAnimationSpec,
  type HeroAnimation,
  type HeroManifest,
} from '@sparkade/archetypes';
import {
  PLATFORMER_ACTION_ASSET_ROLES,
  platformerMechanics,
  type GeneratedGameAssetRole,
  type PlatformerAbility,
  type PlatformerMechanics,
  type PlatformerPlayStyle,
  type Platformer2HeadReferenceCrop as HeadReferenceCrop,
  type Platformer2HeroRecord,
} from '@sparkade/shared';
import {
  chooseBody,
  chooseBodyByScore,
  describeBodyForArt,
  loadBodyCatalogue,
  neededAnimations,
  poseTemplateBody,
  REQUIRED_BODY_ANIMATIONS,
  type BodyChoice,
  type BodyEntry,
  type HeroBrief,
} from '../assets/body-library';
import {
  CHARACTER_SHEET_LABEL,
  CHARACTER_SHEET_SIZE,
  DEFAULT_CHARACTER_PIPELINE,
  characterPipeline,
  characterSheetPrompt,
  characterSheetReference,
  repaintOutfitWords,
  sheetRepaintReferenceWords,
  mockFaceSegment,
  mockHeadEdit,
  type BoardReport,
  type CharacterBodyInput,
  type CharacterPipelineDeps,
  type CharacterResult,
  type FaceMask,
  type FaceSegmentFn,
  type HeadReference,
  type HeroStyle,
  type ImageEditFn,
} from '../assets/character-pipelines/index';
import { bustFrom } from '../assets/sheet-avatar';

/** Today's generated platformer player art: never part of a platformer2
 * game (its hero is the library body's sheet). */
export const PLATFORMER_PLAYER_ROLES: readonly GeneratedGameAssetRole[] = [
  'platformerIdle',
  'platformerSideIdle',
  'platformerWalk1',
  'platformerWalk2',
  'platformerJump',
  'platformerRunMid1',
  'platformerRunMid2',
  ...Object.values(PLATFORMER_ACTION_ASSET_ROLES),
];

/** Usage stage of the one body-choice text call. */
export const HERO_BODY_STAGE = 'hero-body';
/** How long the head step may take before the plain-head fallback is used. */
export const PLATFORMER2_HEAD_TIMEOUT_MS = 6 * 60_000;
/** From the head step's start, after this no board is tried again: a board
 * still retrying keeps its best attempt so far (a retry still out is not
 * waited for). A best attempt with a missing head or magenta left makes the
 * step's sheet unusable, so the plain-head fallback is used instead. Leaves
 * room for the first try of boards 2-5 and the sheets inside 90 s. */
export const PLATFORMER2_HEAD_DEADLINE_MS = 70_000;
/** The same limit for a hero redrawn whole from a model sheet
 * (`sheet-repaint`), counted from before the sheet's own call. Alone, the
 * sheet, the first board and the other four take about a minute; inside a
 * whole generation, beside the game's other image calls, three live games
 * had those first tries back 65 to 105 s in, and at 90 s none of the retries
 * their boards wanted was made (a board redrawn as three rows of figures, a
 * jump drawn half as large again). The rest of a game's art was still being
 * made 115 to 145 s into those jobs, so retries up to here seldom make the
 * player wait longer. */
export const PLATFORMER2_SHEET_DEADLINE_MS = 150_000;
/** The limit a cloud job's hero is given: none in practice (three weeks).
 * Its passes answer from saved steps at once and may wait any while between
 * passes, so a clock would decide differently from one pass to the next; the
 * step's call budgets bound its retries instead. */
export const DURABLE_HERO_DEADLINE_MS = 2_000_000_000;
/** Image-queue slots of the hero's own (runner.ts `withImageCallSlot`):
 * enough for boards 2-5 and their face segmentations at once. */
export const HERO_IMAGE_SLOTS = 4;
/** promptVersion recorded on the stored hero entries, by outcome. v2: the
 * head step's prompt wording, head finishing (head-finish.ts), relative body
 * fit, call budget and tiled face segmentation; the plain head is finished
 * the same way. v3 (generated): with a photo, likeness words measured from it
 * in the prompt and the tone check (`photoLikeness`). v4 (generated): with a
 * key-art picture, the head cut from on top of the body's outfit and the
 * picture-only words; photo heroes are unchanged from v3, but the label is
 * per outcome, so it covers both. */
export const PLATFORMER2_HERO_PROMPT_VERSIONS = {
  generated: 'platformer2-hero-generated-v4',
  /** A generated hero redrawn whole from a model sheet (`sheet-repaint`). */
  repainted: 'platformer2-hero-sheet-repaint-v3',
  'plain-head': 'platformer2-hero-plain-head-v2',
  'builtin-plain': 'platformer2-hero-builtin-plain-v1',
} as const;

/** The promptVersion of a hero redrawn whole from a model sheet: the plain
 * label for the pixel style with the board alone, as before; a style other
 * than `pixel` and reference pictures sent with each board are both part of
 * what was asked, so each adds its mark. */
export function repaintedHeroPromptVersion(style: HeroStyle = 'pixel', references = false): string {
  return (
    PLATFORMER2_HERO_PROMPT_VERSIONS.repainted +
    (style === 'pixel' ? '' : `+${style}`) +
    (references ? '+references' : '')
  );
}
/** Most paid calls the hero's own work makes: the body-choice text call when
 * one is made, and the head step's image edits and face segmentations. The
 * head step gets what the body choice left (`budget`); its first tries (five
 * edits and, tiled, two segmentations) always fit. */
export const PLATFORMER2_HERO_CALL_BUDGET = 10;
/** A hero redrawn whole from a model sheet (`sheet-repaint`) makes at most
 * this many image calls: the sheet, the five boards' first tries and two
 * retries. */
export const PLATFORMER2_SHEET_IMAGE_BUDGET = 8;
/** Its paid calls in all: those images and the face segmentations they need
 * (the first board's, the other boards' in one tiled call, and one for each
 * round of retries). A body-choice text call is never made for it. */
export const PLATFORMER2_SHEET_CALL_BUDGET = 12;
/** The stored hero record; the head step's retries and borrowed heads are
 * always written (`meta.platformer2Hero.retries`, `.borrowedHeads`). */
export type Platformer2HeroRecordWithRetries = Platformer2HeroRecord &
  Required<Pick<Platformer2HeroRecord, 'retries' | 'borrowedHeads'>>;
/** Mock-mode test hook: `head` makes the head step fail (plain-head fallback),
 * `all` also makes the plain head fail (built-in mannequin), and `first-try`
 * blanks three frames of the second board's first try, so that board wants
 * one retry (the hero is usable with or without it). */
export type MockHeroFail = 'head' | 'all' | 'first-try';
const WEBSITE_REASON =
  'a platformer2 game made by a local server stays on its cabinet: only cloud generation publishes one';
const CLOUD_WEBSITE_REASON = 'made by cloud generation, whose host publishes the game';

export interface Platformer2HeroOptions {
  /** Player body library folder, or null for none (built-in mannequin). */
  library: string | null;
  /** The job runs as cloud passes: its host publishes the finished game. */
  cloud?: boolean;
  /** Character pipeline id (`head-edit`, ...). */
  pipelineId: string;
  /** Image model id, recorded in the head step's character.json. */
  model: string;
  /** Tie-break seed for the body choice (the job id). */
  seed: string;
  /** Mock mode: the forced-failure hook is honoured only here. */
  mock: boolean;
  mockFail?: MockHeroFail | null;
  /** Use this library body instead of choosing (lab use). */
  forceBodyId?: string;
  timeoutMs?: number;
  /** See PLATFORMER2_HEAD_DEADLINE_MS (the default). */
  deadlineMs?: number;
  /** Tries per board (the pipeline's own default when absent). */
  tries?: number;
  /** See PLATFORMER2_HERO_CALL_BUDGET (the default); Infinity for no limit. */
  callBudget?: number;
  /** How a hero redrawn whole is rendered (`platformer2.heroStyle`). Default
   * `pixel`. */
  style?: HeroStyle;
  /** The image model takes further pictures with the one it edits: a hero
   * redrawn whole sends each board with its full model sheet, and the
   * player's photo when there is one (`ImageEditRequest.references`). */
  references?: boolean;
}

export interface Platformer2HeroDeps {
  /** One cheap text call, answer as text. Absent: the deterministic scorer decides. */
  ask?: (prompt: string) => Promise<string>;
  edit: ImageEditFn;
  segment: FaceSegmentFn;
  /** The hero's own paid calls so far (count and cost), read for the record. */
  usage?: () => { paidCalls: number; costUsd: number | null };
  onBoard?: (board: BoardReport) => void;
  /** Called with the hero's model sheet when one is drawn (`sheet-repaint`). */
  onSheet?: (sheet: Buffer) => void;
  /** Called with `Platformer2Hero.bust` as soon as that sheet is drawn, long
   * before the hero is made. */
  onBust?: (bust: Buffer | null) => void;
  /** Where a cloud job keeps the step's own work (`CharacterPipelineDeps.keep`). */
  keep?: CharacterPipelineDeps['keep'];
}

/** What the design says about the hero, for the body choice and the animation plan. */
export interface HeroKit {
  /** The design's hero concept: the outfit a hero redrawn whole is given. */
  heroConcept?: string;
  playStyle?: PlatformerPlayStyle;
  mechanics?: Partial<PlatformerMechanics>;
  abilityLoadout?: readonly Pick<PlatformerAbility, 'kind'>[];
}

export interface HeroBodyPick {
  library: string | null;
  /** The chosen body, or null for the built-in plain mannequin. */
  entry: BodyEntry | null;
  choice: BodyChoice;
  /** Why the built-in mannequin is used, when it is. */
  builtinReason: string | null;
  /** The outfit sentence for key art, portraits and story scenes (null: none). */
  artDescription: string | null;
  /** Whether the body-choice text call was made, and why (see `bodyAskNeed`). */
  ask: { asked: boolean; reason: string };
  startedAt: string;
  /** When the choice was made. */
  chosenAt: string;
}

export interface Platformer2Hero {
  manifest: unknown;
  sheets: Map<number, Buffer>;
  promptVersion: string;
  record: Platformer2HeroRecordWithRetries;
  /** The player's head and shoulders (PNG, square), cut from the model sheet
   * drawn from their photo; null without a photo or such a sheet. */
  bust: Buffer | null;
  /** The head step's result when it ran (boards, frames), for inspection. */
  result: CharacterResult | null;
}

// ---------------------------------------------------------------------------
// Animations

/** The hero animations a platformer with this kit plays: idle, run and jump
 * always; attack for melee; the three shot poses for a blaster or a projectile
 * pickup. Wall jumps, double jumps and shields play the jump/idle/run cycle. */
export function neededHeroAnimations(kit: HeroKit): HeroAnimation[] {
  const { combat } = platformerMechanics({
    playStyle: kit.playStyle,
    mechanics: kit.mechanics as PlatformerMechanics | undefined,
  });
  const needs = new Set<HeroAnimation>(REQUIRED_BODY_ANIMATIONS);
  if (combat === 'melee') needs.add('attack');
  if (combat === 'blaster' || kit.abilityLoadout?.some((a) => a.kind === 'projectile'))
    for (const name of ['shoot', 'run-shoot', 'jump-shoot'] as const) needs.add(name);
  return HERO_ANIMATIONS.filter((name) => needs.has(name));
}

/** For each needed animation the hero lacks, what the runtime plays instead
 * (`heroAnimationSpec`'s fallback). Every needed animation resolves to one the
 * hero has, since idle, run and jump are required of every body. */
export function heroAnimationPlan(
  needed: readonly HeroAnimation[],
  available: readonly string[],
): Platformer2HeroRecord['animations'] {
  const manifest = {
    animations: Object.fromEntries(available.map((name) => [name, {}])),
  } as unknown as HeroManifest;
  const fallbacks: Record<string, string> = {};
  for (const name of needed)
    if (!available.includes(name)) fallbacks[name] = heroAnimationSpec(manifest, name).name;
  return { available: [...available], needed: [...needed], fallbacks };
}

// ---------------------------------------------------------------------------
// Body choice

/** The body-choice brief from the player's prompt and the design. The
 * abilities name the animations the kit needs, so bodies lacking them rank lower. */
export function heroBrief(prompt: string, heroConcept: string, kit: HeroKit): HeroBrief {
  const needs = neededHeroAnimations(kit).filter((n) => !REQUIRED_BODY_ANIMATIONS.includes(n));
  return {
    prompt,
    heroConcept,
    ...(kit.playStyle ? { playStyle: kit.playStyle } : {}),
    abilities: [...new Set([...(kit.abilityLoadout?.map((a) => a.kind) ?? []), ...needs])],
  };
}

const builtinChoice = (reason: string): BodyChoice => ({
  bodyId: null,
  reason,
  method: 'builtin',
  fit: 'poor',
  candidates: [],
  scorer: { bodyId: null, method: 'builtin', reason },
});

/** Why the body-choice text call is worth making for the scorer's choice, or
 * null when it is not. The scorer's choice is kept, with no call, whenever it
 * rests on the brief: a body the brief names (fit `good`; a tie between equally
 * named bodies follows `bodyTieRule`, never the seed), or, on a poor fit, the
 * nearest look or a related theme (`settled`). Only a poor fit the scorer could
 * settle by fallback order alone is worth one call, and its answer is then
 * accepted only among the scorer's shortlist. So the same brief and seed give
 * the same body without any call in every case but that one. */
export function bodyAskNeed(
  scored: Pick<BodyChoice, 'method' | 'fit' | 'candidates' | 'settled'>,
): string | null {
  if (scored.method === 'builtin') return null;
  if (scored.fit === 'good' || scored.settled) return null;
  return 'the scorer found nothing in the brief that points to a body (poor fit)';
}

/** Choose the game's body. Never throws: no folder, an empty catalogue or any
 * error gives the built-in plain mannequin, with the reason. The text call
 * (`deps.ask`) is made only when `bodyAskNeed` says the scorer needs it. */
export async function choosePlatformer2Body(
  brief: HeroBrief,
  options: Pick<Platformer2HeroOptions, 'library' | 'seed' | 'forceBodyId'> &
    Partial<Pick<Platformer2HeroOptions, 'pipelineId'>>,
  deps: Pick<Platformer2HeroDeps, 'ask'> = {},
): Promise<HeroBodyPick> {
  const startedAt = new Date().toISOString();
  const notAsked = (reason: string) => ({ asked: false, reason });
  const builtin = (
    reason: string,
    ask = notAsked('there is no library body to choose'),
  ): HeroBodyPick => ({
    library: options.library,
    entry: null,
    choice: builtinChoice(reason),
    builtinReason: reason,
    artDescription: null,
    ask,
    startedAt,
    chosenAt: new Date().toISOString(),
  });
  if (!options.library)
    return builtin('No player body library is configured, so the built-in mannequin is used.');
  try {
    const catalogue = await loadBodyCatalogue(options.library);
    if (options.forceBodyId) {
      const entry = catalogue.entries.find((e) => e.id === options.forceBodyId);
      if (!entry) throw new Error(`body "${options.forceBodyId}" is not a usable library body`);
      return {
        library: options.library,
        entry,
        choice: {
          bodyId: entry.id,
          reason: `The ${entry.name} body (${entry.id}) was asked for.`,
          method: 'keywords',
          fit: 'good',
          candidates: [],
          scorer: { bodyId: entry.id, method: 'keywords', reason: 'forced' },
        },
        builtinReason: null,
        artDescription: describeBodyForArt(entry),
        ask: notAsked('the body was asked for'),
        startedAt,
        chosenAt: new Date().toISOString(),
      };
    }
    // A hero redrawn whole takes its outfit from the design, not from a
    // body: the body is only the pose template, always a plain mannequin.
    if (options.pipelineId && characterPipeline(options.pipelineId).needs === 'character-sheet') {
      const entry = poseTemplateBody(catalogue, neededAnimations(brief));
      if (!entry)
        return builtin(
          `The ${options.pipelineId} pipeline needs a plain mannequin body in the library and found none, so the built-in mannequin is used.`,
        );
      const reason = `The hero is redrawn whole from a character sheet, so the plain ${entry.id} body is the pose template.`;
      return {
        library: options.library,
        entry,
        choice: {
          bodyId: entry.id,
          reason,
          method: 'pose-template',
          fit: 'good',
          candidates: [],
          scorer: { bodyId: entry.id, method: 'pose-template', reason },
        },
        builtinReason: null,
        artDescription: null,
        ask: notAsked('the body is only a pose template, so there is nothing to choose'),
        startedAt,
        chosenAt: new Date().toISOString(),
      };
    }
    const scored = chooseBodyByScore(catalogue, brief, { seed: options.seed });
    const need = bodyAskNeed(scored);
    const asked = !!(need && deps.ask);
    const ask = asked
      ? { asked: true, reason: need! }
      : notAsked(
          need
            ? `${need}, but no text call is available`
            : scored.fit === 'good'
              ? 'the keyword scorer found a body the brief names (good fit)'
              : 'the scorer chose the nearest body from the brief itself (poor fit, but settled without a call)',
        );
    const choice = await chooseBody(catalogue, brief, {
      seed: options.seed,
      ...(asked ? { ask: deps.ask! } : {}),
    });
    const entry = catalogue.entries.find((e) => e.id === choice.bodyId) ?? null;
    if (!entry) return { ...builtin(choice.reason, ask), choice };
    return {
      library: options.library,
      entry,
      choice,
      builtinReason: null,
      artDescription: describeBodyForArt(entry),
      ask,
      startedAt,
      chosenAt: new Date().toISOString(),
    };
  } catch (error) {
    return builtin(
      `The body library could not be read (${error instanceof Error ? error.message : String(error)}), so the built-in mannequin is used.`,
    );
  }
}

// ---------------------------------------------------------------------------
// Head step and fallbacks

/** A library body as the character pipeline's input (sheet layers by scale). */
export async function bodyInput(entry: BodyEntry): Promise<CharacterBodyInput> {
  const layers: NonNullable<CharacterBodyInput['layers']> = {};
  for (const sheet of entry.sheets) {
    if (sheet.scale !== 1 && sheet.scale !== 2) continue;
    const front = entry.front.find((f) => f.scale === sheet.scale);
    layers[sheet.scale] = {
      sheet: await readFile(sheet.path),
      ...(front ? { front: await readFile(front.path) } : {}),
    };
  }
  const json = JSON.parse(await readFile(entry.bodyJson, 'utf8')) as {
    animations?: Record<string, { frames?: { sourceFrame?: number; head?: unknown }[] }>;
  };
  // The body's own source frames, when it has every one its sheet lists.
  const frames = new Map<string, Buffer>();
  let complete = !!entry.frames;
  if (entry.frames)
    for (const [animation, { frames: columns = [] }] of Object.entries(json.animations ?? {}))
      for (const column of columns) {
        const key = `${animation}-${column.sourceFrame}`;
        if (!complete || !column.head || frames.has(key)) continue;
        try {
          frames.set(key, await readFile(path.join(entry.frames, `${key}.png`)));
        } catch {
          complete = false;
        }
      }
  return {
    json,
    id: entry.id,
    layers,
    ...(complete && frames.size
      ? {
          sourceFrame: (animation: string, source: number) => frames.get(`${animation}-${source}`)!,
        }
      : {}),
  };
}

/** The mock edit/segment with the forced-failure hook applied. */
export function mockHeroCalls(fail: MockHeroFail | null | undefined): {
  edit: ImageEditFn;
  segment: FaceSegmentFn;
} {
  return {
    edit: async (request) => {
      if (fail === 'all') throw new Error('forced head-step failure (SPARKADE_MOCK_HERO_FAIL=all)');
      // `head`: the model "returns" the board untouched, so every ball stays magenta.
      if (fail === 'head')
        return sharp(request.image)
          .resize(request.width, request.height, { fit: 'fill' })
          .png()
          .toBuffer();
      const png = await mockHeadEdit(request);
      if (fail !== 'first-try' || request.board !== 1 || request.attempt !== 0) return png;
      // Board layout (engine.ts): a 256 px panel, then four cells of 320 x 512 a row.
      const { data } = await sharp(png).removeAlpha().raw().toBuffer({ resolveWithObject: true });
      const background = {
        r: data[data.length - 3]!,
        g: data[data.length - 2]!,
        b: data[data.length - 1]!,
      };
      return sharp(png)
        .composite(
          [0, 3, 6].map((cell) => ({
            input: { create: { width: 320, height: 512, channels: 3 as const, background } },
            left: 256 + (cell % 4) * 320,
            top: Math.floor(cell / 4) * 512,
          })),
        )
        .png()
        .toBuffer();
    },
    segment: mockFaceSegment,
  };
}

/** The built-in plain mannequin (scale-1 sheet and its manifest). */
export function builtinPlainHero(): { manifest: unknown; sheets: Map<number, Buffer> } {
  const [, base64] = BUILTIN_PLAIN_HERO.sheetDataUrl.split(',');
  return {
    manifest: BUILTIN_PLAIN_HERO.manifest,
    sheets: new Map([[1, Buffer.from(base64!, 'base64')]]),
  };
}

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(
      () => reject(new Error(`the head step took longer than ${Math.round(ms / 1000)} s`)),
      ms,
    );
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

/** The head step's paid calls with its time limit applied from the caller's
 * side (the step itself has no deadline). Until `ms` after this is made the
 * calls pass straight through. A retry (attempt 1 and up) that could not
 * answer before then (it would take longer than the slowest edit so far) is
 * not made: it is answered with the board's last answer, and a retry still
 * out when the limit passes is answered the same way rather than waited for. A
 * repeated answer scores exactly what it scored before, so the step keeps the
 * best attempt it already had. Its face segmentation is the same image's
 * earlier answer (no call); any image already segmented is answered from
 * memory. First tries are always made. A retry asked for before any other
 * board's first try (the first board's, which the others wait for) is made
 * only when one more edit as slow as the slowest would still answer before
 * the limit after it. */
export function headDeadline(
  deps: Pick<Platformer2HeroDeps, 'edit' | 'segment'>,
  ms: number,
  /** How long a retry is expected to take: the slowest edit so far, or the
   * usual one (the median). The usual one lets a retry start after one edit
   * that hung at the provider (60 to 78 s, against 12 to 16 s for the rest,
   * twice in five live heroes); a retry that guess gets wrong is paid for
   * and left behind at the limit. */
  expect: 'slowest' | 'usual' = 'slowest',
): { edit: ImageEditFn; segment: FaceSegmentFn; cut: ReadonlySet<string>; stop: () => void } {
  const until = Date.now() + ms;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const reached = new Promise<null>((resolve) => {
    timer = setTimeout(() => resolve(null), Math.max(0, ms));
  });
  const cut = new Set<string>();
  const last = new Map<number, Buffer>();
  const faces = new Map<string, readonly FaceMask[] | null>();
  const imageKey = (image: Buffer) => createHash('sha256').update(image).digest('hex');
  /** The slowest edit answered so far: a retry is only started when one that
   * slow would still answer before the limit (otherwise it is paid for and
   * left behind). */
  const took: number[] = [];
  const expected = () => {
    if (!took.length) return 0;
    const sorted = [...took].sort((a, b) => a - b);
    return expect === 'usual' ? sorted[sorted.length >> 1]! : sorted[sorted.length - 1]!;
  };
  const timed = async (request: Parameters<ImageEditFn>[0]) => {
    const started = Date.now();
    const png = await deps.edit(request);
    took.push(Date.now() - started);
    return png;
  };
  /** Boards whose first try has been asked for. */
  const begun = new Set<number>();
  const edit: ImageEditFn = async (request) => {
    const previous = last.get(request.board);
    if (request.attempt === 0) begun.add(request.board);
    if (request.attempt > 0 && previous) {
      let answer: { png: Buffer } | null = null;
      // A retry made before any other board's first try (the first board's,
      // whose heads the others copy) holds those first tries back: it is
      // made only when they could still answer before the limit after it.
      const early = begun.size === 1 && begun.has(request.board);
      if (Date.now() + expected() * (early ? 2 : 1) < until) {
        const call = timed(request).then((png) => ({ png }));
        void call.catch(() => {}); // a retry left behind may still fail
        answer = await Promise.race([call, reached]);
      }
      if (!answer) {
        cut.add(request.label);
        return previous;
      }
      last.set(request.board, answer.png);
      return answer.png;
    }
    const png = await timed(request);
    last.set(request.board, png);
    return png;
  };
  const segment: FaceSegmentFn = async (request) => {
    const key = imageKey(request.image);
    if (faces.has(key)) return faces.get(key)!;
    if (cut.has(request.label.replace(/\/face$/, ''))) return null;
    try {
      const masks = await deps.segment(request);
      faces.set(key, masks);
      return masks;
    } catch (error) {
      // Kept as "no answer", which is how the step treats a failed call.
      faces.set(key, null);
      throw error;
    }
  };
  return { edit, segment, cut, stop: () => clearTimeout(timer) };
}

/** The hero's paid calls answered from the answers there are by now, by the keys
 * they are kept under. Another try of a board that is still out is answered with
 * the board's last one, as past the time limit (`headDeadline`). Anything else
 * that is out means there is no hero yet: `whole` then says no. */
export function triesSoFar(
  answers: ReadonlyMap<string, Buffer | readonly FaceMask[]>,
  editKey: (request: Parameters<ImageEditFn>[0]) => string,
  faceKey: (request: Parameters<FaceSegmentFn>[0]) => string,
): { calls: Pick<Platformer2HeroDeps, 'edit' | 'segment'>; whole: () => boolean } {
  let whole = true;
  const last = new Map<number, Buffer>();
  const out = (): never => {
    whole = false;
    throw new PipelineSuspended();
  };
  return {
    calls: {
      edit: async (request) => {
        const png =
          (answers.get(editKey(request)) as Buffer | undefined) ??
          (request.attempt > 0 ? last.get(request.board) : undefined) ??
          out();
        last.set(request.board, png);
        return png;
      },
      segment: async (request) =>
        (answers.get(faceKey(request)) as readonly FaceMask[] | undefined) ?? out(),
    },
    whole: () => whole,
  };
}

/** The first few reasons, and how many more there are. */
const summary = (reasons: readonly string[]) =>
  reasons.length > 3
    ? `${reasons.slice(0, 3).join('; ')} (and ${reasons.length - 3} more)`
    : reasons.join('; ');
const message = (error: unknown) =>
  (error instanceof Error ? error.message : String(error)).slice(0, 300);
const sheetMap = (sheets: { scale: number; png: Buffer }[]) =>
  new Map(sheets.map((s) => [s.scale, s.png] as const));

/** Draw the hero: the head step on the chosen body, else a defined fallback.
 * `head` is the player's photo or the key art; never throws. */
export async function makePlatformer2Hero(
  pick: HeroBodyPick,
  head: HeadReference | null,
  kit: HeroKit,
  options: Platformer2HeroOptions,
  deps: Platformer2HeroDeps,
): Promise<Platformer2Hero> {
  const headStartedAt = new Date().toISOString();
  const needed = neededHeroAnimations(kit);
  const failMode = options.mock ? (options.mockFail ?? null) : null;
  /** Retries the time limit answered with the board's last attempt (not made). */
  let cut: ReadonlySet<string> = new Set();
  /** How a key-art reference was cut (null for a photo). */
  let referenceCrop: HeadReferenceCrop | null = null;
  /** Views found on the model sheet, when one was drawn (`sheet-repaint`). */
  let sheetViews: number | null = null;
  let bust: Buffer | null = null;
  const record = (
    outcome: Platformer2HeroRecord['outcome'],
    fallbackReason: string | null,
    available: readonly string[],
    result: CharacterResult | null,
  ): Platformer2HeroRecordWithRetries => {
    const usage = deps.usage?.() ?? { paidCalls: 0, costUsd: 0 };
    return {
      pipeline: options.pipelineId,
      body: {
        id: pick.entry?.id ?? null,
        name: pick.entry?.name ?? null,
        reason: pick.choice.reason,
        method: pick.choice.method,
        fit: pick.choice.fit,
        candidates: pick.choice.candidates.map(({ bodyId, score, missing }) => ({
          bodyId,
          score,
          missing: [...missing],
        })),
        library: pick.library,
        ...(pick.choice.modelError ? { modelError: pick.choice.modelError } : {}),
        ask: { ...pick.ask },
      },
      artDescription: pick.artDescription,
      headReference: result ? (head?.kind ?? null) : null,
      ...(referenceCrop ? { headReferenceCrop: referenceCrop } : {}),
      ...(sheetViews !== null ? { characterSheet: { views: sheetViews } } : {}),
      boards: (result?.boards ?? []).map((b) => ({
        label: b.label,
        tries: b.attempts.filter((a) => !cut.has(a.label)).length || b.tries,
        chosen: b.chosen,
      })),
      // What the finished hero shows: a generated hero's frame that borrowed
      // a head no longer shows its own missing or magenta one (it is listed
      // in borrowedHeads); with a fallback the head step's faults all stand.
      flaggedFrames: (result?.frames ?? [])
        .map((f) => {
          const repaired = outcome === 'generated' && !!f.borrowedFrom;
          const faults = repaired
            ? f.faults.filter((x) => x !== 'no head drawn' && x !== 'magenta left')
            : [
                ...new Set([
                  ...f.faults,
                  ...(f.noHead && !f.faults.some((x) => /head/.test(x)) ? ['no head'] : []),
                  ...(f.magenta && !f.faults.some((x) => /magenta/.test(x)) ? ['magenta'] : []),
                ]),
              ];
          return { animation: f.animation, sourceFrame: f.sourceFrame, faults };
        })
        .filter((f) => f.faults.length),
      borrowedHeads: outcome === 'generated' ? [...(result?.borrowedHeads ?? [])] : [],
      reasons: [
        ...(result ? result.reasons : []),
        ...(cut.size
          ? [
              `time limit: ${[...new Set([...cut].map((label) => label.replace(/\/try-\d+$/, '')))].join(', ')} kept the best attempt so far (${cut.size} retr${cut.size === 1 ? 'y' : 'ies'} not made)`,
            ]
          : []),
        ...(result?.retries.skippedForBudget
          ? [
              `call budget: ${result.retries.skippedForBudget} retr${result.retries.skippedForBudget === 1 ? 'y' : 'ies'} not made; those boards kept their best attempt`,
            ]
          : []),
      ],
      outcome,
      fallback: { used: outcome !== 'generated', reason: fallbackReason },
      animations: heroAnimationPlan(needed, available),
      startedAt: pick.startedAt,
      bodyChosenAt: pick.chosenAt,
      headStartedAt,
      finishedAt: new Date().toISOString(),
      paidCalls: usage.paidCalls,
      costUsd: usage.costUsd,
      website: options.cloud
        ? { published: true, reason: CLOUD_WEBSITE_REASON }
        : { published: false, reason: WEBSITE_REASON },
      // Retries the time limit answered with the board's last attempt were
      // sent to the step's edit but never made.
      retries: {
        wanted: result?.retries.wanted ?? 0,
        made: Math.max(0, (result?.retries.made ?? 0) - cut.size),
        skippedForBudget: result?.retries.skippedForBudget ?? 0,
        skippedForTime: cut.size,
      },
    };
  };
  const builtinAnimations = Object.keys(
    (BUILTIN_PLAIN_HERO.manifest as { animations: Record<string, unknown> }).animations,
  );
  const builtin = (reason: string, result: CharacterResult | null = null): Platformer2Hero => ({
    ...builtinPlainHero(),
    promptVersion: PLATFORMER2_HERO_PROMPT_VERSIONS['builtin-plain'],
    record: record('builtin-plain', reason, builtinAnimations, result),
    bust,
    result,
  });

  if (!pick.entry) return builtin(pick.builtinReason ?? pick.choice.reason);
  const entry = pick.entry;
  let input: CharacterBodyInput;
  try {
    input = await bodyInput(entry);
  } catch (error) {
    return builtin(`The ${entry.id} body could not be read: ${message(error)}`);
  }
  const pipeline = characterPipeline(options.pipelineId);
  /** The hero is redrawn whole from a model sheet drawn first. */
  const repaint = pipeline.needs === 'character-sheet';

  // 1. The head step.
  let result: CharacterResult | null = null;
  let why: string | undefined;
  if (!head) why = 'There was no head reference to draw from.';
  else {
    const limit = headDeadline(
      deps,
      options.deadlineMs ??
        (repaint ? PLATFORMER2_SHEET_DEADLINE_MS : PLATFORMER2_HEAD_DEADLINE_MS),
      repaint ? 'usual' : 'slowest',
    );
    try {
      let reference = head;
      /** What the hero wears, for a pipeline that redraws the figure. */
      let character: string | undefined;
      /** The pictures every board of a repaint is sent with, and whether the
       * player's photo is one of them (`options.references`). */
      let boardReferences: Buffer[] | null = null;
      let photoSent = false;
      const prepare = async (): Promise<void> => {
        if (!repaint) return;
        // One image call: the hero's model sheet, from the photo or the key
        // art. Not sent through the time limit's edit, which counts boards.
        character = repaintOutfitWords(kit.heroConcept ?? '', {
          headFromPhoto: head.kind === 'photo',
        });
        // The photo as a PNG, upright and no larger than the sheet.
        const source = await sharp(head.image)
          .rotate()
          .resize(CHARACTER_SHEET_SIZE.width, CHARACTER_SHEET_SIZE.width, {
            fit: 'inside',
            withoutEnlargement: true,
          })
          .png()
          .toBuffer();
        const sheet = await deps.edit({
          label: CHARACTER_SHEET_LABEL,
          image: source,
          prompt: characterSheetPrompt({
            source: head.kind,
            outfit: character,
            ...(options.style ? { style: options.style } : {}),
          }),
          width: CHARACTER_SHEET_SIZE.width,
          height: CHARACTER_SHEET_SIZE.height,
          board: -1,
          attempt: 0,
        });
        deps.onSheet?.(sheet);
        if (head.kind === 'photo') {
          // Whatever is wrong with it, the hero can still be made.
          const cutBust = () => bustFrom(sheet).catch(() => null);
          const about = createHash('sha256').update(sheet).digest('hex');
          bust = await (deps.keep ? deps.keep(`bust ${about}`, cutBust) : cutBust());
        }
        deps.onBust?.(bust);
        const cut = await characterSheetReference(sheet);
        reference = cut.reference;
        sheetViews = cut.views;
        if (options.references) {
          // The whole sheet, and the photo it was drawn from: a JPEG, since
          // it is only looked at and a cloud job carries it with every board.
          photoSent = head.kind === 'photo';
          boardReferences = [
            sheet,
            ...(photoSent ? [await sharp(source).jpeg({ quality: 90 }).toBuffer()] : []),
          ];
        }
      };
      /** The time limit's edit, each board carrying a repaint's reference
       * pictures and the words that name them. */
      const boardEdit: ImageEditFn = (request) =>
        boardReferences
          ? limit.edit({
              ...request,
              references: {
                pictures: boardReferences,
                words: sheetRepaintReferenceWords(photoSent),
              },
            })
          : limit.edit(request);
      if (!repaint && head.kind === 'picture') {
        // The body's own outfit colours find the hero in the key art.
        const sheet = input.layers?.[1]?.sheet ?? input.layers?.[2]?.sheet;
        const prepared = await pictureHeadCrop(head, sheet);
        reference = prepared.reference;
        referenceCrop = prepared.crop;
      }
      result = await withTimeout(
        prepare().then(() =>
          pipeline.run(
            {
              body: input,
              head: reference,
              name: 'player',
              model: options.model,
              ...(character ? { character } : {}),
              ...(repaint && options.style ? { style: options.style } : {}),
              ...(options.tries ? { tries: options.tries } : {}),
              // What the body choice left of the hero's calls; the step's
              // first tries always fit (see PLATFORMER2_HERO_CALL_BUDGET).
              // (A repaint's model sheet is one of them.)
              budget: Math.max(
                0,
                (options.callBudget ??
                  (repaint ? PLATFORMER2_SHEET_CALL_BUDGET : PLATFORMER2_HERO_CALL_BUDGET)) -
                  (pick.ask.asked ? 1 : 0) -
                  (repaint ? 1 : 0),
              ),
              ...(repaint ? { editBudget: PLATFORMER2_SHEET_IMAGE_BUDGET - 1 } : {}),
              tileFaces: true,
              relativeFit: true,
              // A photo is measured (no call): its hair colour, length and
              // stubble go in the prompt, and a board whose hair or skin tone
              // misses the photo's (or the first board's) is retried within
              // the budget, the first board before the others.
              photoLikeness: true,
            },
            {
              edit: boardEdit,
              segment: limit.segment,
              ...(deps.usage
                ? {
                    usage: () => {
                      const u = deps.usage!();
                      return { imageCalls: u.paidCalls, segmentCalls: 0, costUsd: u.costUsd ?? 0 };
                    },
                  }
                : {}),
              ...(deps.onBoard ? { onBoard: deps.onBoard } : {}),
              ...(deps.keep ? { keep: deps.keep } : {}),
            },
          ),
        ),
        options.timeoutMs ?? PLATFORMER2_HEAD_TIMEOUT_MS,
      );
    } catch (error) {
      // A cloud job's call that has no answer yet: not a failed head step.
      if (error instanceof PipelineSuspended) throw error;
      why = `The head step failed: ${message(error)}`;
    } finally {
      limit.stop();
      cut = limit.cut;
    }
    if (result?.usable && result.hero)
      return {
        manifest: result.hero.manifest,
        sheets: sheetMap(result.hero.sheets),
        promptVersion: repaint
          ? repaintedHeroPromptVersion(options.style, !!options.references)
          : PLATFORMER2_HERO_PROMPT_VERSIONS.generated,
        record: record('generated', null, entry.animations, result),
        bust,
        result,
      };
    why ??= result
      ? !result.hero
        ? 'The head step made no flat hero sheet.'
        : `The head step's sheet is not usable: ${summary(result.reasons) || 'a head is missing or still magenta'}`
      : 'The head step failed.';
  }

  // 2. The chosen body with a plain, featureless head (local, no paid calls).
  try {
    if (failMode === 'all')
      throw new Error('forced plain-head failure (SPARKADE_MOCK_HERO_FAIL=all)');
    // Always the head step's own painter: a pipeline that redraws the
    // figure has no plain form.
    const plain = await characterPipeline(DEFAULT_CHARACTER_PIPELINE).run(
      {
        body: input,
        head: { image: await placeholderHead(), kind: 'picture' },
        name: 'plain',
        model: 'local-plain-head',
        tries: 1,
      },
      { edit: mockHeadEdit, segment: mockFaceSegment },
    );
    if (plain.usable && plain.hero)
      return {
        manifest: plain.hero.manifest,
        sheets: sheetMap(plain.hero.sheets),
        promptVersion: PLATFORMER2_HERO_PROMPT_VERSIONS['plain-head'],
        record: record('plain-head', why ?? null, entry.animations, result),
        bust,
        result,
      };
    throw new Error('the plain head left a frame without a head');
  } catch (error) {
    // 3. The built-in plain mannequin.
    return builtin(`${why} The plain head could not be made either: ${message(error)}`, result);
  }
}

/** A blank picture: the plain-head painter ignores the reference. */
function placeholderHead(): Promise<Buffer> {
  return sharp({ create: { width: 64, height: 64, channels: 3, background: '#808080' } })
    .png()
    .toBuffer();
}

/** What the head step is told to take from a key-art reference. */
export const PICTURE_HEAD_ONLY =
  'copy only the head from it (face, skin tone, hair colour and hairstyle, and facial hair only if it has any: a clean-shaven face stays clean-shaven), not the clothing or the pose, and leave off any helmet or visor that covers the head';
/** Size of the head step's reference panel (engine.ts: PANEL - 16 by 340). */
const REFERENCE_PANEL = { width: 240, height: 340 } as const;

/** Where the hero's face is in a key-art picture, found locally (no paid
 * call): the densest patch of skin-coloured pixels in the middle of the
 * picture, where the key art prompt puts the hero's head. Box in picture
 * pixels, or null when there is no clear patch. */
export async function findPictureFace(
  image: Buffer,
): Promise<{ x: number; y: number; size: number } | null> {
  const meta = await sharp(image).metadata();
  if (!meta.width || !meta.height) return null;
  const w = 448;
  const h = Math.max(1, Math.round((meta.height * w) / meta.width));
  const { data } = await sharp(image)
    .removeAlpha()
    .resize(w, h, { fit: 'fill', kernel: 'nearest' })
    .raw()
    .toBuffer({ resolveWithObject: true });
  // Skin in YCbCr, any skin tone; orange suits fall below the Cb floor.
  const skin = new Uint8Array(w * h);
  const dark = new Uint8Array(w * h);
  for (let i = 0; i < w * h; i++) {
    const r = data[i * 3]!;
    const g = data[i * 3 + 1]!;
    const b = data[i * 3 + 2]!;
    const y = 0.299 * r + 0.587 * g + 0.114 * b;
    const cb = 128 - 0.1687 * r - 0.3313 * g + 0.5 * b;
    const cr = 128 + 0.5 * r - 0.4187 * g - 0.0813 * b;
    skin[i] = y > 45 && y < 235 && cb > 85 && cb < 130 && cr > 138 && cr < 178 && r > b ? 1 : 0;
    dark[i] = y < 70 ? 1 : 0;
  }
  const table = (mask: Uint8Array) => {
    const t = new Float64Array((w + 1) * (h + 1));
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++)
        t[(y + 1) * (w + 1) + x + 1] =
          mask[y * w + x]! +
          t[y * (w + 1) + x + 1]! +
          t[(y + 1) * (w + 1) + x]! -
          t[y * (w + 1) + x]!;
    return (x0: number, y0: number, x1: number, y1: number) => {
      const [a, b, c, d] = [Math.max(0, x0), Math.max(0, y0), Math.min(w, x1), Math.min(h, y1)];
      return c <= a || d <= b
        ? 0
        : t[d * (w + 1) + c]! - t[b * (w + 1) + c]! - t[d * (w + 1) + a]! + t[b * (w + 1) + a]!;
    };
  };
  const skinIn = table(skin);
  const darkIn = table(dark);
  // A face: a full patch of skin (any size the key art draws a head at) with
  // dark marks in and around it (eyes, brows, hair, outline). The key art
  // prompt keeps heads in the middle 60% of the height and the hero central
  // (the villain stands off to a side, so only the middle half is searched),
  // and a head is the highest skin on a figure, so higher and more central wins.
  let best: { x: number; y: number; size: number; score: number } | null = null;
  for (const share of [0.04, 0.055, 0.07, 0.09, 0.12]) {
    const s = Math.max(4, Math.round(h * share));
    for (let y0 = Math.round(h * 0.08); y0 + s <= Math.round(h * 0.8); y0 += 2)
      for (let x0 = Math.round(w * 0.28 - s / 2); x0 + s / 2 <= Math.round(w * 0.72); x0 += 2) {
        const fill = skinIn(x0, y0, x0 + s, y0 + s) / (s * s);
        if (fill < 0.35) continue;
        const m = Math.round(s * 0.35);
        const ring = (s + 2 * m) ** 2;
        const marks = darkIn(x0 - m, y0 - m, x0 + s + m, y0 + s + m) / ring;
        if (marks < 0.06 || marks > 0.6) continue;
        const off = Math.abs(x0 + s / 2 - w / 2) / w;
        const high = 1 - (0.8 * (y0 + s / 2)) / h;
        const score = fill * Math.sqrt(s) * (1 - off) * high;
        if (!best || score > best.score) best = { x: x0, y: y0, size: s, score };
      }
  }
  if (!best) return null;
  const k = meta.width / w;
  return { x: (best.x + best.size / 2) * k, y: (best.y + best.size / 2) * k, size: best.size * k };
}

type Rgb = [number, number, number];

/** The outfit's own colours, from the body's sheet (transparent background):
 * the commonest colour bins covering 90% of the body's opaque pixels, without
 * the outline (near black) and the magenta head ball. */
export async function outfitPalette(sheet: Buffer): Promise<Rgb[]> {
  const { data } = await sharp(sheet).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const bins = new Map<number, { n: number; r: number; g: number; b: number }>();
  let total = 0;
  for (let i = 0; i < data.length; i += 4) {
    if (data[i + 3]! < 200) continue;
    const r = data[i]!;
    const g = data[i + 1]!;
    const b = data[i + 2]!;
    if (r > 200 && g < 80 && b > 200) continue;
    if (0.299 * r + 0.587 * g + 0.114 * b < 50) continue;
    total++;
    const k = ((r >> 5) << 6) | ((g >> 5) << 3) | (b >> 5);
    const e = bins.get(k) ?? { n: 0, r: 0, g: 0, b: 0 };
    e.n++;
    e.r += r;
    e.g += g;
    e.b += b;
    bins.set(k, e);
  }
  const palette: Rgb[] = [];
  let covered = 0;
  for (const e of [...bins.values()].sort((a, b) => b.n - a.n)) {
    if (covered >= total * 0.9 || e.n < total * 0.01) break;
    covered += e.n;
    palette.push([e.r / e.n, e.g / e.n, e.b / e.n]);
  }
  return palette;
}

/** Where the hero's head is in a key-art picture, from the outfit (no paid
 * call, any skin tone or hair colour): the key art draws the hero in the
 * library body's outfit, large and central, bare-headed. Pixels near the
 * outfit's colours (those not common across the whole picture, which are
 * scenery) are grouped; the largest group in the middle of the picture is the
 * hero's suit, and the head sits on top of it. Boxes in picture pixels. */
export async function findPictureFigure(
  image: Buffer,
  palette: readonly Rgb[],
): Promise<{
  figure: { left: number; top: number; width: number; height: number };
  head: { x: number; y: number; size: number };
} | null> {
  if (!palette.length) return null;
  const meta = await sharp(image).metadata();
  if (!meta.width || !meta.height) return null;
  const w = 240;
  const h = Math.max(1, Math.round((meta.height * w) / meta.width));
  const { data } = await sharp(image)
    .removeAlpha()
    .resize(w, h, { fit: 'fill' })
    .raw()
    .toBuffer({ resolveWithObject: true });
  const which = new Int16Array(w * h).fill(-1);
  const share = new Array<number>(palette.length).fill(0);
  for (let i = 0; i < w * h; i++) {
    let best = -1;
    let bestD = 46 ** 2;
    for (const [j, c] of palette.entries()) {
      const d =
        (data[i * 3]! - c[0]) ** 2 +
        (data[i * 3 + 1]! - c[1]) ** 2 +
        (data[i * 3 + 2]! - c[2]) ** 2;
      if (d < bestD) {
        bestD = d;
        best = j;
      }
    }
    which[i] = best;
    if (best >= 0) share[best]!++;
  }
  // A colour that covers much of the picture is the scenery's, not the suit's.
  const mask = new Uint8Array(w * h);
  for (let i = 0; i < w * h; i++) {
    const j = which[i]!;
    if (j >= 0 && share[j]! / (w * h) < 0.12) mask[i] = 1;
  }
  // Groups of touching outfit pixels (8-neighbours, one pixel of gap bridged).
  const label = new Int32Array(w * h).fill(-1);
  let best: {
    n: number;
    left: number;
    top: number;
    right: number;
    bottom: number;
    id: number;
    score: number;
  } | null = null;
  const stack: number[] = [];
  let id = 0;
  for (let start = 0; start < w * h; start++) {
    if (!mask[start] || label[start]! >= 0) continue;
    const g = { n: 0, left: w, top: h, right: 0, bottom: 0, id, sx: 0 };
    label[start] = id;
    stack.push(start);
    while (stack.length) {
      const p = stack.pop()!;
      const x = p % w;
      const y = (p - x) / w;
      g.n++;
      g.sx += x;
      g.left = Math.min(g.left, x);
      g.right = Math.max(g.right, x);
      g.top = Math.min(g.top, y);
      g.bottom = Math.max(g.bottom, y);
      for (let dy = -2; dy <= 2; dy++)
        for (let dx = -2; dx <= 2; dx++) {
          const nx = x + dx;
          const ny = y + dy;
          if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
          const q = ny * w + nx;
          if (mask[q] && label[q]! < 0) {
            label[q] = id;
            stack.push(q);
          }
        }
    }
    // The hero is large and central (the key art prompt): size, less the
    // distance of its middle from the picture's middle.
    const off = Math.abs(g.sx / g.n - w / 2) / w;
    const tall = (g.bottom - g.top + 1) / h;
    const score = g.n * (1 - 1.6 * off) * Math.min(1, tall / 0.25);
    if (g.n >= w * h * 0.01 && tall >= 0.15 && off < 0.35 && (!best || score > best.score))
      best = { n: g.n, left: g.left, top: g.top, right: g.right, bottom: g.bottom, id, score };
    id++;
  }
  if (!best) return null;
  // The head: about a fifth of the suit's height across, on top of the
  // torso, the suit's heaviest column (an arm held out or up is lighter),
  // above the suit's highest pixel near that column (the collar).
  const suitHeight = best.bottom - best.top + 1;
  const size = Math.max(4, suitHeight / 5);
  const columns = new Float64Array(w);
  for (let y = best.top; y <= best.bottom; y++)
    for (let x = best.left; x <= best.right; x++) if (label[y * w + x] === best.id) columns[x]!++;
  const half = Math.max(1, Math.round((best.right - best.left + 1) * 0.12));
  const sums = new Float64Array(w);
  let heaviest = 0;
  for (let x = best.left; x <= best.right; x++) {
    for (let d = -half; d <= half; d++) sums[x]! += columns[x + d] ?? 0;
    heaviest = Math.max(heaviest, sums[x]!);
  }
  // The middle of the columns at (nearly) the heaviest.
  let first = -1;
  let last = -1;
  for (let x = best.left; x <= best.right; x++)
    if (sums[x]! >= heaviest * 0.95) {
      if (first < 0) first = x;
      last = x;
    }
  const cx = first < 0 ? Math.round((best.left + best.right) / 2) : Math.round((first + last) / 2);
  let collar = best.bottom;
  const reach = Math.max(1, Math.round(size * 0.6));
  for (let y = best.top; y <= best.bottom && collar === best.bottom; y++)
    for (let x = Math.max(0, cx - reach); x <= Math.min(w - 1, cx + reach); x++)
      if (label[y * w + x] === best.id) {
        collar = y;
        break;
      }
  const k = meta.width / w;
  return {
    figure: {
      left: Math.round(best.left * k),
      top: Math.round(best.top * k),
      width: Math.round((best.right - best.left + 1) * k),
      height: Math.round(suitHeight * k),
    },
    head: { x: (cx + 0.5) * k, y: (collar - size * 0.5) * k, size: size * k },
  };
}

/** The words for a key-art reference: the picture alone says what the hero
 * looks like (the design's text may describe a different-looking person). */
export function pictureHeadWords(cropped: boolean): string {
  return `${cropped ? 'a close-up of the head and shoulders of ' : ''}the hero of this game, exactly as drawn in this picture; ${PICTURE_HEAD_ONLY}`;
}

/** The head step's reference for a key-art picture: the hero's head and
 * shoulders cut from the key art (so the head is the character the key art
 * shows), enlarged with a pixel-preserving filter to the reference panel's
 * size, with a description that asks for the head alone. With the body's
 * sheet (`outfit`) the head is found on top of the hero's suit; else, or when
 * no suit is found, a face patch with a wider crop; when nothing is found
 * the whole picture is kept (the step crops it as before). */
export async function pictureHeadCrop(
  head: HeadReference,
  outfit?: Buffer,
): Promise<{ reference: HeadReference; crop: HeadReferenceCrop }> {
  let picture: HeadReferenceCrop['picture'] = null;
  try {
    const meta = await sharp(head.image).metadata();
    if (meta.width && meta.height) {
      picture = { width: meta.width, height: meta.height };
      const found = outfit
        ? await findPictureFigure(head.image, await outfitPalette(outfit))
        : null;
      const face = await findPictureFace(head.image);
      let method: HeadReferenceCrop['method'] | null = null;
      let at: { x: number; y: number; size: number } | null = null;
      let wide = 3.2;
      if (found) {
        // A face patch where the suit puts the head is a sharper centre.
        const near =
          face &&
          Math.abs(face.x - found.head.x) < found.head.size * 1.2 &&
          Math.abs(face.y - found.head.y) < found.head.size * 1.2;
        method = near ? 'outfit+face' : 'outfit';
        at = near ? { ...face, size: Math.max(face.size, found.head.size) } : found.head;
        wide = 3.4;
      } else if (face) {
        method = 'face';
        at = face;
        wide = outfit ? 5 : 3.2;
      }
      if (method && at) {
        // Head and shoulders: about three heads wide (a face seen through a
        // visor reads small, so never under 30% of the picture's height), the
        // face in the upper part.
        let width = Math.round(Math.max(at.size * wide, meta.height * 0.3));
        let height = Math.round((width * REFERENCE_PANEL.height) / REFERENCE_PANEL.width);
        if (height > meta.height) {
          height = meta.height;
          width = Math.round((height * REFERENCE_PANEL.width) / REFERENCE_PANEL.height);
        }
        width = Math.min(width, meta.width);
        const left = Math.round(Math.min(meta.width - width, Math.max(0, at.x - width / 2)));
        const top = Math.round(Math.min(meta.height - height, Math.max(0, at.y - height * 0.36)));
        const image = await sharp(head.image)
          .extract({ left, top, width, height })
          .resize(REFERENCE_PANEL.width, REFERENCE_PANEL.height, { fit: 'fill', kernel: 'nearest' })
          .png()
          .toBuffer();
        const round = (v: number) => Math.round(v);
        return {
          reference: { image, kind: 'picture', description: pictureHeadWords(true) },
          crop: {
            method,
            picture,
            crop: { left, top, width, height },
            head: { x: round(at.x), y: round(at.y), size: round(at.size) },
            figure: found?.figure ?? null,
          },
        };
      }
    }
  } catch {
    // Unreadable here: the step reports it with the original picture.
  }
  return {
    reference: { ...head, description: pictureHeadWords(false) },
    crop: { method: 'whole', picture, crop: null, head: null, figure: null },
  };
}

/** `pictureHeadCrop`'s reference alone. */
export async function pictureReference(
  head: HeadReference,
  outfit?: Buffer,
): Promise<HeadReference> {
  return (await pictureHeadCrop(head, outfit)).reference;
}

/** The head description for a key-art reference. */
export function pictureDescription(heroConcept: string): string {
  const concept = heroConcept.replace(/\s+/g, ' ').trim().slice(0, 240);
  return `the hero of this game${concept ? `, ${concept}` : ''}`;
}

/** The hero's own calls among a game's usage rows (every attempt): the body
 * choice, and the head step's image edits and face segmentations, which carry
 * the pipeline's label prefix. Failed rows are not counted; cost is null when
 * any counted row has no known cost. */
export function heroUsageTotals(
  rows: readonly { stage: string; costUsd: number | null; failed: boolean }[],
  labelPrefix: string,
): { paidCalls: number; costUsd: number | null } {
  const mine = rows.filter(
    (row) =>
      !row.failed &&
      (row.stage === HERO_BODY_STAGE ||
        row.stage.startsWith(`image:${labelPrefix}:`) ||
        row.stage.startsWith(`segment:${labelPrefix}:`)),
  );
  let cost: number | null = 0;
  for (const row of mine) cost = cost === null || row.costUsd === null ? null : cost + row.costUsd;
  return { paidCalls: mine.length, costUsd: cost === null ? null : Math.round(cost * 1e4) / 1e4 };
}

/** The one body-choice text request (`prompt` is `buildBodyChoicePrompt`'s). */
export function heroBodyAskRequest(prompt: string) {
  return {
    system:
      'You match a video game hero to a costumed body from a small library. Answer with JSON only.',
    user: prompt,
    maxTokens: 600,
    timeoutMs: 15_000,
    jsonSchema: {
      type: 'object',
      additionalProperties: false,
      required: ['bodyId', 'reason'],
      properties: { bodyId: { type: 'string' }, reason: { type: 'string' } },
    },
  };
}
