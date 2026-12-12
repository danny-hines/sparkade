#!/usr/bin/env tsx
// Compares text models on the pipeline's own text stages (design, levels,
// entities, music) for saved platformer games: how many seconds each call
// takes and whether its answer passes the pipeline's checks first time (no
// repair call needed). Text only: no photo or picture is ever sent.
//
//   npx tsx scripts/text-model-lab.mts --out <dir> --cases <name=run dir,...> \
//     --models <model,...> [--stages design,levels,entities,music] \
//     [--budget <usd>] [--live]
//
// A case is a finished run folder written by generate-once.mjs (its
// result.json holds the prompt; data/checkpoints/<job>/attempt-1 holds the
// design and the answers that passed). Each stage is asked with the prompt
// generation builds; levels, entities and music are asked from the saved
// design and checked inside the saved game, so one stage is judged at a time.
//
// A model is `meta:<model id>` (the Meta API, as generation calls it; key
// META_API_KEY) or `or:<openrouter model id>` (OPENROUTER_API_KEY; the fastest
// host for that model is asked). Keys come from the repo's .env.
//
// Without --live nothing is sent: the saved answers are checked (they must
// pass) and the size of each prompt is printed. With --live the calls are
// paid; the run stops once --budget (default 1 USD) is spent.
//
// Writes <out>/results.jsonl (one row per call), <out>/answers/ (each raw
// answer) and <out>/summary.md.
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { CreationBrief, DesignDoc, GameSpec, LintError } from '@sparkade/shared';
import { stageSchema } from '@sparkade/shared';
import { costOf } from '../packages/server/src/pipeline/cost';
import {
  buildDesignPrompt,
  buildEntitiesPrompt,
  buildLevelsPrompt,
  buildMusicPrompt,
  parseModelJson,
  type BuiltPrompt,
} from '../packages/server/src/pipeline/prompts';
import {
  GenerationRunner,
  designOutputDiagnostics,
  generationTemperature,
} from '../packages/server/src/pipeline/runner';
import { SseHub } from '../packages/server/src/pipeline/sse';
import { compileTileRunsStage } from '../packages/server/src/pipeline/tile-runs';
import {
  ensureLikenessHeroBody,
  ensurePlatformerImageCharacterFallbacks,
  validateAgainst,
} from '../packages/server/src/pipeline/validate';
import { MetaProvider } from '../packages/server/src/providers/meta';
import { ConfigStore } from '../packages/server/src/storage/config';
import { Db } from '../packages/server/src/storage/db';
import { GameFiles } from '../packages/server/src/storage/files';

type Stage = 'design' | 'levels' | 'entities' | 'music';
const STAGES: Stage[] = ['design', 'levels', 'entities', 'music'];
const ARCHETYPE = 'platformer' as const;

const args = process.argv.slice(2);
const arg = (name: string): string | undefined => {
  const at = args.indexOf(`--${name}`);
  return at >= 0 ? args[at + 1] : undefined;
};
const live = args.includes('--live');
const out = resolve(arg('out') ?? '');
if (!arg('out')) throw new Error('--out <dir> is required');
const root = resolve(fileURLToPath(import.meta.url), '..', '..');
const budgetUsd = Number(arg('budget') ?? 1);
const stages = (arg('stages')?.split(',') ?? STAGES) as Stage[];
const models = (arg('models') ?? '').split(',').filter(Boolean);
const cases = (arg('cases') ?? '')
  .split(',')
  .filter(Boolean)
  .map((entry) => {
    const at = entry.indexOf('=');
    if (at <= 0) throw new Error(`--cases wants name=dir, got ${entry}`);
    return { name: entry.slice(0, at), dir: resolve(entry.slice(at + 1)) };
  });
if (!cases.length) throw new Error('--cases <name=run dir,...> is required');
if (live && !models.length) throw new Error('--live needs --models');
mkdirSync(join(out, 'answers'), { recursive: true });
if (live) process.loadEnvFile(join(root, '.env'));

