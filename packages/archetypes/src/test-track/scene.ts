// The test track in 3D: two worlds laid along one lap. The toys are there from
// the start; the game's own track, land and sky come piece by piece and spread
// out from the player, each world drawn only on its own side of the front
// between them. Once the front has passed everything in sight the toys are let
// go of, and what is left is drawn as any race is (../racing2/scene.ts).
//
// Everything that goes to the graphics chip while the player drives goes one
// piece a frame (`send`): on a Pi 3 each takes most of one.
import type { Racing2Liquid } from '@sparkade/shared';
import type { Land } from '../racing2/land';
import type { Mesh, Place } from '../racing2/mesh';
import type { Prop } from '../racing2/parts';
import {
  GLOW,
  RacingScene,
  type Painter,
  type SceneArt,
  type SkyArt,
  type Stretch,
  type Uv,
  type View,
  type World,
} from '../racing2/scene';
import type { CraftSheet } from '../racing2/sheet';
import type { Skin } from '../racing2/mesh';
import { SWELL_GLSL } from '../racing2/water';

/** A front further out than this has passed everything that is drawn. */
export const PASSED = 900;
/** The far view is a drum from -58 up to 96: the front rises past both. */
const SKY_ROSE = 104;

// The graphics chips of phones count roughly unless told otherwise, too roughly
// for a front 600 away.
const FINE = `
#ifdef GL_FRAGMENT_PRECISION_HIGH
#define FINE highp
#else
#define FINE mediump
#endif
uniform FINE vec4 q; varying FINE vec2 g;`;
const FOG = 'float d = max(0.0, gl_Position.w - f.x) * f.y; h = 1.0 - exp(-d*d);';
/** How far each point is from where the front started, and a number that differs
 * from place to place, to make its edge uneven. */
const FROM = 'g = vec2(distance(p.xz, q.xy), p.x*0.31 + p.z*0.17);';
/** One side of a round front of radius q.z: inside it with q.w 1, outside with
 * -1. Its edge glows. */
const FRONT = `
  FINE float e = q.z + (sin(g.y*2.3) + sin(g.y*5.1))*(1.0 + q.z*0.012) - g.x;
  if (e*q.w < 0.0) discard;
  float lit = 1.0 - smoothstep(0.0, 1.6 + g.x*0.05, abs(e));`;
const EDGE_LIGHT = 'lit*vec3(1.0,0.78,0.36)';

const CUT_VERTEX = `${FINE}
attribute vec3 p; attribute vec2 t; attribute vec4 c;
uniform mat4 m; uniform vec2 f; varying vec2 u; varying vec4 k; varying float h;
void main(){ gl_Position = m * vec4(p,1.0); u = t; k = vec4(c.rgb*2.0, c.a); ${FROM} ${FOG} }`;
const CUT_FRAGMENT = `${FINE}
precision mediump float;
uniform sampler2D s; uniform vec3 z; varying vec2 u; varying vec4 k; varying float h;
void main(){ ${FRONT}
  vec4 a = texture2D(s,u);
  gl_FragColor = vec4(mix(a.rgb*k.rgb, z, h) + ${EDGE_LIGHT}, 1.0); }`;
// Water moves up and down: the floor under it goes out of its way as the front,
// here `high`, passes over it.
const SINKS = `
  gl_Position = m * vec4(p.x, p.y - (1.0 - c.a)*255.0*2.2*smoothstep(-3.0, 9.0, high - g.x), p.z, 1.0);`;
const SUNK_VERTEX = CUT_VERTEX.replace('varying vec2 u;', 'uniform float high; varying vec2 u;')
  .replace(FROM, '')
  .replace('gl_Position = m * vec4(p,1.0);', FROM + SINKS);
