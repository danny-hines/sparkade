import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { shellInput } from '../src/shell-input';

describe('shell input native activity', () => {
  beforeEach(() => vi.useFakeTimers({ now: 1_000_000 }));
  afterEach(() => vi.useRealTimers());

  it('counts native interactions (typing/clicks) as someone being there', () => {
    shellInput.pokeActivity();
    expect(shellInput.lastInputAt).toBe(1_000_000);
    vi.advanceTimersByTime(5000);
    expect(shellInput.lastInputAt).toBe(1_000_000);
    shellInput.pokeActivity();
    expect(shellInput.lastInputAt).toBe(1_005_000);
  });
});
