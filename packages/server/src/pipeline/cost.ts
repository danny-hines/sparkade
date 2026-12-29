// Cost math. Text prices are per million tokens and speech prices are per
// processed audio hour. Every job snapshots the rows it uses, so later edits
// never rewrite history. Unknown model → null (never a dishonest $0.00).
import type { ArchetypeId, PriceRow, ProviderUsage } from '@sparkade/shared';

export type PriceSnapshot = Record<string, PriceRow>;

type AudioPriceRow = Extract<PriceRow, { audioPerHour: number }>;
type TokenPriceRow = Extract<PriceRow, { inputPerM: number }>;

function isAudioPrice(price: PriceRow): price is AudioPriceRow {
  return typeof price.audioPerHour === 'number';
}

function isTokenPrice(price: PriceRow): price is TokenPriceRow {
  return typeof price.inputPerM === 'number' && typeof price.outputPerM === 'number';
}

export function costOf(
  model: string,
  usage: ProviderUsage,
  snapshot: PriceSnapshot,
): number | null {
  const price = snapshot[model];
  if (!price) return null;
  if (isAudioPrice(price)) {
    if (usage.audioSeconds === undefined || !Number.isFinite(usage.audioSeconds)) return null;
    return (Math.max(0, usage.audioSeconds) / 3600) * price.audioPerHour;
  }
  // Cache-served input bills at the cached rate; missing cachedInputPerM means
  // "no discount known" — bill conservatively at the full input rate.
  const cached = Math.min(usage.cachedInput ?? 0, usage.input);
  const fresh = usage.input - cached;
  const cachedRate = price.cachedInputPerM ?? price.inputPerM;
  return (
    (fresh / 1_000_000) * price.inputPerM +
    (cached / 1_000_000) * cachedRate +
    (usage.output / 1_000_000) * price.outputPerM
  );
}

/** Sums entries; null if any entry is unknown-cost (never under-report). */
export function sumCosts(costs: (number | null)[]): number | null {
  let total = 0;
  for (const c of costs) {
    if (c === null) return null;
    total += c;
  }
  return total;
}

type EstimateStage = 'design' | 'levels' | 'entities' | 'music' | 'review';

/**
 * Review-screen estimate from typical happy-path token counts (design + 3 spec
 * passes + art reviews), each priced at its stage's model (or one model for
 * every stage). Labeled an estimate in the UI; returns null when a model has no
 * pricing row.
 */
export function estimateGenerationCost(
  models: string | Record<EstimateStage, string>,
  snapshot: PriceSnapshot,
  options: {
    platformerPoseJudges?: boolean;
    platformerBossJudge?: boolean;
    hshooterBossJudge?: boolean;
    hshooterEnemyJudge?: boolean;
    shooterBossJudge?: boolean;
    shooterEnemyJudge?: boolean;
    platformerEnemyJudge?: boolean;
    racingRosterJudge?: boolean;
    adventurePlayerIdentityJudge?: boolean;
    adventurePlayerSetJudge?: boolean;
    adventureBossJudge?: boolean;
    adventureEnemyJudge?: boolean;
    adventureObjectJudge?: boolean;
    /** platformer2: the one text call that picks the hero's library body. */
    heroBodyChoice?: boolean;
    /** shooter2: the one text call that describes everything it paints. */
    worldDescription?: boolean;
    /** fighter2: painted boards a text model looks at. */
    paintingChecks?: number;
    /** adventure2: its levels and cast are made without a text model. */
    madeRooms?: boolean;
  } = {},
): number | null {
  const judges: ProviderUsage[] = [
    ...(options.platformerPoseJudges
      ? [
          { input: 900, output: 350 }, // front-idle identity selection
          { input: 1200, output: 500 }, // run-pair selection
        ]
      : []),
    ...(options.platformerBossJudge
      ? [{ input: 1600, output: 1900 }] // story-art-to-gameplay boss selection + reasoning
      : []),
    ...(options.hshooterBossJudge
      ? [{ input: 1600, output: 1900 }] // H-scroll story-art-to-gameplay boss selection
      : []),
    ...(options.hshooterEnemyJudge
      ? [{ input: 2400, output: 2600 }] // one ten-candidate board selects the five-role H-scroll cast
      : []),
    ...(options.shooterBossJudge
      ? [{ input: 1600, output: 1900 }] // vertical story-art-to-gameplay boss selection
      : []),
    ...(options.shooterEnemyJudge
      ? [{ input: 2400, output: 2600 }] // one board selects the five-role vertical cast
      : []),
    ...(options.platformerEnemyJudge
      ? [{ input: 2200, output: 2800 }] // one board selects two candidates for all four enemies
      : []),
    ...(options.racingRosterJudge
      ? [
          { input: 900, output: 800 },
          { input: 1800, output: 1200 },
        ] // one five-strip board review with a JSON verdict
      : []),
    ...(options.adventurePlayerIdentityJudge
      ? [{ input: 1200, output: 900 }] // source-photo identity foundation selection
      : []),
    ...(options.adventurePlayerSetJudge
      ? [{ input: 2800, output: 3600 }] // complete movement/combat pose and equipment selection
      : []),
    ...(options.adventureBossJudge
      ? [{ input: 1800, output: 1000 }] // one four-candidate story-art-derived boss board
      : []),
    ...(options.adventureEnemyJudge
      ? [{ input: 2400, output: 2600 }] // one ten-candidate board selects a coherent five-role cast
      : []),
    ...(options.adventureObjectJudge
      ? [{ input: 2100, output: 2200 }] // one eight-candidate board selects four themed gameplay objects
      : []),
    ...(options.heroBodyChoice
      ? [{ input: 1500, output: 200 }] // platformer2: catalogue + brief -> one body id and reason
      : []),
  ];
  const typical: [EstimateStage, ProviderUsage][] = [
    ['design', { input: 5200, output: 1800 }],
    ...(options.madeRooms
      ? []
      : ([
          ['levels', { input: 7400, output: 4200 }],
          ['entities', { input: 6800, output: 3200 }],
        ] as [EstimateStage, ProviderUsage][])),
    ['music', { input: 5600, output: 2600 }],
    ...(options.worldDescription
      ? [['entities', { input: 3600, output: 6000 }] as [EstimateStage, ProviderUsage]]
      : []),
    ...judges.map((u): [EstimateStage, ProviderUsage] => ['review', u]),
    ...(options.paintingChecks
      ? [
          [
            'review',
            { input: 3200 * options.paintingChecks, output: 2000 * options.paintingChecks },
          ] as [EstimateStage, ProviderUsage],
        ]
      : []),
  ];
  let total = 0;
  for (const [stage, u] of typical) {
    const price = snapshot[typeof models === 'string' ? models : models[stage]];
    if (!price || !isTokenPrice(price)) return null;
    total += (u.input / 1e6) * price.inputPerM + (u.output / 1e6) * price.outputPerM;
  }
  return total;
}

