// The swell a race on water rides on: a few long waves crossing the whole
// world. The same sum is worked out twice, here for the racers and in the
// drawing of the water, so what is ridden is what is seen.
export interface Swell {
  /** Direction and closeness of the crests, on the plane. */
  x: number;
  z: number;
  /** How fast it travels, and its share of the full height. */
  speed: number;
  size: number;
  from: number;
}
/** Full height of the swell in a race. */
export const SWELL = 1.5;
export const SWELLS: readonly Swell[] = [
  // Three directions, so whichever way the course turns some of them are met
  // head on: only those throw a racer off the water.
  { x: 0.066, z: 0.042, speed: 1.8, size: 0.38, from: 0 },
  { x: -0.055, z: 0.071, speed: 2.1, size: 0.34, from: 1.3 },
  { x: 0.012, z: -0.085, speed: 1.9, size: 0.34, from: 4.1 },
];
/** How high the water stands above its rest at a place, `high` being the full
 * height of the swell there. */
export function swellAt(x: number, z: number, time: number, high: number): number {
  let y = 0;
  for (const w of SWELLS) y += w.size * Math.sin(x * w.x + z * w.z + time * w.speed + w.from);
  return y * high;
}
const f = (v: number) => v.toFixed(4);
/** GLSL: adds the height to `y` and the slope across the plane to `slope`. */
export const SWELL_GLSL = SWELLS.map(
  (w, i) => `float a${i} = p.x*${f(w.x)} + p.z*${f(w.z)} + time*${f(w.speed)} + ${f(w.from)};
  y += ${f(w.size)}*sin(a${i}); slope += vec2(${f(w.x)},${f(w.z)})*${f(w.size)}*cos(a${i});`,
).join('\n  ');