// ---- The saved games -------------------------------------------------------
const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);
const saved = (dir: string, stage: string): unknown => {
  const jobs = join(dir, 'data', 'checkpoints');
  const job = readdirSync(jobs).find((name) => existsSync(join(jobs, name, 'attempt-1')));
  if (!job) throw new Error(`No saved answers under ${jobs}`);
  const attempt = join(jobs, job, 'attempt-1');
  const file = readdirSync(attempt)
    .filter((name) => name.startsWith(`${stage}-`))
    .sort()
    .pop();
  if (!file) throw new Error(`No saved ${stage} answer in ${attempt}`);
  return (JSON.parse(readFileSync(join(attempt, file), 'utf8')) as { document: unknown }).document;
};
const loaded = cases.map(({ name, dir }) => ({
  name,
  prompt: String(
    (JSON.parse(readFileSync(join(dir, 'result.json'), 'utf8')) as { prompt: string }).prompt,
  ),
  design: saved(dir, 'design') as DesignDoc,
  levels: saved(dir, 'levels'),
  entities: saved(dir, 'entities'),
  music: saved(dir, 'music'),
}));
type Case = (typeof loaded)[number];

// ---- The pipeline's own checks ---------------------------------------------
const scratch = mkdtempSync(join(tmpdir(), 'sparkade-text-lab-'));
const db = new Db(scratch);
const runner = new GenerationRunner(
  db,
  new GameFiles(scratch),
  new ConfigStore(scratch),
  new SseHub(),
);
type RunnerInternals = {
  assemble(
    seed: number,
    archetype: string,
    design: DesignDoc,
    parts: Record<string, unknown>,
    hasPhoto: boolean,
  ): GameSpec;
  collectDiagnostics(spec: GameSpec, archetype: string): LintError[];
  validateAndRepair(
    input: GameSpec,
    archetype: string,
    design: DesignDoc,
    callLlm: () => Promise<unknown>,
    emit: () => void,
    hasPhoto: boolean,
  ): Promise<GameSpec>;
};
const internals = runner as unknown as RunnerInternals;
class NeedsRepair extends Error {}

const compileLevels = (answer: unknown): unknown => {
  const levels = Array.isArray(answer) ? answer : isRecord(answer) ? answer['levels'] : null;
  if (!Array.isArray(levels)) throw new Error('levels: expected an array');
  levels.forEach((level, index) => {
    if (
      !isRecord(level) ||
      !['tileRuns', 'towerRoute', 'encounterRoute'].some((key) =>
        Object.prototype.hasOwnProperty.call(level, key),
      )
    )
      throw new Error(`levels[${index}]: no tileRuns, encounterRoute or towerRoute`);
  });
  const compiled = compileTileRunsStage(ARCHETYPE, answer, { normalizeWidths: true });
  return isRecord(compiled) ? (compiled['levels'] ?? compiled) : compiled;
};

/** The saved game with one stage's answer swapped in, checked as generation checks it. */
async function checkInGame(
  item: Case,
  stage: Exclude<Stage, 'design'>,
  answer: unknown,
): Promise<{ ok: boolean; problems: string[] }> {
  let spec: GameSpec;
  try {
    if (stage !== 'levels') {
      const schema = validateAgainst(`lab:${stage}`, stageSchema(ARCHETYPE, stage), answer);
      if (schema.length)
        return { ok: false, problems: schema.slice(0, 4).map((e) => `${e.path} ${e.message}`) };
    }
    const music = (value: unknown) => (isRecord(value) ? (value['music'] ?? value) : value);
    const parts = {
      levels: compileLevels(stage === 'levels' ? answer : item.levels),
      entities: stage === 'entities' ? answer : item.entities,
      music: music(stage === 'music' ? answer : item.music),
    };
    spec = ensurePlatformerImageCharacterFallbacks(
      ensureLikenessHeroBody(internals.assemble(1234, ARCHETYPE, item.design, parts, true), true),
      [],
    );
  } catch (error) {
    return { ok: false, problems: [`could not be put together: ${(error as Error).message}`] };
  }
  const before = internals.collectDiagnostics(spec, ARCHETYPE);
  try {
    await internals.validateAndRepair(
      spec,
      ARCHETYPE,
      item.design,
      () => Promise.reject(new NeedsRepair()),
      () => {},
      true,
    );
    return { ok: true, problems: [] };
  } catch (error) {
    if (!(error instanceof NeedsRepair)) throw error;
    return {
      ok: false,
      problems: before.slice(0, 4).map((e) => `${e.code} ${e.path} ${e.message}`.slice(0, 200)),
    };
  }
}

function promptFor(item: Case, stage: Stage): BuiltPrompt {
  if (stage === 'design')
    return buildDesignPrompt({
      promptText: item.prompt,
      hasPhoto: true,
      describeInStory: false,
      antiCollision: [],
      creationBrief: { version: 1, archetype: ARCHETYPE } as CreationBrief,
    });
  if (stage === 'levels') return buildLevelsPrompt(ARCHETYPE, item.design, [], []);
  if (stage === 'entities') return buildEntitiesPrompt(ARCHETYPE, item.design, true);
  return buildMusicPrompt(ARCHETYPE, item.design);
}

