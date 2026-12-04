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
import sharp from 'sharp';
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
  type Platformer2HeroRecord,
} from '@sparkade/shared';
import {
  chooseBody,
  chooseBodyByScore,
  describeBodyForArt,
  loadBodyCatalogue,
  REQUIRED_BODY_ANIMATIONS,
  type BodyChoice,
  type BodyEntry,
  type HeroBrief,
} from '../assets/body-library';
import {
  characterPipeline,
  mockFaceSegment,
  mockHeadEdit,
  type BoardReport,
  type CharacterBodyInput,
  type CharacterResult,
  type FaceMask,
  type FaceSegmentFn,
  type HeadReference,
  type ImageEditFn,
} from '../assets/character-pipelines/index';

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
/** Image-queue slots of the hero's own (runner.ts `withImageCallSlot`):
 * enough for boards 2-5 and their face segmentations at once. */
export const HERO_IMAGE_SLOTS = 4;
/** promptVersion recorded on the stored hero entries, by outcome. v2: the
 * head step's prompt wording, head finishing (head-finish.ts), relative body
 * fit, call budget and tiled face segmentation; the plain head is finished
 * the same way. v3 (generated): with a photo, likeness words measured from it
 * in the prompt and the tone check (`photoLikeness`). */
export const PLATFORMER2_HERO_PROMPT_VERSIONS = {
  generated: 'platformer2-hero-generated-v3',
  'plain-head': 'platformer2-hero-plain-head-v2',
  'builtin-plain': 'platformer2-hero-builtin-plain-v1',
} as const;
/** Most paid calls the hero's own work makes: the body-choice text call when
 * one is made, and the head step's image edits and face segmentations. The
 * head step gets what the body choice left (`budget`); its first tries (five
 * edits and, tiled, two segmentations) always fit. */
export const PLATFORMER2_HERO_CALL_BUDGET = 10;
/** Retries of the head step: asked for by its checks, made, not made because
 * the call budget could not cover them, and not made because of the time limit. */
export interface HeroRetries {
  wanted: number;
  made: number;
  skippedForBudget: number;
  skippedForTime: number;
}
/** A frame of the hero carrying another frame's head (the model drew none
 * usable for it); see engine.ts `chooseHeadDonors`. */
export interface HeroBorrowedHead {
  animation: string;
  frame: number;
  fromAnimation: string;
  fromFrame: number;
  why: string;
}
/** The stored hero record with the head step's retries and borrowed heads
 * (`meta.platformer2Hero.retries`, `.borrowedHeads`). */
export type Platformer2HeroRecordWithRetries = Platformer2HeroRecord & {
  retries: HeroRetries;
  borrowedHeads: HeroBorrowedHead[];
};
/** Mock-mode test hook: `head` makes the head step fail (plain-head fallback),
 * `all` also makes the plain head fail (built-in mannequin). */
export type MockHeroFail = 'head' | 'all';
const WEBSITE_REASON =
  'platformer2 games stay on this cabinet: the website and cloud generation cannot run them';

export interface Platformer2HeroOptions {
  /** Player body library folder, or null for none (built-in mannequin). */
  library: string | null;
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
}

export interface Platformer2HeroDeps {
  /** One cheap text call, answer as text. Absent: the deterministic scorer decides. */
  ask?: (prompt: string) => Promise<string>;
  edit: ImageEditFn;
  segment: FaceSegmentFn;
  /** The hero's own paid calls so far (count and cost), read for the record. */
  usage?: () => { paidCalls: number; costUsd: number | null };
  onBoard?: (board: BoardReport) => void;
}

