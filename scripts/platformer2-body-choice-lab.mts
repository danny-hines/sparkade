#!/usr/bin/env tsx
// The platformer2 body choice, brief by brief, the way a generation makes it:
// for each brief in bar/briefs.json it gets the design's hero concept, play
// style and abilities from the real design step, then runs the same
// `choosePlatformer2Body` the runner calls (packages/server/src/pipeline/
// platformer2-hero.ts), with the same `ask` wiring, and writes a table.
//
//   npx tsx scripts/platformer2-body-choice-lab.mts --out <dir> [--library <dir>] [--live]
//     [--redesign] [--designs <file>] [--seed-prefix brief] [--briefs <file>] [--contact-sheet]
//
// The design step. `GenerationRunner.designPass` is private and needs a job, so
// this script calls the same pieces it is made of, in the same order:
// `buildDesignPrompt` (prompts.ts) with the platformer2 job's REQUIRED
// ARCHETYPE note (`designArchetypeFor('platformer2')` = platformer, the
// runner's wording), the `design` stage provider and model from data/config.json
// (`stageProvider`), the runner's request shape (temperature from
// `generationTemperature`, the stage's reasoning effort, the JSON schema when
// the provider supports it), `parseModelJson`, the platformer ability-loadout
// completion (`buildPlatformerAbilityLoadoutPrompt`, effort minimal, as
// runner.ts `completeDesignAbilityContract` does), `designOutputDiagnostics`
// with one redraft, and `enforceRequestedArchetype`. What differs from a real
// job: no photo, and an empty design history (no anti-collision titles, recent
// moods or mechanics), as on a fresh cabinet.
//
// Designs are cached in <out>/designs.json (or --designs <file>) and reused on
// every later run unless --redesign is passed. Without --live no model is
// called: the designs must come from the cache and the choice is the
// deterministic scorer's.
//
// Writes <out>/designs.json, choices.json and choices.md; with --contact-sheet
// also catalogue.png (each usable body's idle frame at 3x with its id, name and
// keywords) and catalogue.json. Each paid step appends one line to the run's
// spend.jsonl.
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import sharp from 'sharp';
import type { DesignDoc, SparkadeConfig, StageName } from '@sparkade/shared';
import * as bodyLibrary from '../packages/server/src/assets/body-library';
import { loadBodyCatalogue, type BodyCatalogue } from '../packages/server/src/assets/body-library';
import { costOf } from '../packages/server/src/pipeline/cost';
import {
  HERO_BODY_STAGE,
  choosePlatformer2Body,
  heroBodyAskRequest,
  heroBrief,
  type HeroKit,
} from '../packages/server/src/pipeline/platformer2-hero';
import {
  designArchetypeFor,
  platformer2BodyLibrary,
} from '../packages/server/src/pipeline/platformer2-settings';
import {
  buildDesignPrompt,
  buildPlatformerAbilityLoadoutPrompt,
  parseModelJson,
  type BuiltPrompt,
} from '../packages/server/src/pipeline/prompts';
import {
  designOutputDiagnostics,
  enforceRequestedArchetype,
  generationTemperature,
} from '../packages/server/src/pipeline/runner';
import { stageProvider } from '../packages/server/src/providers/index';
import { ConfigStore } from '../packages/server/src/storage/config';
import { repoRoot } from '../packages/server/src/util';

const args = process.argv.slice(2);
const arg = (name: string) => {
  const at = args.indexOf(`--${name}`);
  return at < 0 ? undefined : args[at + 1];
};
const flag = (name: string) => args.includes(`--${name}`);
const out = arg('out') && resolve(arg('out')!);
if (!out) {
  console.error(
    'Usage: npx tsx scripts/platformer2-body-choice-lab.mts --out <dir> [--library <dir>] [--live] [--redesign] [--designs <file>] [--seed-prefix brief] [--briefs <file>] [--contact-sheet]',
  );
  process.exit(2);
}
const live = flag('live');
const redesign = flag('redesign');
if (redesign && !live) throw new Error('--redesign needs --live (it calls the design model)');
const seedPrefix = arg('seed-prefix') ?? 'brief';

const root = repoRoot();
const RUN = join(root, 'data/experiments/runs/platformer-v2-gen');
const briefsFile = resolve(arg('briefs') ?? join(RUN, 'bar/briefs.json'));
const spendFile = join(RUN, 'spend.jsonl');
mkdirSync(out, { recursive: true });
if (live) process.loadEnvFile(join(root, '.env'));
const config: SparkadeConfig = new ConfigStore(
  resolve(process.env.SPARKADE_DATA ?? join(root, 'data')),
).get();
const library = arg('library')
  ? resolve(arg('library')!)
  : (platformer2BodyLibrary(config) ?? join(root, 'data/experiments/body-library'));

