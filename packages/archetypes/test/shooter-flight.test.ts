import { describe, expect, it } from 'vitest';
import type { InputSnapshot } from '@sparkade/engine';
import { LOGICAL_BUTTONS } from '@sparkade/shared';
import {
  DOUBLE_TAP_S,
  LEAN_DEG,
  ROLL_DISTANCE,
  ROLL_REST_S,
  ROLL_S,
  ShooterFlight,
  rollFrame,
} from '../src/shooter/flight';
import { flyoverTravel } from '../src/shooter/flyover';

const DT = 1 / 60;
type Dir = 'LEFT' | 'RIGHT' | null;

function pad(held: Dir, pressed: Dir = null): InputSnapshot {
  return Object.fromEntries(
    LOGICAL_BUTTONS.map((b) => [b, { held: b === held, pressed: b === pressed, released: false }]),
  ) as InputSnapshot;
}
/** Holds a direction for `s` seconds, pressed on the first step. */
function hold(flight: ShooterFlight, dir: Dir, s: number): number {
  let started = 0;
  for (let n = 0; n < Math.round(s / DT); n++)
    started ||= flight.step(DT, pad(dir, n === 0 ? dir : null));
  return started;
}

describe('shooter flight', () => {
  it('shows a lean one way as the mirror image of the other', () => {
    expect(rollFrame(0)).toEqual({ frame: 0, mirror: false });
    expect(rollFrame(45)).toEqual({ frame: 2, mirror: false });
    expect(rollFrame(-45)).toEqual({ frame: 2, mirror: true });
    expect(rollFrame(180)).toEqual({ frame: 8, mirror: false });
    expect(rollFrame(270)).toEqual({ frame: 4, mirror: true });
    expect(rollFrame(359)).toEqual({ frame: 0, mirror: false });
  });

  it('leans while steering and levels out after', () => {
    const flight = new ShooterFlight();
    hold(flight, 'RIGHT', 0.5);
    expect(flight.degrees).toBeGreaterThan(LEAN_DEG * 0.95);
    expect(flight.rolling).toBe(0);
    hold(flight, null, 0.5);
    expect(Math.abs(flight.degrees)).toBeLessThan(1);
  });

  it('rolls once right round on a double tap, and carries the ship its distance', () => {
    const flight = new ShooterFlight();
    hold(flight, 'LEFT', 0.06);
    hold(flight, null, 0.06);
    expect(flight.step(DT, pad('LEFT', 'LEFT'))).toBe(-1);
    let moved = 0;
    const frames = new Set<number>();
    while (flight.rolling) {
      moved += flight.rollSpeed * DT;
      frames.add(rollFrame(flight.degrees).frame);
      flight.step(DT, pad(null));
    }
    expect(-moved).toBeGreaterThan(ROLL_DISTANCE * 0.93);
    expect(-moved).toBeLessThan(ROLL_DISTANCE * 1.07);
    expect(frames.has(8)).toBe(true);
  });

  it('does not roll on slow taps, one tap each way, or before it has rested', () => {
    const slow = new ShooterFlight();
    hold(slow, 'RIGHT', 0.05);
    hold(slow, null, DOUBLE_TAP_S);
    expect(hold(slow, 'RIGHT', 0.05)).toBe(0);

    const weave = new ShooterFlight();
    hold(weave, 'RIGHT', 0.05);
    hold(weave, 'LEFT', 0.05);
    expect(hold(weave, 'RIGHT', 0.05)).toBe(0);

    const eager = new ShooterFlight();
    const doubleTap = () => {
      hold(eager, 'RIGHT', 0.05);
      hold(eager, null, 0.05);
      return hold(eager, 'RIGHT', 0.05);
    };
    expect(doubleTap()).toBe(1);
    hold(eager, null, ROLL_S);
    expect(doubleTap()).toBe(0);
    hold(eager, null, ROLL_REST_S);
    expect(doubleTap()).toBe(1);
  });
});

describe('shooter flyover', () => {
  const painting = { width: 1024, height: 11008 };
  it('flies the whole painting in the level and never past its end', () => {
    const length = 11008 - 600;
    expect(flyoverTravel(painting, 1024, 600, 0, 90)).toBe(0);
    expect(flyoverTravel(painting, 1024, 600, 45, 90)).toBeCloseTo(length / 2, 0);
    let last = 0;
    for (let t = 0; t < 400; t += 0.5) {
      const travel = flyoverTravel(painting, 1024, 600, t, 90);
      expect(travel).toBeGreaterThanOrEqual(last);
      expect(travel).toBeLessThanOrEqual(length);
      last = travel;
    }
  });
});