export function formatUsd(v: number | null): string {
  if (v === null) return 'cost unavailable';
  return `$${v.toFixed(3)}`;
}

/** platformer2 drops today's generated player art: the happy path's five-pose
 * base set (3 front-idle candidates, side anchor, 6 run candidates, 3 jumps =
 * 13) plus the average action poses (4) counted in the platformer's total. */
export const PLATFORMER_PLAYER_IMAGES = 17;
/** platformer2's head step on a library body: about five boards, one image
 * edit and one face segmentation each on the happy path. */
export const PLATFORMER2_HEAD_BOARDS = 5;

/** Happy-path image edits for a platformer2 game (its segmentations are
 * priced separately, per SAM call). */
export function estimatePlatformer2ImageCount(hasPhoto: boolean): number {
  return estimateImageCount(hasPhoto, 'platformer') - PLATFORMER_PLAYER_IMAGES + PLATFORMER2_HEAD_BOARDS;
}

/** What a painter that takes several things on one picture saves: the eight
 * enemies come on two sheets, the boss's three stances on one, the four story
 * cards on one, and the items share theirs with the gate and its like. */
export const PLATFORMER2_SHEETS_SAVE = 12;

/** Happy-path returned image count. Fighter action states use two six-pose
 * sheets per roster member plus one shared two-panel arena sheet; rejected
 * cells and semantic retries cost extra. */
export function estimateImageCount(hasPhoto: boolean, archetype?: ArchetypeId): number {
  if (archetype === 'platformer') return hasPhoto ? 40 : 38;
  if (archetype === 'fighter') return hasPhoto ? 33 : 31;
  // Adventure adds three identity candidates, two six-pose sheets, and one
  // four-candidate boss board, one ten-candidate enemy-cast board, and one
  // eight-candidate themed-object board. With a photo, a successful full player set
  // replaces the three legacy head calls.
  if (archetype === 'adventure') return hasPhoto ? 16 : 14;
  // Both shooter orientations select from three locally validated craft
  // candidates. H-scroll additionally authors four stage panoramas and three
  // story-art-derived boss candidates, and one ten-candidate enemy-cast board.
  if (archetype === 'hshooter') return hasPhoto ? 18 : 16;
  if (archetype === 'shooter') return hasPhoto ? 18 : 16;
  // Racing gameplay calls: 5 craft strips + 3 panoramas + 6 scenery
  // objects + 1 material atlas (15), plus key art (1) and 4 story scenes.
  // A photo adds the portrait + defeat portrait (heads bake locally from
  // the portrait, never generated).
  if (archetype === 'racing') return hasPhoto ? 22 : 20;
  if (archetype === undefined) return hasPhoto ? 40 : 31;
  if (!hasPhoto) return 8;
  return 10;
}