const briefs: string[] = JSON.parse(readFileSync(briefsFile, 'utf8'));
if (!Array.isArray(briefs) || !briefs.every((b) => typeof b === 'string'))
  throw new Error(`${briefsFile} is not a list of brief strings`);

/** The library's rule for bodies the brief fits equally well (stated in the outputs). */
const bodyTieRule: string =
  (bodyLibrary as Record<string, unknown>).bodyTieRule?.toString() ?? '(not stated by this version)';

const round = (n: number) => Math.round(n * 1e5) / 1e5;
const spend = (what: string, costUsd: number) => {
  if (!(costUsd > 0)) return;
  appendFileSync(
    spendFile,
    `${JSON.stringify({ at: new Date().toISOString(), what, costUsd: round(costUsd) })}\n`,
  );
};

// ---------------------------------------------------------------------------
// One text call, shaped like runner.ts `callLlm` (no retries: a failure stops the lab).

interface CallResult {
  parsed: unknown;
  costUsd: number;
  model: string;
}
async function callStage(
  stage: StageName,
  prompt: BuiltPrompt,
  effort?: 'minimal' | 'low' | 'medium' | 'high',
): Promise<CallResult> {
  const { provider, model } = stageProvider(config, stage);
  const stageCfg = config.stages[stage];
  const temperature = generationTemperature(stage, 0, undefined);
  const res = await provider.complete(
    {
      system: prompt.system,
      user: prompt.user,
      maxTokens: prompt.maxTokens,
      ...(temperature !== undefined ? { temperature } : {}),
      ...(effort
        ? { effort }
        : stageCfg?.reasoningEffort
          ? { effort: stageCfg.reasoningEffort }
          : {}),
      ...(prompt.timeoutMs ? { timeoutMs: prompt.timeoutMs } : {}),
      ...(provider.capabilities.structuredOutput ? { jsonSchema: prompt.jsonSchema } : {}),
    },
    { model },
  );
  const served = res.model ?? model;
  return {
    parsed: parseModelJson(res.text),
    costUsd: costOf(served, res.usage, config.pricing) ?? 0,
    model: served,
  };
}

// ---------------------------------------------------------------------------
// Designs (cached)

interface CachedDesign {
  index: number;
  prompt: string;
  design: DesignDoc;
  calls: number;
  costUsd: number;
  model: string;
  at: string;
}
const designsFile = resolve(arg('designs') ?? join(out, 'designs.json'));
const cached: CachedDesign[] =
  !redesign && existsSync(designsFile) ? JSON.parse(readFileSync(designsFile, 'utf8')) : [];

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

async function designFor(index: number, promptText: string): Promise<CachedDesign> {
  const hit = cached.find((d) => d.index === index && d.prompt === promptText);
  if (hit) return hit;
  if (!live)
    throw new Error(
      `No cached design for brief ${index} in ${designsFile}; run with --live once to make it`,
    );
  const archetype = designArchetypeFor('platformer2');
  const note = `REQUIRED ARCHETYPE: ${archetype}. Design every level, character, control implication, and story beat for ${archetype}; do not choose a different archetype.`;
  const opts = {
    promptText,
    hasPhoto: false,
    describeInStory: config.likeness.describeInStory,
    antiCollision: [],
    recentMoods: [],
    recentMechanics: [],
  };
  let calls = 0;
  let cost = 0;
  let model = '';
  const call = async (prompt: BuiltPrompt, effort?: 'minimal') => {
    const res = await callStage('design', prompt, effort);
    calls++;
    cost += res.costUsd;
    model = res.model;
    return res.parsed;
  };
  // runner.ts completeDesignAbilityContract, for a platformer design.
  const withAbilities = async (candidate: unknown) => {
    if (!isRecord(candidate) || candidate.archetype !== 'platformer') return candidate;
    if (Array.isArray(candidate.abilityLoadout) && candidate.abilityLoadout.length) return candidate;
    try {
      const completion = await call(buildPlatformerAbilityLoadoutPrompt(candidate), 'minimal');
      if (isRecord(completion) && Array.isArray(completion.abilityLoadout))
        return { ...candidate, abilityLoadout: completion.abilityLoadout };
    } catch {
      // The redraft below handles it, as in the runner.
    }
    return candidate;
  };
  let raw = await withAbilities(await call(buildDesignPrompt({ ...opts, extraNote: note })));
  let errors = designOutputDiagnostics(raw);
  if (errors.length) {
    const retry = buildDesignPrompt({
      ...opts,
      extraNote: `${note} Your previous output failed validation: ${errors
        .slice(0, 8)
        .map((e) => `${e.path}: ${e.message}`)
        .join('; ')}. Fix these and follow the schema exactly.`,
    });
    raw = await withAbilities(await call(retry));
    errors = designOutputDiagnostics(raw);
    if (errors.length)
      throw new Error(`brief ${index}: the design failed validation twice (${errors[0]!.path})`);
  }
  const design = enforceRequestedArchetype(raw as DesignDoc, archetype);
  return {
    index,
    prompt: promptText,
    design,
    calls,
    costUsd: round(cost),
    model,
    at: new Date().toISOString(),
  };
}