// ---- The calls -------------------------------------------------------------
type Answer = {
  text: string;
  input: number;
  output: number;
  costUsd: number | null;
  servedBy?: string;
  /** Set when an earlier refused try must not be counted. */
  seconds?: number;
};
const config = new ConfigStore(resolve(process.env.SPARKADE_DATA ?? join(root, 'data'))).get();
const meta = live ? new MetaProvider('meta', config.providers['meta']!) : null;
const effortFor = (stage: Stage) => (stage === 'levels' ? 'minimal' : 'low');

async function ask(model: string, stage: Stage, prompt: BuiltPrompt): Promise<Answer> {
  const temperature = generationTemperature(stage, 0, undefined);
  if (model.startsWith('meta:')) {
    const id = model.slice(5);
    const res = await meta!.complete(
      {
        system: prompt.system,
        user: prompt.user,
        maxTokens: prompt.maxTokens,
        temperature,
        effort: effortFor(stage),
        jsonSchema: prompt.jsonSchema,
        timeoutMs: 120_000,
      },
      { model: id },
    );
    const served = res.model ?? id;
    return {
      text: res.text,
      input: res.usage.input,
      output: res.usage.output,
      costUsd: costOf(served, res.usage, config.pricing),
      servedBy: served,
    };
  }
  if (!model.startsWith('or:')) throw new Error(`A model is meta:<id> or or:<id>, got ${model}`);
  const key = process.env.OPENROUTER_API_KEY;
  if (!key) throw new Error('or: models need OPENROUTER_API_KEY in .env');
  type Body = {
    error?: { message?: string; metadata?: { raw?: unknown } };
    provider?: string;
    choices?: { message?: { content?: string | null } }[];
    usage?: { prompt_tokens?: number; completion_tokens?: number; cost?: number };
  };
  const send = async (structured: boolean): Promise<{ status: number; body: Body }> => {
    const response = await fetch('https://openrouter.ai/api/v1/chat/completions', {
      method: 'POST',
      headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
      signal: AbortSignal.timeout(120_000),
      body: JSON.stringify({
        model: model.slice(3),
        messages: [
          { role: 'system', content: prompt.system },
          { role: 'user', content: prompt.user },
        ],
        max_tokens: prompt.maxTokens + 4000,
        temperature,
        reasoning: { effort: effortFor(stage) },
        ...(structured
          ? {
              response_format: {
                type: 'json_schema',
                json_schema: { name: 'sparkade_output', schema: prompt.jsonSchema, strict: false },
              },
            }
          : {}),
        provider: { sort: 'throughput' },
        usage: { include: true },
      }),
    });
    return { status: response.status, body: (await response.json()) as Body };
  };
  // A host that refuses the schema is asked again without it (the prompt
  // already carries the schema); the time of the refused try is not counted.
  let { status, body } = await send(true);
  if (status === 400) {
    const refused = Date.now();
    ({ status, body } = await send(false));
    if (status === 200 && !body.error) {
      const answer = await Promise.resolve(body);
      return {
        text: answer.choices?.[0]?.message?.content ?? '',
        input: answer.usage?.prompt_tokens ?? 0,
        output: answer.usage?.completion_tokens ?? 0,
        costUsd: typeof answer.usage?.cost === 'number' ? answer.usage.cost : null,
        servedBy: `${answer.provider ?? '?'} (no schema mode)`,
        seconds: (Date.now() - refused) / 1000,
      };
    }
  }
  if (status !== 200 || body.error)
    throw new Error(
      `HTTP ${status}: ${body.error?.message ?? 'no message'} ${JSON.stringify(body.error?.metadata?.raw ?? '')}`.slice(
        0,
        400,
      ),
    );
  return {
    text: body.choices?.[0]?.message?.content ?? '',
    input: body.usage?.prompt_tokens ?? 0,
    output: body.usage?.completion_tokens ?? 0,
    costUsd: typeof body.usage?.cost === 'number' ? body.usage.cost : null,
    servedBy: body.provider,
  };
}

type Row = {
  model: string;
  case: string;
  stage: Stage;
  seconds: number;
  input: number;
  output: number;
  costUsd: number | null;
  servedBy?: string;
  answered: boolean;
  ok: boolean;
  problems: string[];
};
const rows: Row[] = [];
let spentUsd = 0;
let stopped = false;