// The new sky comes up over the old one, from the ground.
const RISE_VERTEX = CUT_VERTEX.replace(FROM, 'g = vec2(p.y, t.x*40.0);');
const RISE_FRAGMENT = `${FINE}
precision mediump float;
uniform sampler2D s; varying vec2 u; varying vec4 k; varying float h;
void main(){ float e = q.z + sin(g.y)*2.0 - g.x; if (e < 0.0) discard;
  float lit = (1.0 - smoothstep(0.0, 5.0, e))*0.8;
  gl_FragColor = vec4(texture2D(s,u).rgb*k.rgb + ${EDGE_LIGHT}, 1.0); }`;
const CUT_WATER_VERTEX = `${FINE}
attribute vec3 p; attribute vec2 t; attribute vec4 c;
uniform mat4 m; uniform vec2 f; uniform float time; uniform float high;
varying vec2 u; varying vec4 k; varying float h;
void main(){ float y = 0.0; vec2 slope = vec2(0.0);
  ${SWELL_GLSL}
  gl_Position = m * vec4(p.x, p.y + y*high*c.a, p.z, 1.0);
  u = t + vec2(0.013,0.03)*time;
  k = vec4(c.rgb*1.5*clamp(1.0 + dot(slope, vec2(5.5,-5.6))*high*c.a, 0.42, 1.7), 1.0);
  ${FROM} ${FOG} }`;

/** The game's own world, as much of it as is here. */
interface NextWorld {
  land: Land;
  liquid?: Racing2Liquid | undefined;
  tex: Partial<World['tex']>;
  props?: WebGLTexture;
  about?: Omit<SkyArt, 'sky'> & { wide?: number };
}
/** The game's racers, ready to take the robot's place. */
interface Racers {
  sheet: CraftSheet;
  craft: WebGLTexture;
  map?: WebGLTexture;
  /** For those that swim. */
  swims?: Painter & { map: WebGLTexture };
}
/** Something of the room's own that stands beside or across the track. */
export interface Thing {
  /** Where it is, for what is in front of what. */
  at(): Place;
  draw(scene: TrackScene): void;
}
type Corner = readonly [x: number, y: number, z: number];

export class TrackScene extends RacingScene {
  /** Where the front started, and how far out it is: of the track, of the land,
   * and how high it is in the sky. */
  readonly front = { x: 0, z: 0, track: 0, land: 0, rise: -200 };
  /** What the room has put up, drawn among everything else. */
  readonly things = new Set<Thing>();
  /** Scenery in the way of a board. */
  readonly hidden = new Set<Prop>();
  private next: NextWorld | null = null;
  private racers: Racers | null = null;
  private jobs: Array<() => void> = [];
  private cut: Painter;
  private rising: Painter;
  private cutWater: Painter | null = null;
  private nextWater: Painter | null = null;
  /** For the floor under it. */
  private sunk: Painter | null = null;
  private both: readonly Prop[] = [];
  private nextProps = new Set<Prop>();
  private oldHaze: SceneArt['haze'];

  constructor(land: Land, art: SceneArt, width?: number, height?: number) {
    super(land, art, width, height);
    this.cut = this.painter(CUT_VERTEX, CUT_FRAGMENT);
    this.rising = this.painter(RISE_VERTEX, RISE_FRAGMENT);
    this.oldHaze = art.haze;
  }

  // -------------------------------------------------- what comes in as it goes

  get sheetScale(): number {
    const { gl } = this;
    return gl.getParameter(gl.MAX_TEXTURE_SIZE) > 2048 ? 1 : 0.5;
  }
  /** One more piece goes to the chip. Give it a frame each. */
  send(): void {
    if (!this.lost) this.jobs.shift()?.();
  }
  /** Runs once all that was handed over before it is on the chip. */
  then(done: () => void): void {
    this.jobs.push(done);
  }