const designs: CachedDesign[] = [];
let designSpend = 0;
for (const [index, prompt] of briefs.entries()) {
  const before = cached.find((d) => d.index === index && d.prompt === prompt);
  const made = await designFor(index, prompt);
  if (!before) {
    designSpend += made.costUsd;
    console.log(`design ${index}: ${made.calls} call(s), $${made.costUsd}`);
  }
  designs.push(made);
  writeFileSync(join(out, 'designs.json'), `${JSON.stringify(designs, null, 1)}\n`);
}
spend('body-choice lab: designs', designSpend);

// ---------------------------------------------------------------------------
// Choices

const catalogue = await loadBodyCatalogue(library);
interface Row {
  index: number;
  seed: string;
  prompt: string;
  heroConcept: string;
  playStyle: string | null;
  abilities: string[];
  bodyId: string | null;
  bodyName: string | null;
  method: string;
  fit: string;
  reason: string;
  asked: boolean;
  askReason: string;
  modelError: string | null;
  scorer: { bodyId: string | null; method: string };
  shortlist: string[];
  paidCalls: number;
  costUsd: number;
  candidates: { bodyId: string; score: number; matched: string[] }[];
}
const rows: Row[] = [];
let choiceSpend = 0;
for (const { index, prompt, design } of designs) {
  const kit: HeroKit = {
    ...(design.playStyle ? { playStyle: design.playStyle } : {}),
    ...(design.mechanics ? { mechanics: design.mechanics } : {}),
    abilityLoadout: design.abilityLoadout ?? [],
  };
  let paidCalls = 0;
  let costUsd = 0;
  // runner.ts: callLlm('review', heroBodyAskRequest(prompt), { reasoningEffort: 'low' }),
  // answered as the parsed JSON, stringified.
  const ask = async (text: string): Promise<string> => {
    const res = await callStage('review', heroBodyAskRequest(text), 'low');
    paidCalls++;
    costUsd += res.costUsd;
    return JSON.stringify(res.parsed);
  };
  const seed = `${seedPrefix}-${index}`;
  const brief = heroBrief(prompt, design.heroConcept, kit);
  const pick = await choosePlatformer2Body(brief, { library, seed }, live ? { ask } : {});
  choiceSpend += costUsd;
  rows.push({
    index,
    seed,
    prompt,
    heroConcept: design.heroConcept,
    playStyle: design.playStyle ?? null,
    abilities: brief.abilities ?? [],
    bodyId: pick.choice.bodyId,
    bodyName: pick.entry?.name ?? null,
    method: pick.choice.method,
    fit: pick.choice.fit,
    reason: pick.choice.reason,
    asked: pick.ask.asked,
    askReason: pick.ask.reason,
    modelError: pick.choice.modelError ?? null,
    scorer: { bodyId: pick.choice.scorer.bodyId, method: pick.choice.scorer.method },
    shortlist: (pick.choice as { shortlist?: string[] }).shortlist ?? [],
    paidCalls,
    costUsd: round(costUsd),
    candidates: pick.choice.candidates.map(({ bodyId, score, matched }) => ({
      bodyId,
      score,
      matched,
    })),
  });
  console.log(
    `${index} ${pick.choice.bodyId} [${pick.choice.method}/${pick.choice.fit}]${pick.ask.asked ? ' asked' : ''}`,
  );
}
spend('body-choice lab: choices', choiceSpend);

writeFileSync(
  join(out, 'choices.json'),
  `${JSON.stringify({ library, live, seedPrefix, designs: designsFile, tieRule: bodyTieRule, rows }, null, 1)}\n`,
);
const cell = (s: string) => s.replace(/\|/g, '\\|').replace(/\s+/g, ' ').trim();
const short = (s: string, n = 160) => (s.length > n ? `${s.slice(0, n - 1).trimEnd()}…` : s);
writeFileSync(
  join(out, 'choices.md'),
  [
    `# Body choice per brief`,
    '',
    `Library: ${library} (${catalogue.entries.length} usable bodies: ${catalogue.entries.map((e) => e.id).join(', ')}). ${live ? 'Live' : 'Deterministic only (no model call)'}; seeds \`${seedPrefix}-<index>\`. Designs: ${designsFile}.`,
    '',
    `Tie rule: ${bodyTieRule}`,
    '',
    '| # | Prompt | Hero concept | Body | Method | Fit | Reason | Asked? (why) | Paid calls |',
    '|---|---|---|---|---|---|---|---|---|',
    ...rows.map((r) =>
      [
        r.index,
        cell(r.prompt),
        cell(short(r.heroConcept)),
        `\`${r.bodyId ?? 'builtin'}\``,
        r.method,
        r.fit,
        cell(r.reason),
        cell(
          `${r.asked ? 'yes' : 'no'}: ${r.askReason}${r.modelError ? ` (model answer not used: ${r.modelError})` : ''}`,
        ),
        `${r.paidCalls}${r.costUsd ? ` ($${r.costUsd})` : ''}`,
      ]
        .map(String)
        .join(' | ')
        .replace(/^/, '| ')
        .replace(/$/, ' |'),
    ),
    '',
  ].join('\n'),
);