/** What the design says about the hero, for the body choice and the animation plan. */
export interface HeroKit {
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

/** The hero concept with the body's outfit sentence added, for the art
 * prompts of a platformer2 game; unchanged when there is no sentence. */
export function withBodyOutfit(heroConcept: string, artDescription: string | null): string {
  return artDescription ? `${heroConcept.trim()} ${artDescription}` : heroConcept;
}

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
  options: Pick<Platformer2HeroOptions, 'library' | 'seed' | 'forceBodyId'>,
  deps: Pick<Platformer2HeroDeps, 'ask'> = {},
): Promise<HeroBodyPick> {
  const startedAt = new Date().toISOString();
  const notAsked = (reason: string) => ({ asked: false, reason });
  const builtin = (reason: string, ask = notAsked('there is no library body to choose')): HeroBodyPick => ({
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
  return { json: JSON.parse(await readFile(entry.bodyJson, 'utf8')), id: entry.id, layers };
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
      return mockHeadEdit(request);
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
  let slowest = 0;
  const timed = async (request: Parameters<ImageEditFn>[0]) => {
    const started = Date.now();
    const png = await deps.edit(request);
    slowest = Math.max(slowest, Date.now() - started);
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
      if (Date.now() + slowest * (early ? 2 : 1) < until) {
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
      website: { published: false, reason: WEBSITE_REASON },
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

  // 1. The head step.
  let result: CharacterResult | null = null;
  let why: string | undefined;
  if (!head) why = 'There was no head reference to draw from.';
  else {
    const limit = headDeadline(deps, options.deadlineMs ?? PLATFORMER2_HEAD_DEADLINE_MS);
    try {
      const reference = head.kind === 'picture' ? await pictureReference(head) : head;
      result = await withTimeout(
        pipeline.run(
          {
            body: input,
            head: reference,
            name: 'player',
            model: options.model,
            ...(options.tries ? { tries: options.tries } : {}),
            // What the body choice left of the hero's calls; the step's
            // first tries always fit (see PLATFORMER2_HERO_CALL_BUDGET).
            budget: Math.max(
              0,
              (options.callBudget ?? PLATFORMER2_HERO_CALL_BUDGET) - (pick.ask.asked ? 1 : 0),
            ),
            tileFaces: true,
            relativeFit: true,
            // A photo is measured (no call): its hair colour, length and
            // stubble go in the prompt, and a board whose hair or skin tone
            // misses the photo's (or the first board's) is retried within
            // the budget, the first board before the others.
            photoLikeness: true,
          },
          {
            edit: limit.edit,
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
          },
        ),
        options.timeoutMs ?? PLATFORMER2_HEAD_TIMEOUT_MS,
      );
    } catch (error) {
      why = `The head step failed: ${message(error)}`;
    } finally {
      limit.stop();
      cut = limit.cut;
    }
    if (result?.usable && result.hero)
      return {
        manifest: result.hero.manifest,
        sheets: sheetMap(result.hero.sheets),
        promptVersion: PLATFORMER2_HERO_PROMPT_VERSIONS.generated,
        record: record('generated', null, entry.animations, result),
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
    const plain = await pipeline.run(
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
  'copy only the head from it (face, skin tone, hair colour and hairstyle), not the clothing or the pose, and leave off any helmet or visor that covers the head';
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
          mask[y * w + x]! + t[y * (w + 1) + x + 1]! + t[(y + 1) * (w + 1) + x]! - t[y * (w + 1) + x]!;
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

/** The head step's reference for a key-art picture: the hero's head and
 * shoulders cut from the key art (so the head is the character the key art
 * shows), enlarged with a pixel-preserving filter to the reference panel's
 * size, with a description that asks for the head alone. When the face
 * cannot be found the whole picture is kept (the step crops it as before). */
export async function pictureReference(head: HeadReference): Promise<HeadReference> {
  const said = head.description?.trim();
  const description = (lead: string) =>
    `${lead ? `${lead} ` : ''}${said || 'the hero'}; ${PICTURE_HEAD_ONLY}`;
  try {
    const face = await findPictureFace(head.image);
    const meta = await sharp(head.image).metadata();
    if (face && meta.width && meta.height) {
      // Head and shoulders: about three faces wide (a face seen through a
      // visor reads small, so never under 30% of the picture's height), the
      // face in the upper part.
      let width = Math.round(Math.max(face.size * 3.2, meta.height * 0.3));
      let height = Math.round((width * REFERENCE_PANEL.height) / REFERENCE_PANEL.width);
      if (height > meta.height) {
        height = meta.height;
        width = Math.round((height * REFERENCE_PANEL.width) / REFERENCE_PANEL.height);
      }
      const left = Math.round(Math.min(meta.width - width, Math.max(0, face.x - width / 2)));
      const top = Math.round(Math.min(meta.height - height, Math.max(0, face.y - height * 0.36)));
      const image = await sharp(head.image)
        .extract({ left, top, width, height })
        .resize(REFERENCE_PANEL.width, REFERENCE_PANEL.height, { fit: 'fill', kernel: 'nearest' })
        .png()
        .toBuffer();
      return { image, kind: 'picture', description: description('a close-up of the head and shoulders of') };
    }
  } catch {
    // Unreadable here: the step reports it with the original picture.
  }
  return { ...head, description: description('') };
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
