// Small toys standing on the toy track, to be sent flying. They stand up again
// for the next lap.
import type { Land } from '../racing2/land';
import type { Place } from '../racing2/mesh';
import type { Uv } from '../racing2/scene';
import { TOYS } from './art';
import type { Thing, TrackScene } from './scene';

const uvOf = (cell: number): Uv => [cell / 4 + 0.002, 0.004, (cell + 1) / 4 - 0.002, 0.498];
/** Rows across the track: how far along the lap, how far across, and which toy.
 * Each row leaves a way past for who would rather not. */
const ROWS: readonly (readonly [
  share: number,
  spots: readonly number[],
  toy: keyof typeof TOYS,
])[] = [
  [0.07, [-1.6, 0, 1.6], 'crate'],
  [0.16, [-3.4, -1.9], 'nut'],
  [0.21, [1.9, 3.4], 'nut'],
  [0.31, [2.2], 'duck'],
  [0.36, [-2.2], 'duck'],
  [0.46, [-0.9, 0.9, 2.7], 'crate'],
  [0.57, [-3.2, -1.7, 1.7, 3.2], 'spring'],
  [0.68, [0], 'duck'],
  [0.74, [-2.8, -1.2], 'crate'],
  [0.79, [1.2, 2.8], 'crate'],
  [0.9, [-1, 1], 'spring'],
];
const SIZE = 1.7;
const FALL = 34;
/** Seen from this far ahead, and gone this far behind. */
const NEAR = [-14, 230] as const;

class Skittle implements Thing {
  private place: Place;
  private v = { x: 0, y: 0, z: 0 };
  private turn = 0;
  private spin = 0;
  hit = false;
  constructor(
    readonly s: number,
    readonly x: number,
    private uv: Uv,
    private home: Place,
    /** How much of it is still there, by where it is. */
    private grown: (at: Place) => number,
  ) {
    this.place = { ...home };
  }
  at(): Place {
    return this.place;
  }
  draw(scene: TrackScene): void {
    const k = Math.max(0, Math.min(1, this.grown(this.place)));
    if (!k) return;
    const { x, y, z } = this.place;
    scene.toy({ x, y: y - (SIZE * (1 - k)) / 2, z }, SIZE * k, this.turn, this.uv);
  }
  stand(): void {
    this.hit = false;
    this.place = { ...this.home };
    this.turn = 0;
  }
  knock(
    speed: number,
    across: number,
    f: { fx: number; fz: number; rx: number; rz: number },
  ): void {
    this.hit = true;
    const on = speed * (0.75 + Math.random() * 0.35);
    const out = across * 7 + (Math.random() - 0.5) * 7;
    this.v = { x: f.fx * on + f.rx * out, y: 9 + Math.random() * 7, z: f.fz * on + f.rz * out };
    this.spin = (Math.random() < 0.5 ? -1 : 1) * (5 + Math.random() * 9);
  }
  fly(dt: number): void {
    const { place, v } = this;
    v.y -= FALL * dt;
    place.x += v.x * dt;
    place.y += v.y * dt;
    place.z += v.z * dt;
    this.turn += this.spin * dt;
    if (place.y > this.home.y || v.y > 0) return;
    // It bounces, slower each time.
    place.y = this.home.y;
    v.y *= -0.45;
    v.x *= 0.6;
    v.z *= 0.6;
    this.spin *= 0.6;
  }
}

export class Skittles {
  private all: Skittle[];
  /** How many have been sent flying. */
  count = 0;

  constructor(
    land: Land,
    private length: number,
    private scene: TrackScene,
    grown: (at: Place) => number,
  ) {
    this.all = ROWS.flatMap(([share, spots, toy]) =>
      spots.map((x) => {
        const s = share * length;
        return new Skittle(s, x, uvOf(TOYS[toy]), land.at(s, x, SIZE / 2), grown);
      }),
    );
  }

  /** Whether one was hit in this step. */
  step(
    dt: number,
    me: { s: number; x: number; speed: number },
    land: Land,
    reach: number,
  ): boolean {
    const { length, scene } = this;
    let any = false;
    for (const one of this.all) {
      let gap = (one.s - me.s) % length;
      if (gap < -length / 2) gap += length;
      else if (gap > length / 2) gap -= length;
      const near = gap > NEAR[0] && gap < NEAR[1];
      if (one.hit) {
        one.fly(dt);
        if (gap > NEAR[1] || gap < -120) one.stand();
      } else if (Math.abs(gap) < 1.8 && Math.abs(one.x - me.x) < reach && Math.abs(me.speed) > 6) {
        one.knock(me.speed, Math.sign(one.x - me.x || 1), land.frame(one.s));
        this.count++;
        any = true;
      }
      if (near || one.hit) scene.things.add(one);
      else scene.things.delete(one);
    }
    return any;
  }

  /** The toys are gone from the track for good. */
  clear(): void {
    for (const one of this.all) this.scene.things.delete(one);
    this.all = [];
  }
}
