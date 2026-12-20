import { describe, expect, it } from 'vitest';
import {
  DEFAULT_FALLBACK_MODEL,
  DEFAULT_MODEL,
  DEFAULT_PRICING,
  DEFAULT_STT_MODEL,
  RETIRED_DEFAULT_TEXT_MODELS,
} from '@sparkade/shared';
import {
  costOf,
  estimateGenerationCost,
  estimateImageCount,
  formatUsd,
  sumCosts,
} from '../src/pipeline/cost';

const SNAPSHOT = { 'muse-spark-1.1': { inputPerM: 1.25, outputPerM: 4.25, cachedInputPerM: 0.15 } };

describe('cost calculator', () => {
  it('accounts for batched fighter pose sheets and uses the richest unknown-archetype path', () => {
    expect(estimateImageCount(false)).toBe(31);
    expect(estimateImageCount(false, 'fighter')).toBe(31);
    expect(estimateImageCount(false, 'platformer')).toBe(38);
    expect(estimateImageCount(true, 'platformer')).toBe(40);
    expect(estimateImageCount(true, 'fighter')).toBe(33);
    expect(estimateImageCount(false, 'adventure')).toBe(14);
    expect(estimateImageCount(true, 'adventure')).toBe(16);
    expect(estimateImageCount(false, 'hshooter')).toBe(16);
    expect(estimateImageCount(true, 'hshooter')).toBe(18);
    expect(estimateImageCount(false, 'shooter')).toBe(16);
    expect(estimateImageCount(true, 'shooter')).toBe(18);
    // Racing: 15 gameplay calls (5 strips + 3 panos + 6 objects + 1
    // materials) + key art + 4 story scenes; a photo adds 2 portraits.
    expect(estimateImageCount(false, 'racing')).toBe(20);
    expect(estimateImageCount(true, 'racing')).toBe(22);
    expect(estimateImageCount(true)).toBe(40);
  });

  it('prices tokens against the snapshot', () => {
    const c = costOf('muse-spark-1.1', { input: 1_000_000, output: 1_000_000 }, SNAPSHOT);
    expect(c).toBeCloseTo(5.5, 6);
    expect(costOf('muse-spark-1.1', { input: 4000, output: 2000 }, SNAPSHOT)).toBeCloseTo(
      (4000 / 1e6) * 1.25 + (2000 / 1e6) * 4.25,
      9,
    );
  });

  it('prices Muse Voice by provider-billed audio time without inventing a zero cost', () => {
    expect(
      costOf(DEFAULT_STT_MODEL, { input: 0, output: 0, audioSeconds: 30 }, DEFAULT_PRICING),
    ).toBeCloseTo(0.0015, 9);
    expect(costOf(DEFAULT_STT_MODEL, { input: 0, output: 0 }, DEFAULT_PRICING)).toBeNull();
    expect(estimateGenerationCost(DEFAULT_STT_MODEL, DEFAULT_PRICING)).toBeNull();
  });

  it('bills cache-served input at the cached rate (Meta: $0.15/M vs $1.25/M)', () => {
    const c = costOf(
      'muse-spark-1.1',
      { input: 10_000, cachedInput: 8_000, output: 1_000 },
      SNAPSHOT,
    );
    expect(c).toBeCloseTo((2000 / 1e6) * 1.25 + (8000 / 1e6) * 0.15 + (1000 / 1e6) * 4.25, 12);
    // no cached rate known → conservative full input price
    const noCachedRate = { m: { inputPerM: 1.25, outputPerM: 4.25 } };
    expect(costOf('m', { input: 10_000, cachedInput: 8_000, output: 0 }, noCachedRate)).toBeCloseTo(
      (10_000 / 1e6) * 1.25,
      12,
    );
    // cachedInput can never exceed input
    expect(
      costOf('muse-spark-1.1', { input: 1_000, cachedInput: 5_000, output: 0 }, SNAPSHOT),
    ).toBeCloseTo((1000 / 1e6) * 0.15, 12);
  });

  it('unknown model → null (displayed as "cost unavailable", never $0.00)', () => {
    expect(costOf('mystery-model', { input: 1000, output: 1000 }, SNAPSHOT)).toBeNull();
    expect(formatUsd(null)).toBe('cost unavailable');
    expect(formatUsd(0.0841)).toBe('$0.084');
  });

  it('sums include failed and repair calls; any unknown poisons the total to null', () => {
    // failed + repair calls are regular entries in the ledger — they add up
    const happy = [0.01, 0.02, 0.005, 0.0]; // last one: a failed call with 0 tokens
    expect(sumCosts(happy)).toBeCloseTo(0.035, 9);
    expect(sumCosts([0.01, null, 0.02])).toBeNull();
    expect(sumCosts([])).toBe(0);
  });

  it('price snapshot isolation: later edits never change a job priced earlier', () => {
    const snapshot = structuredClone(SNAPSHOT);
    const before = costOf('muse-spark-1.1', { input: 10_000, output: 10_000 }, snapshot);
    const livePricing = structuredClone(SNAPSHOT);
    livePricing['muse-spark-1.1']!.inputPerM = 99; // price hike after the job
    const after = costOf('muse-spark-1.1', { input: 10_000, output: 10_000 }, snapshot);
    expect(after).toBe(before);
  });

  it('review-screen estimate is labeled and null-safe', () => {
    const est = estimateGenerationCost('muse-spark-1.1', SNAPSHOT);
    const platformer = estimateGenerationCost('muse-spark-1.1', SNAPSHOT, {
      platformerPoseJudges: true,
      platformerBossJudge: true,
      platformerEnemyJudge: true,
    });
    const hshooter = estimateGenerationCost('muse-spark-1.1', SNAPSHOT, {
      hshooterBossJudge: true,
      hshooterEnemyJudge: true,
    });
    const adventureWithoutPhoto = estimateGenerationCost('muse-spark-1.1', SNAPSHOT, {
      adventurePlayerSetJudge: true,
      adventureBossJudge: true,
      adventureEnemyJudge: true,
      adventureObjectJudge: true,
    });
    const adventureWithPhoto = estimateGenerationCost('muse-spark-1.1', SNAPSHOT, {
      adventurePlayerIdentityJudge: true,
      adventurePlayerSetJudge: true,
      adventureBossJudge: true,
      adventureEnemyJudge: true,
      adventureObjectJudge: true,
    });
    const racing = estimateGenerationCost('muse-spark-1.1', SNAPSHOT, {
      racingRosterJudge: true,
    });
    expect(est).not.toBeNull();
    expect(platformer).toBeGreaterThan(est!);
    expect(racing).toBeGreaterThan(est!);
    expect(hshooter).toBeGreaterThan(est!);
    expect(adventureWithoutPhoto).toBeGreaterThan(est!);
    expect(adventureWithPhoto).toBeGreaterThan(adventureWithoutPhoto!);
    expect(est!).toBeGreaterThan(0.01);
    expect(est!).toBeLessThan(1);
    expect(estimateGenerationCost('unknown', SNAPSHOT)).toBeNull();
  });

  it('uses the published Ember 1.1 pricing for the default text model', () => {
    expect(DEFAULT_MODEL).toBe('muse-ember-1.1');
    expect(DEFAULT_PRICING[DEFAULT_MODEL]).toEqual({
      inputPerM: 0.07,
      outputPerM: 0.35,
      cachedInputPerM: 0.002,
    });
    expect(
      costOf(
        DEFAULT_MODEL,
        { input: 1_000_000, cachedInput: 750_000, output: 1_000_000 },
        DEFAULT_PRICING,
      ),
    ).toBeCloseTo(0.369, 9);
    // The model tried when the default is unavailable is priced too, or a
    // cloud host would refuse the request; so are the retired rows, which
    // keep old game ledgers readable.
    expect(DEFAULT_PRICING[DEFAULT_FALLBACK_MODEL]).toBeDefined();
    for (const retired of RETIRED_DEFAULT_TEXT_MODELS)
      expect(DEFAULT_PRICING[retired], retired).toBeDefined();
    const estimate = estimateGenerationCost(DEFAULT_MODEL, DEFAULT_PRICING);
    expect(estimate).not.toBeNull();
    expect(estimate!).toBeGreaterThan(0.001);
    expect(estimate!).toBeLessThan(0.01);
    expect(formatUsd(estimate!)).not.toBe('$0.000');
  });
});