  /** The game's land: its track first, and later what stands around it. The
   * track may come again with that, lit by the painted sky. */
  follow(land: Land, liquid?: Racing2Liquid): void {
    this.next ??= { land, tex: {} };
    const { next } = this;
    next.liquid = liquid;
    // The lights of a city have no picture, only colours of their own.
    if (land.solids.some(({ skin }) => skin === 'light'))
      this.jobs.push(() => (next.tex.light ??= this.white()));
    if (land.surface === 'water' && !this.nextWater)
      this.jobs.push(
        () => (this.nextWater = this.waterPainter()),
        () => (this.cutWater = this.painter(CUT_WATER_VERTEX, CUT_FRAGMENT)),
        () => (this.sunk = this.painter(SUNK_VERTEX, CUT_FRAGMENT)),
      );
    for (const mesh of [
      land.road,
      ...land.strips,
      ...land.solids,
      ...(land.ground ? [land.ground] : []),
    ])
      this.jobs.push(() => {
        if (!this.meshes.has(mesh)) this.meshes.set(mesh, this.mesh(mesh, mesh.index));
      });
    this.jobs.push(() => {
      if (next.land === land) return;
      if (next.land.road !== land.road) this.forget(next.land.road);
      next.land = land;
    });
  }

  /** One of its pictures. */
  wear(name: 'sky' | Skin | 'props', picture: TexImageSource, wraps = true): void {
    const water = this.next?.land.surface === 'water';
    this.jobs.push(() => {
      const { gl, next } = this;
      if (!next) return;
      if (name === 'props')
        next.props = this.texture(this.fitted(picture), gl.CLAMP_TO_EDGE, gl.CLAMP_TO_EDGE);
      else next.tex[name] = this.surface(name, picture, { wraps, water });
    });
  }
  /** What is known of its sky and its scenery. */
  describe(about: NonNullable<NextWorld['about']>): void {
    this.jobs.push(() => {
      const { next } = this;
      if (!next) return;
      next.about = about;
      this.meshes.set('nextSky', this.skyMesh(about, next.land));
    });
  }
  /** Its racers. */
  dress(
    sheet: CraftSheet,
    craft: TexImageSource,
    wheels?: TexImageSource,
    depths?: TexImageSource,
  ): void {
    this.jobs.push(() => {
      const { gl } = this;
      const on = this.texture(this.fitted(craft), gl.CLAMP_TO_EDGE, gl.CLAMP_TO_EDGE);
      this.racers = { sheet, craft: on };
    });
    if (wheels || depths)
      this.jobs.push(() => {
        const { gl } = this;
        if (!this.racers) return;
        if (wheels) this.racers.map = this.wheelMap(wheels);
        if (depths) this.racers.swims = this.swimming(depths);
        // The robot's is the one that is looked at until it goes.
        if (!this.wheels) return;
        gl.activeTexture(gl.TEXTURE1);
        gl.bindTexture(gl.TEXTURE_2D, this.wheels.map);
        gl.activeTexture(gl.TEXTURE0);
      });
  }

  // ----------------------------------------------------------- what takes over