// ---------------------------------------------------------------------------
// Contact sheet

if (flag('contact-sheet')) await contactSheet(catalogue);

async function contactSheet(cat: BodyCatalogue): Promise<void> {
  const SCALE = 3;
  const CELL_W = 520;
  const COLS = 3;
  const LINE = 22;
  const esc = (s: string) =>
    s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const wrap = (s: string, width: number) => {
    const lines: string[] = [];
    let line = '';
    for (const word of s.split(/\s+/)) {
      if (line && (line + ' ' + word).length > width) {
        lines.push(line);
        line = word;
      } else line = line ? `${line} ${word}` : word;
    }
    if (line) lines.push(line);
    return lines;
  };
  const entries = [];
  for (const e of cat.entries) {
    const body = JSON.parse(readFileSync(e.bodyJson, 'utf8'));
    const { width, height } = body.canvas as { width: number; height: number };
    const idle = body.animations.idle as { row: number; frames: { column: number }[] };
    const sheet = e.sheets.find((s) => s.scale === 1) ?? e.sheets[0]!;
    const frame = await sharp(sheet.path)
      .extract({
        left: idle.frames[0]!.column * width * sheet.scale,
        top: idle.row * height * sheet.scale,
        width: width * sheet.scale,
        height: height * sheet.scale,
      })
      .png()
      .toBuffer();
    const big = await sharp(frame)
      .resize(width * SCALE, height * SCALE, { kernel: 'nearest' })
      .png()
      .toBuffer();
    const allAnimations = Object.keys(body.animations ?? {});
    const lines = [
      { text: e.id, size: 22, bold: true },
      { text: `name: ${e.name}`, size: 18, bold: false },
      ...wrap(`keywords: ${e.keywords.join(', ') || '(none)'}`, 46).map((text) => ({
        text,
        size: 16,
        bold: false,
      })),
      ...wrap(`outfit: ${e.outfit ?? (e.mannequin ? 'none (plain mannequin)' : 'not described')}`, 50).map(
        (text) => ({ text, size: 14, bold: false }),
      ),
      { text: `animations: ${allAnimations.length}`, size: 14, bold: false },
    ];
    entries.push({ e, big, w: width * SCALE, h: height * SCALE, lines, allAnimations, body });
  }
  const imgH = Math.max(...entries.map((x) => x.h));
  const textH = Math.max(...entries.map((x) => x.lines.length)) * LINE + 16;
  const cellH = imgH + textH;
  const rowsN = Math.ceil(entries.length / COLS);
  const composites: sharp.OverlayOptions[] = [];
  entries.forEach((x, i) => {
    const cx = (i % COLS) * CELL_W;
    const cy = Math.floor(i / COLS) * cellH;
    composites.push({
      input: x.big,
      left: cx + Math.round((CELL_W - x.w) / 2),
      top: cy + (imgH - x.h),
    });
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${CELL_W}" height="${textH}">${x.lines
      .map(
        (l, j) =>
          `<text x="12" y="${(j + 1) * LINE}" font-family="Helvetica, Arial, sans-serif" font-size="${l.size}" font-weight="${l.bold ? 700 : 400}" fill="#111">${esc(l.text)}</text>`,
      )
      .join('')}</svg>`;
    composites.push({ input: Buffer.from(svg), left: cx, top: cy + imgH });
  });
  await sharp({
    create: {
      width: CELL_W * COLS,
      height: cellH * rowsN,
      channels: 4,
      background: '#e8e8e8',
    },
  })
    .composite(composites)
    .png()
    .toFile(join(out!, 'catalogue.png'));
  writeFileSync(
    join(out!, 'catalogue.json'),
    `${JSON.stringify(
      {
        library: cat.dir,
        tieRule: bodyTieRule,
        bodies: entries.map(({ e, allAnimations }) => ({
          id: e.id,
          name: e.name,
          keywords: e.keywords,
          outfit: e.outfit,
          style: e.style,
          mannequin: e.mannequin,
          heroAnimations: e.animations,
          animations: allAnimations,
        })),
        skipped: cat.skipped,
      },
      null,
      1,
    )}\n`,
  );
}

console.log(`wrote ${out}`);
