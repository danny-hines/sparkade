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
//     magenta head -> the chosen body with a plain, featureless head painted
//     locally (`outcome: 'plain-head'`);
//   - even that fails -> the built-in plain mannequin.
// A hero is therefore always returned; this module never fails a game.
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
/** promptVersion recorded on the stored hero entries, by outcome. */
export const PLATFORMER2_HERO_PROMPT_VERSIONS = {
  generated: 'platformer2-hero-generated-v1',
  'plain-head': 'platformer2-hero-plain-head-v1',
  'builtin-plain': 'platformer2-hero-builtin-plain-v1',
} as const;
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
  /** Tries per board (the pipeline's own default when absent). */
  tries?: number;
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
  record: Platformer2HeroRecord;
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

/** Why the body-choice text call is worth making for the keyword scorer's
 * choice, or null when it is not: the scorer found a body the brief names
 * (fit `good`) and no other named body scores the same. A poor fit, or a tie
 * between named bodies that only the seed would break, is worth one call. */
export function bodyAskNeed(scored: Pick<BodyChoice, 'method' | 'fit' | 'candidates'>): string | null {
  if (scored.method === 'builtin') return null;
  if (scored.fit !== 'good') return 'the keyword scorer found no body the brief names (poor fit)';
  const [top, next] = scored.candidates;
  const named = (c: (typeof scored.candidates)[number]) =>
    c.matched.some((m) => /\((name|keyword)\)$/.test(m));
  if (top && next && next.score === top.score && named(next))
    return `the keyword scorer tied ${top.bodyId} and ${next.bodyId}`;
  return null;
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
    const need = bodyAskNeed(chooseBodyByScore(catalogue, brief, { seed: options.seed }));
    const asked = !!(need && deps.ask);
    const ask = asked
      ? { asked: true, reason: need! }
      : notAsked(
          need
            ? `${need}, but no text call is available`
            : 'the keyword scorer found a body the brief names (good fit)',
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
  const record = (
    outcome: Platformer2HeroRecord['outcome'],
    fallbackReason: string | null,
    available: readonly string[],
    result: CharacterResult | null,
  ): Platformer2HeroRecord => {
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
        tries: b.tries,
        chosen: b.chosen,
      })),
      flaggedFrames: (result?.frames ?? [])
        .filter((f) => f.faults.length || f.noHead || f.magenta)
        .map((f) => ({
          animation: f.animation,
          sourceFrame: f.sourceFrame,
          faults: [
            ...new Set([
              ...f.faults,
              ...(f.noHead && !f.faults.some((x) => /head/.test(x)) ? ['no head'] : []),
              ...(f.magenta && !f.faults.some((x) => /magenta/.test(x)) ? ['magenta'] : []),
            ]),
          ],
        })),
      reasons: result ? [...result.reasons] : [],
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
    try {
      result = await withTimeout(
        pipeline.run(
          {
            body: input,
            head,
            name: 'player',
            model: options.model,
            ...(options.tries ? { tries: options.tries } : {}),
          },
          {
            edit: deps.edit,
            segment: deps.segment,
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