  /** The land has begun to spread: both worlds' scenery stands about. */
  spread(): void {
    const { land, next } = this;
    if (!next) return;
    this.nextProps = new Set(next.land.props);
    this.both = [...land.props, ...next.land.props];
  }
  /** The front has passed everything: only the game's world is left. */
  settle(): void {
    const { gl, next } = this;
    if (!next?.about) return;
    const old = { ...this.tex };
    for (const mesh of this.owned(this.land)) this.forget(mesh);
    this.forget('sky');
    this.meshes.set('sky', this.meshes.get('nextSky')!);
    this.meshes.delete('nextSky');
    this.land = next.land;
    const { liquid } = next;
    this.art = { ...this.art, ...next.about, ...(liquid ? { liquid } : {}) };
    this.tex = { ...this.tex, ...next.tex, ...(next.props ? { props: next.props } : {}) };
    for (const name of Object.keys(old) as (keyof typeof old)[])
      if (old[name] !== this.tex[name]) gl.deleteTexture(old[name] ?? null);
    this.water = this.nextWater;
    this.next = null;
    this.both = [];
  }
  /** The robot becomes the player's racer. */
  change(): void {
    const { gl, racers } = this;
    if (!racers) return;
    gl.deleteTexture(this.tex.craft);
    this.tex.craft = racers.craft;
    this.art = { ...this.art, sheet: racers.sheet };
    this.shown.clear();
    if (this.wheels) {
      gl.deleteTexture(this.wheels.map);
      this.wheels = racers.map ? { ...this.wheels, map: racers.map } : null;
    }
    this.swims = racers.swims ?? null;
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, racers.map ?? racers.swims?.map ?? null);
    gl.activeTexture(gl.TEXTURE0);
    this.racers = null;
  }

  private owned({ road, strips, solids, ground }: Land): Mesh[] {
    return [road, ...strips, ...solids, ...(ground ? [ground] : [])];
  }
  private forget(key: Mesh | 'sky'): void {
    const { gl } = this;
    const mesh = this.meshes.get(key);
    if (!mesh) return;
    gl.deleteBuffer(mesh.v);
    gl.deleteBuffer(mesh.i);
    this.meshes.delete(key);
  }

  // ------------------------------------------------------------------- drawing

  protected override solids(view: View, stretch: Stretch, time: number, high: number): void {
    const { gl, next, front, land, tex } = this;
    if (!next?.tex.road || front.track <= 0) return super.solids(view, stretch, time, high);
    const old: World = { land, tex };
    // A piece that never came is stood in for by what the toys had.
    const own: World = { land: next.land, tex: { ...tex, ...next.tex } };
    const { x, z } = front;
    const side = (at: Painter['at'], out: number, which: 1 | -1) =>
      gl.uniform4f(at.q, x, z, out, which);
    const ownHaze = next.about?.haze ?? this.oldHaze;
    const hazeAt = front.land > 60 ? ownHaze : this.oldHaze;

    const parting = front.track < PASSED;
    if (parting) {
      side(this.use(this.cut, this.oldHaze), front.track, -1);
      gl.bindTexture(gl.TEXTURE_2D, tex.road);
      this.track(land, stretch);
    }
    const water = next.land.surface === 'water';
    const painter = water
      ? ((parting ? this.cutWater : this.nextWater) ?? this.cut)
      : parting
        ? this.cut
        : this.land3d;
    const at = this.use(painter, hazeAt);
    side(at, front.track, 1);
    if (water) this.flowing(at, time, high, next.liquid);
    gl.bindTexture(gl.TEXTURE_2D, own.tex.road);
    this.track(next.land, stretch);

    const spreads = front.land > 0 && !!next.about;
    // The toys' floor, as far as it is still there.
    const floor = water ? this.sunk : null;
    if (floor || (spreads && front.land < PASSED)) {
      const under = this.use(floor ?? this.cut, this.oldHaze);
      side(under, spreads ? front.land : -10, -1);
      if (floor) gl.uniform1f(under.high, front.track);
    } else if (!spreads) this.use(this.land3d, this.oldHaze);
    if (!spreads || front.land < PASSED) this.around(old, view, stretch);
    if (!spreads) {
      this.farView(view, this.use(this.land3d, this.oldHaze), 'sky', tex.sky);
      return;
    }
    if (front.land < PASSED) {
      const over = this.use(this.cut, ownHaze);
      side(over, front.land, 1);
      this.beside(own, stretch);
      // What lies far below shows through the hole in the floor as far as one
      // can see: the floor itself hides the rest.
      if (next.land.whole) side(over, PASSED * 3, 1);
      this.lying(own, view);
    } else {
      this.use(this.land3d, ownHaze);
      this.around(own, view, stretch);
    }
    if (front.rise < SKY_ROSE)
      this.farView(view, this.use(this.land3d, this.oldHaze), 'sky', tex.sky);
    const risen = next.land.whole ? Math.max(front.rise, -4) : front.rise;
    if (risen > -60) {
      const up = this.use(this.rising, ownHaze);
      gl.uniform4f(up.q, 0, 0, risen, 0);
      this.farView(view, up, 'nextSky', own.tex.sky);
    }
    // What is drawn over all this fades into the world it stands in.
    this.use(this.land3d, hazeAt);
  }

  protected override get standing(): readonly Prop[] {
    return this.both.length ? this.both : this.land.props;
  }
  /** All the scenery there is now, of both worlds. */
  get props(): readonly Prop[] {
    return this.standing;
  }
  protected override grown(prop: Prop): number {
    if (this.hidden.has(prop)) return 0;
    if (!this.both.length) return 1;
    const { x, z, land } = this.front;
    const out = land - Math.hypot(prop.x - x, prop.z - z);
    if (!this.nextProps.has(prop)) return Math.min(1, -out / 9);
    const k = Math.min(1, out / 26);
    // It comes up a little too large, and settles.
    return k <= 0 ? 0 : k * (2.2 - 1.2 * k);
  }
  protected override prop(prop: Prop, grown: number, time: number): void {
    const { next } = this;
    if (next?.props && this.nextProps.has(prop))
      super.prop(prop, grown, time, {
        picture: next.props,
        wide: next.about?.wide,
        floats: next.land.whole,
      });
    else super.prop(prop, grown, time);
  }
  protected override more(_time: number, add: (at: Place, draw: () => void) => void): void {
    for (const thing of this.things) add(thing.at(), () => thing.draw(this));
  }

  // --------------------------------------------------------- for what is put up

  /** A picture of the room's own. Its sides are powers of two. */
  picture(source: TexImageSource): WebGLTexture {
    const { gl } = this;
    return this.texture(source, gl.CLAMP_TO_EDGE, gl.CLAMP_TO_EDGE);
  }
  drop(picture: WebGLTexture): void {
    this.gl.deleteTexture(picture);
  }
  /** Four corners in the world: low left, low right, high left, high right. */
  quad(
    picture: WebGLTexture,
    corners: readonly [Corner, Corner, Corner, Corner],
    [left, top, right, low]: Uv,
    light: readonly [number, number, number, number] = [1, 1, 1, 1],
  ): void {
    const [a, b, c, d] = corners;
    this.vertex(...a, left, low, light);
    this.vertex(...b, right, low, light);
    this.vertex(...c, left, top, light);
    this.vertex(...d, right, top, light);
    this.run(picture);
  }
  /** Light round a place, facing the eye; it adds to what is behind it. */
  light(at: Place, size: number, [r, g, b]: readonly [number, number, number]): void {
    this.facing(this.tex.props, at, size, size, 0, GLOW, [r, g, b, 0]);
  }
  /** One of the toys, facing the eye and turned by `turn` about its middle. */
  toy(at: Place, size: number, turn: number, uv: Uv): void {
    this.facing(this.tex.props, at, size, size, turn, uv, [1, 1, 1, 1]);
  }
  private facing(
    picture: WebGLTexture,
    { x, y, z }: Place,
    w: number,
    h: number,
    turn: number,
    uv: Uv,
    tint: readonly [number, number, number, number],
  ): void {
    const { right, up } = this;
    const [c, s] = [Math.cos(turn), Math.sin(turn)];
    const corner = (i: number, j: number): Corner => {
      const [a, b] = [((i * c - j * s) * w) / 2, ((i * s + j * c) * h) / 2];
      return [x + right.x * a + up.x * b, y + right.y * a + up.y * b, z + right.z * a + up.z * b];
    };
    this.quad(picture, [corner(-1, -1), corner(1, -1), corner(-1, 1), corner(1, 1)], uv, tint);
  }
  /** Light lying on the track. */
  pool(s: number, long: number, half: number, k: number): void {
    this.patch(s, long, 0, half, 0.06, 0, [k, k * 0.86, k * 0.55, 0], undefined, [...GLOW]);
    this.run(this.tex.props);
  }

  override dispose(): void {
    const { gl, next } = this;
    this.jobs = [];
    for (const texture of [
      ...Object.values(next?.tex ?? {}),
      next?.props,
      this.racers?.craft,
      this.racers?.map,
    ])
      if (texture) gl.deleteTexture(texture);
    super.dispose();
  }
}