async function runCall(model: string, item: Case, stage: Stage): Promise<void> {
  if (stopped) return;
  const started = Date.now();
  const row: Row = {
    model,
    case: item.name,
    stage,
    seconds: 0,
    input: 0,
    output: 0,
    costUsd: null,
    answered: false,
    ok: false,
    problems: [],
  };
  try {
    const answer = await ask(model, stage, promptFor(item, stage));
    row.seconds = answer.seconds ?? (Date.now() - started) / 1000;
    Object.assign(row, {
      input: answer.input,
      output: answer.output,
      costUsd: answer.costUsd,
      servedBy: answer.servedBy,
      answered: true,
    });
    spentUsd += answer.costUsd ?? 0;
    if (spentUsd >= budgetUsd) stopped = true;
    const name = `${model.replace(/[^a-z0-9.-]+/gi, '_')}--${item.name}--${stage}`;
    writeFileSync(join(out, 'answers', `${name}.txt`), answer.text);
    let parsed: unknown;
    try {
      parsed = parseModelJson(answer.text);
    } catch {
      row.problems = ['the answer was not JSON'];
    }
    if (parsed !== undefined) {
      if (stage === 'design') {
        const errors = designOutputDiagnostics(parsed);
        row.ok = errors.length === 0;
        row.problems = errors.slice(0, 4).map((e) => `${e.path} ${e.message}`.slice(0, 200));
      } else Object.assign(row, await checkInGame(item, stage, parsed));
    }
  } catch (error) {
    row.seconds = (Date.now() - started) / 1000;
    row.problems = [`call failed: ${(error as Error).message}`.slice(0, 300)];
  }
  rows.push(row);
  writeFileSync(join(out, 'results.jsonl'), rows.map((r) => JSON.stringify(r)).join('\n') + '\n');
  console.log(
    `${row.ok ? 'pass' : 'FAIL'}  ${model}  ${item.name}  ${stage}  ${row.seconds.toFixed(1)} s  ` +
      `${row.output} out  ${row.problems[0] ?? ''}`,
  );
}

// The saved answers must pass these checks, or a failure would say nothing.
for (const item of loaded) {
  const design = designOutputDiagnostics(item.design);
  if (design.length) throw new Error(`${item.name}: the saved design fails: ${design[0]!.message}`);
  for (const stage of ['levels', 'entities', 'music'] as const) {
    const result = await checkInGame(item, stage, item[stage]);
    if (!result.ok)
      throw new Error(
        `${item.name}: the saved ${stage} answer fails: ${result.problems.join('; ')}`,
      );
  }
  const sizes = STAGES.map((stage) => {
    const prompt = promptFor(item, stage);
    return `${stage} ${Math.round((prompt.system.length + prompt.user.length) / 1000)}k chars`;
  });
  console.log(`${item.name}: saved answers pass. Prompts: ${sizes.join(', ')}`);
}

if (live) {
  // Models side by side; within a model one case at a time, with the three
  // spec stages together, as generation runs them.
  await Promise.all(
    models.map(async (model) => {
      for (const item of loaded) {
        if (stages.includes('design')) await runCall(model, item, 'design');
        await Promise.all(
          stages.filter((stage) => stage !== 'design').map((stage) => runCall(model, item, stage)),
        );
      }
    }),
  );
  const median = (values: number[]): number => {
    const sorted = [...values].sort((a, b) => a - b);
    return sorted.length ? sorted[Math.floor((sorted.length - 1) / 2)]! : 0;
  };
  const lines = [
    '| model | stage | calls | passed first time | median s | slowest s | median out tokens | cost USD |',
    '|---|---|---|---|---|---|---|---|',
  ];
  for (const model of models)
    for (const stage of stages) {
      const set = rows.filter((row) => row.model === model && row.stage === stage);
      if (!set.length) continue;
      const answered = set.filter((row) => row.answered);
      lines.push(
        `| ${model} | ${stage} | ${set.length} | ${set.filter((row) => row.ok).length} | ` +
          `${median(answered.map((row) => row.seconds)).toFixed(1)} | ` +
          `${Math.max(0, ...set.map((row) => row.seconds)).toFixed(1)} | ` +
          `${median(answered.map((row) => row.output))} | ` +
          `${set.reduce((sum, row) => sum + (row.costUsd ?? 0), 0).toFixed(4)} |`,
      );
    }
  lines.push('', `Spent ${spentUsd.toFixed(4)} USD${stopped ? ' (stopped at the budget)' : ''}.`);
  writeFileSync(join(out, 'summary.md'), lines.join('\n') + '\n');
  console.log(lines.join('\n'));
}
db.close();
