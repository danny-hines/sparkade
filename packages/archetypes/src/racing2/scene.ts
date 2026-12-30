// Draws a V2 course in real 3D on a WebGL canvas, which the game then lays
// under its 2D HUD. WebGL 1 only and textures no larger than 2048, because the
// Pi 3 cabinet's graphics chip offers no more.
import {
  RACING2_DEPTHS,
  RACING2_LUGS_COUNTED,
  type Racing2City,
  type Racing2Liquid,
  type Racing2Thing,
} from '@sparkade/shared';
import { LARGE, type SkyBody } from './drift';
import type { Land } from './land';
import { VERTEX_BYTES, type Mesh, type Place, type RingMesh, type Skin, type Solid } from './mesh';
import type { Prop } from './parts';
import { PLAIN_WATER, type Setting } from './settings';
import { craftView, onCraft, type CraftSheet, type CraftView } from './sheet';
import { SWELL_GLSL, swellAt } from './water';

/** The far view of one race. */
export interface SkyArt {
  sky: TexImageSource;
  haze: readonly [number, number, number];
  /** How far down the painting its horizon is, and its height over its width;
   * left out, 0.7 and a quarter. */
  horizon?: number;
  skyTall?: number;
  /** Planets painted in it. */
  bodies?: readonly SkyBody[];
  /** The light it casts on the land, in place of the setting's own. */
  light?: Pick<Setting, 'sun' | 'shade'>;
  /** Whether its two ends meet; if not it goes round as itself and its mirror. */
  wraps?: boolean;
}
export interface SceneArt extends SkyArt {
  /** What is raced on: a road, a trail, or water. */
  road: TexImageSource;
  ground: TexImageSource;
  /** What stands beside the track: rock, building fronts, a wall, a rail. */
  rock: TexImageSource;
  /** What its other kind of place is made of; see `Skin`. */
  inner: TexImageSource;
  /** Still water beside or under the track; left out, the ground's picture. */
  water?: TexImageSource;
  /** Its water was painted for this place, and is not tinted to suit it. */
  ownWater?: boolean;
  /** What flows here, where that is not water. */
  liquid?: Racing2Liquid;
  /** How its city is built, and what the walls of its towers are covered with. */
  city?: Racing2City;
  towers?: TexImageSource;
  /** A sheet of many things, instead of the few on `props`. */
  things?: {
    picture: TexImageSource;
    size: readonly [w: number, h: number];
    list: readonly Racing2Thing[];
  };
  /** 4 x 2 cells: four standing things; then a wide one two cells across, a glow
   * and a shadow in one cell, and a fifth standing thing. */
  props: TexImageSource;
  /** Every racer from behind at a few angles, and where each is on it. */
  craft: TexImageSource;
  sheet: CraftSheet;
  /** Where their wheels are, laid out as they are: how far round in red, the
   * tread in green, the side in blue. Left out, nothing on them turns. */
  wheels?: TexImageSource;
  /** How high each point of a swimmer is, laid out as they are, in red, and how
   * far forward in green: what of it the water covers. See `RACING2_DEPTHS`. */
  depths?: TexImageSource;
  /** Puffs, spray, marks, buoys and hurdles; see `BITS`. */
  bits: TexImageSource;
  pad: TexImageSource;
  /** Height of the wide picture over its width. */
  wide?: number;
}
export interface View {
  eye: Place;
  look: Place;
  roll: number;
  /** V1's focal length: 390 is its normal view, less is wider. */
  focal: number;
}
export interface CraftPose extends Place {
  fx: number;
  fz: number;
  rx: number;
  rz: number;
  /** Slope of the road along the lap, and its lean across. */
  grade: number;
  bank: number;
  yaw: number;
  roll: number;
  cell: number;
  /** 0 to 1: how hard the engines burn, and whether they glow at all when idle. */
  burn: number;
  idle: boolean;
  /** Height of the racer's foot above the ground, which is what `y` gives. */
  lift: number;
  /** How far its body leans, -1 to 1, and the step of its stride. */
  hang: number;
  frame: number;
  /** Half the width and length of its shadow. */
  shade: readonly [number, number];
  /** How far its wheels have rolled, in lugs of their tread, and how clearly
   * those are seen, 0 to 1. */
  spin: number;
  tread: number;
  /** 0 to 1: fades out a rival that would fill the view from right behind. */
  seen: number;
  /** For one that lies in the water: how high that stands on it, how much higher
   * for each unit to its right, and how hard it is parted, 0 to 1. */
  water?: { level: number; tilt: number; wash: number };
}
/** Pieces of the bits picture, as left, top, right, bottom. */
const bit = (x: number, y: number, w: number, h: number) =>
  [(x + 1) / 1024, (y + 1) / 512, (x + w - 1) / 1024, (y + h - 1) / 512] as const;
export const BITS = {
  puff: bit(0, 0, 256, 256),
  cloud: bit(256, 0, 256, 256),
  spray: bit(512, 0, 256, 256),
  buoy: bit(768, 0, 256, 256),
  hurdle: bit(0, 256, 512, 160),
  foam: bit(512, 256, 128, 256),
  mark: bit(640, 256, 128, 128),
  spark: bit(640, 384, 128, 128),
  ring: bit(768, 256, 256, 256),
} as const;
type Tint = readonly [r: number, g: number, b: number, a: number];
/** Something small in the air, always facing the eye. `glow` adds its light. */
export interface Speck extends Place {
  size: number;
  cell: keyof typeof BITS;
  tint: Tint;
  glow?: boolean;
  flip?: boolean;
}
/** Something standing on the track. */
export interface Post extends Place {
  w: number;
  h: number;
  cell: keyof typeof BITS;
}
/** A band laid along the ground: a tyre mark, or the wake behind a boat. */
export interface Band {
  cell: keyof typeof BITS;
  tint: Tint;
  points: ReadonlyArray<
    Place & { rx: number; rz: number; half: number; alpha: number; along: number }
  >;
}
export interface Extras {
  specks: readonly Speck[];
  posts: readonly Post[];
  bands: readonly Band[];
  /** Full height of the swell now, on water. */
  high: number;
}

/** Steps of a roll by two lugs, after which the wheels look the same again, and
 * of how clearly their tread is seen. */
const SPIN_STEPS = 128;
const TREAD_STEPS = 16;
/** Size of a lug, in the units racers are made in. */
const LUG = 0.26;

const VERTEX = `
attribute vec3 p; attribute vec2 t; attribute vec4 c;
uniform mat4 m; uniform vec2 f; varying vec2 u; varying vec4 k; varying float h;
void main(){ gl_Position = m * vec4(p,1.0); u = t; k = vec4(c.rgb*2.0, c.a);
  float d = max(0.0, gl_Position.w - f.x) * f.y; h = 1.0 - exp(-d*d); }`;
const FRAGMENT = `
precision mediump float;
uniform sampler2D s; uniform vec3 z; varying vec2 u; varying vec4 k; varying float h;
void main(){ vec4 a = texture2D(s,u); float o = a.a*k.a;
  gl_FragColor = vec4(mix(a.rgb*k.rgb, z*a.a, h*step(0.004,k.a)), o); }`;

// Racers with wheels: over the smooth tyres they were painted with goes a tread
// that rolls, and light that goes round with the side of the wheel. How far it
// has rolled and how clear it is come in the whole part of where to look.
const WHEEL_VERTEX = `
attribute vec3 p; attribute vec2 t; attribute vec4 c;
uniform mat4 m; uniform vec2 f; varying vec2 u; varying vec2 q; varying vec4 k; varying float h;
void main(){ gl_Position = m * vec4(p,1.0); k = vec4(c.rgb*2.0, c.a);
  vec2 whole = floor(t); u = t - whole; q = whole / vec2(${SPIN_STEPS / 2}.0, ${TREAD_STEPS}.0);
  float d = max(0.0, gl_Position.w - f.x) * f.y; h = 1.0 - exp(-d*d); }`;
const WHEEL_FRAGMENT = `
precision mediump float;
uniform sampler2D s; uniform sampler2D w; uniform vec3 z;
varying vec2 u; varying vec2 q; varying vec4 k; varying float h;
void main(){ vec4 a = texture2D(s,u); float o = a.a*k.a;
  vec3 n = texture2D(w,u).rgb; float r = n.r*${RACING2_LUGS_COUNTED}.0;
  float v = fract(r - q.x); float lug = smoothstep(0.0,0.14,v) - smoothstep(0.5,0.68,v);
  float e = fract(r - q.x*0.5); float shine = smoothstep(0.0,0.2,e) - smoothstep(0.3,0.5,e);
  a.rgb = min(a.rgb*(1.0 + q.y*(n.g*(lug*1.05 - 0.5) + n.b*(shine*0.5 - 0.15)))
    + q.y*n.g*lug*0.045*a.a, vec3(a.a));
  gl_FragColor = vec4(mix(a.rgb*k.rgb, z*a.a, h*step(0.004,k.a)), o); }`;

// Swimmers: what of them the water covers is seen dimly through it, less the
// deeper it lies, with foam where it breaks against them. How high the water
// stands comes in the whole part of where to look, as a wheel's turn does.
const LEVELS = { low: -4, steps: 64 };
const WASHES = 16;
const SWIM_VERTEX = `
attribute vec3 p; attribute vec2 t; attribute vec4 c;
uniform mat4 m; uniform vec2 f; varying vec2 u; varying vec2 q; varying vec4 k; varying float h;
void main(){ gl_Position = m * vec4(p,1.0); k = vec4(c.rgb*2.0, c.a);
  vec2 whole = floor(t); u = t - whole;
  q = vec2(whole.x/${LEVELS.steps}.0 + (${LEVELS.low}.0), whole.y/${WASHES}.0);
  float d = max(0.0, gl_Position.w - f.x) * f.y; h = 1.0 - exp(-d*d); }`;
const SWIM_FRAGMENT = `
precision mediump float;
uniform sampler2D s; uniform sampler2D w; uniform vec3 z; uniform vec3 foam;
uniform float thick; uniform float time;
varying vec2 u; varying vec2 q; varying vec4 k; varying float h;
void main(){ vec4 a = texture2D(s,u); vec3 n = texture2D(w,u).rgb;
  float y = n.r*${RACING2_DEPTHS.high - RACING2_DEPTHS.low}.0 + (${RACING2_DEPTHS.low}.0);
  float d = q.x + 0.05*sin(n.g*34.0 + time) + 0.035*sin(n.g*13.0 + u.x*90.0 - time) - y;
  float under = smoothstep(0.0,0.05,d);
  float seen = mix(1.0, (0.68 - 0.5*thick)*exp(-0.72*max(d,0.0)), under);
  vec3 c = mix(a.rgb, a.rgb*vec3(0.4,0.62,0.74) + foam*0.05*a.a, under);
  float o = a.a*k.a;
  float edge = smoothstep(-0.1,-0.02,d)*(1.0 - smoothstep(0.04,0.17,d))*(0.3 + 0.5*q.y)*o;
  vec4 body = vec4(mix(c*k.rgb, z*a.a, h*step(0.004,k.a)), o)*seen;
  gl_FragColor = body*(1.0 - edge) + vec4(mix(min(foam,vec3(1.0)), z, h), 1.0)*edge; }`;

// Water: the same land, lifted by the swell and lit by its slope, with two
// layers of its picture drifting across each other.
const WATER_VERTEX = `
attribute vec3 p; attribute vec2 t; attribute vec4 c;
uniform mat4 m; uniform vec2 f; uniform float time; uniform float high; uniform vec2 l;
varying vec2 u; varying vec2 u2; varying vec4 k; varying float h;
void main(){ float y = 0.0; vec2 slope = vec2(0.0); float drift = time*(1.0 - 0.72*l.y);
  ${SWELL_GLSL}
  gl_Position = m * vec4(p.x, p.y + y*high*c.a, p.z, 1.0);
  u = t + vec2(0.013,0.03)*drift; u2 = t*0.61 + vec2(-0.021,0.012)*drift;
  float lit = 1.0 + dot(slope, vec2(5.5,-5.6))*high*c.a;
  k = vec4(mix(c.rgb*2.0*clamp(lit, 0.42, 1.7), vec3(1.5 + 0.25*lit), l.x), max(0.0, y-0.35)*0.55*c.a);
  float d = max(0.0, gl_Position.w - f.x) * f.y; h = (1.0 - exp(-d*d))*(1.0 - 0.45*l.x); }`;
// What creeps has one skin and not two sliding over each other.
const WATER_FRAGMENT = `
precision mediump float;
uniform sampler2D s; uniform vec3 z; uniform vec3 foam; uniform float thick;
varying vec2 u; varying vec2 u2; varying vec4 k; varying float h;
void main(){ vec3 a = texture2D(s,u).rgb*(0.42 + 0.3*thick) + texture2D(s,u2).rgb*0.34*(1.0 - thick);
  gl_FragColor = vec4(mix(a*k.rgb + foam*mix(a.r, max(max(a.r,a.g),a.b), min(1.0, thick*4.0))*k.a, z, h), 1.0); }`;

/** Part of a picture: left, top, right, bottom. */
export type Uv = readonly [number, number, number, number];
/** Soft round patches on the props sheet: a dark one and a light one. */
const SHADOW = [640 / 1024, 0.5, 768 / 1024, 0.75];
export const GLOW: Uv = [512 / 1024, 0.5, 640 / 1024, 0.75];

const VIEW_RINGS = 118;
const BEHIND_RINGS = 6;
const SPRITES = 720;

export interface Painter {
  program: WebGLProgram;
  at: Record<
    'm' | 'f' | 'z' | 'q' | 'time' | 'high' | 'l' | 'foam' | 'thick',
    WebGLUniformLocation | null
  >;
}

/** A course's land and the pictures it wears. */
export interface World {
  land: Land;
  tex: Record<'sky' | Exclude<Skin, 'towers' | 'light'>, WebGLTexture> &
    Partial<Record<'towers' | 'light', WebGLTexture>>;
}
/** The rings around the player that are drawn. */
export interface Stretch {
  first: number;
  count: number;
}

export class RacingScene {
  readonly canvas: HTMLCanvasElement;
  /** The browser took the graphics chip away: nothing more is drawn. */
  lost = false;
  protected gl: WebGLRenderingContext;
  protected land3d: Painter;
  protected water: Painter | null;
  protected wheels: (Painter & { map: WebGLTexture }) | null = null;
  /** What draws racers that lie in the water. */
  protected swims: Painter | null = null;
  protected tex: World['tex'] & Record<'props' | 'craft' | 'bits' | 'pad', WebGLTexture>;
  /** The sheet of the game's own things, where it has one. */
  private many: WebGLTexture | null = null;
  /** Dots of the canvas to a unit of the world one unit away. */
  private dots = 1;
  protected meshes = new Map<Mesh | 'sky' | 'nextSky', { v: WebGLBuffer; i: WebGLBuffer }>();
  private quads: { v: WebGLBuffer; i: WebGLBuffer };
  private data = new ArrayBuffer(SPRITES * 4 * VERTEX_BYTES);
  private f = new Float32Array(this.data);
  private b = new Uint8Array(this.data);
  protected n = 0;
  /** This frame's pictures in the order they are drawn, all sent in one go: on
   * the Pi 3 every further send makes the chip stop and start again, which cost
   * five times as much as the whole landscape. */
  private runs: Array<{ texture: WebGLTexture; from: number; to: number }> = [];
  protected m = new Float32Array(16);
  /** The picture each craft wore in the last frame. */
  protected shown = new Map<number, CraftView>();
  protected eye: Place = { x: 0, y: 0, z: 0 };
  protected fwd: Place = { x: 0, y: 0, z: 1 };
  protected right: Place = { x: 1, y: 0, z: 0 };
  protected up: Place = { x: 0, y: 1, z: 0 };
  /** Triangles and draw calls of the last frame, for measuring. */
  stats = { triangles: 0, calls: 0 };

  constructor(
    protected land: Land,
    protected art: SceneArt,
    readonly width = 1024,
    readonly height = 600,
  ) {
    this.canvas = document.createElement('canvas');
    this.canvas.width = width;
    this.canvas.height = height;
    const gl = this.canvas.getContext('webgl', {
      alpha: false,
      antialias: false,
      depth: true,
      powerPreference: 'high-performance',
    });
    if (!gl) throw new Error('This browser has no WebGL');
    this.gl = gl;
    this.canvas.addEventListener('webglcontextlost', () => (this.lost = true));
    this.water = land.surface === 'water' ? this.waterPainter() : null;
    this.land3d = this.painter(VERTEX, FRAGMENT);
    for (const i of [0, 1, 2]) gl.enableVertexAttribArray(i);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
    const { wraps } = art;
    this.tex = {
      sky: this.surface('sky', art.sky, { wraps }),
      road: this.surface('road', art.road, { water: land.surface === 'water' }),
      ground: this.surface('ground', art.ground),
      rock: this.surface('rock', art.rock),
      inner: this.surface('inner', art.inner),
      water: this.surface('water', art.water ?? art.ground),
      props: this.texture(this.fitted(art.props), gl.CLAMP_TO_EDGE, gl.CLAMP_TO_EDGE),
      craft: this.texture(this.fitted(art.craft), gl.CLAMP_TO_EDGE, gl.CLAMP_TO_EDGE),
      pad: this.texture(art.pad, gl.CLAMP_TO_EDGE, gl.REPEAT),
      bits: this.texture(art.bits, gl.CLAMP_TO_EDGE, gl.CLAMP_TO_EDGE),
    };
    if (art.city) {
      if (art.towers) this.tex.towers = this.surface('towers', art.towers);
      this.tex.light = this.white();
    }
    if (art.things)
      this.many = this.texture(this.fitted(art.things.picture), gl.CLAMP_TO_EDGE, gl.CLAMP_TO_EDGE);
    if (art.wheels) this.wheels = this.turning(art.wheels);
    if (art.depths) this.swims = this.swimming(art.depths);
    this.lay();
    const index = new Uint16Array(SPRITES * 6);
    for (let q = 0; q < SPRITES; q++)
      index.set(
        [0, 1, 2, 1, 3, 2].map((k) => q * 4 + k),
        q * 6,
      );
    this.quads = { v: gl.createBuffer()!, i: gl.createBuffer()! };
    gl.bindBuffer(gl.ARRAY_BUFFER, this.quads.v);
    gl.bufferData(gl.ARRAY_BUFFER, this.data.byteLength, gl.DYNAMIC_DRAW);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.quads.i);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, index, gl.STATIC_DRAW);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.depthFunc(gl.LEQUAL);
  }

  private lay(): void {
    const { land } = this;
    for (const mesh of [
      land.road,
      ...land.strips,
      ...land.solids,
      ...(land.ground ? [land.ground] : []),
    ])
      this.meshes.set(mesh, this.mesh(mesh, mesh.index));
    this.meshes.set('sky', this.skyMesh());
  }

  /** On to another course through the same kind of place, under another sky.
   * Everything else stays on the chip, which a new canvas would send it again. */
  enter(land: Land, sky: SkyArt): void {
    const { gl } = this;
    for (const mesh of this.meshes.values()) {
      gl.deleteBuffer(mesh.v);
      gl.deleteBuffer(mesh.i);
    }
    this.meshes.clear();
    this.shown.clear();
    this.land = land;
    if (sky.sky !== this.art.sky) {
      gl.deleteTexture(this.tex.sky);
      this.tex.sky = this.surface('sky', sky.sky, sky);
    }
    this.art = { ...this.art, ...sky };
    this.lay();
  }

  /** One of the pictures the land is covered in, laid as its kind repeats. */
  protected surface(
    name: 'sky' | Skin,
    picture: TexImageSource,
    { wraps = false, water = false }: { wraps?: boolean | undefined; water?: boolean } = {},
  ): WebGLTexture {
    const { REPEAT: R, CLAMP_TO_EDGE: C, MIRRORED_REPEAT: M } = this.gl;
    const [s, t] =
      name === 'sky'
        ? [wraps ? R : M, C]
        : name === 'road'
          ? [water ? R : C, R]
          : [R, name === 'rock' || name === 'inner' ? M : R];
    return this.texture(picture, s, t, true);
  }

  /** One white dot, for what has no picture but a colour of its own. */
  protected white(): WebGLTexture {
    const { gl } = this;
    const texture = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, texture);
    const dot = new Uint8Array([255, 255, 255]);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, 1, 1, 0, gl.RGB, gl.UNSIGNED_BYTE, dot);
    for (const size of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER])
      gl.texParameteri(gl.TEXTURE_2D, size, gl.NEAREST);
    return texture;
  }

  protected turning(
    picture: TexImageSource,
    vertex = WHEEL_VERTEX,
    fragment = WHEEL_FRAGMENT,
  ): Painter & { map: WebGLTexture } {
    const { gl } = this;
    const painter = this.painter(vertex, fragment);
    gl.useProgram(painter.program);
    gl.uniform1i(gl.getUniformLocation(painter.program, 'w'), 1);
    return { ...painter, map: this.wheelMap(picture) };
  }
  protected swimming = (depths: TexImageSource) => this.turning(depths, SWIM_VERTEX, SWIM_FRAGMENT);
  protected wheelMap(picture: TexImageSource): WebGLTexture {
    const { gl } = this;
    // Numbers, not a picture: no smaller copies of it, which would blur them.
    const map = gl.createTexture()!;
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, map);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, picture);
    for (const side of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T])
      gl.texParameteri(gl.TEXTURE_2D, side, gl.CLAMP_TO_EDGE);
    for (const size of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER])
      gl.texParameteri(gl.TEXTURE_2D, size, gl.LINEAR);
    gl.activeTexture(gl.TEXTURE0);
    return map;
  }

  protected waterPainter(): Painter {
    return this.painter(WATER_VERTEX, WATER_FRAGMENT);
  }
  protected painter(vertex: string, fragment: string): Painter {
    const { gl } = this;
    const program = gl.createProgram()!;
    for (const [type, text] of [
      [gl.VERTEX_SHADER, vertex],
      [gl.FRAGMENT_SHADER, fragment],
    ] as const) {
      const shader = gl.createShader(type)!;
      gl.shaderSource(shader, text);
      gl.compileShader(shader);
      if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS))
        throw new Error(gl.getShaderInfoLog(shader) ?? 'shader');
      gl.attachShader(program, shader);
    }
    (['p', 't', 'c'] as const).forEach((name, i) => gl.bindAttribLocation(program, i, name));
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS))
      throw new Error(gl.getProgramInfoLog(program) ?? 'program');
    const where = (name: string) => gl.getUniformLocation(program, name);
    return {
      program,
      at: {
        m: where('m'),
        f: where('f'),
        z: where('z'),
        q: where('q'),
        time: where('time'),
        high: where('high'),
        l: where('l'),
        foam: where('foam'),
        thick: where('thick'),
      },
    };
  }

  /** A picture as the chip can take it. The Pi 3's, the only one here whose
   * pictures end at 2048, needs an unbroken stretch of memory for each: a full
   * racers' sheet asks for 21 MB of it, which is often not there. On its 1024
   * wide screen half the size is about what is seen anyway. */
  protected fitted(source: TexImageSource): TexImageSource {
    const { gl } = this;
    const { width, height } = source as { width: number; height: number };
    if (gl.getParameter(gl.MAX_TEXTURE_SIZE) > 2048 || width < 2048) return source;
    const half = document.createElement('canvas');
    half.width = width / 2;
    half.height = height / 2;
    const g = half.getContext('2d')!;
    g.imageSmoothingQuality = 'high';
    g.drawImage(source as CanvasImageSource, 0, 0, half.width, half.height);
    return half;
  }

  /** `solid` pictures, with nothing to see through, go up in 16-bit colour: half
   * the memory, of which the Pi 3 has so little that a painted city in full
   * colour ran it out and its browser turned 3D off. */
  protected texture(source: TexImageSource, s: number, t: number, solid = false): WebGLTexture {
    const { gl } = this;
    const texture = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, texture);
    if (solid) gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_SHORT_5_6_5, source);
    else gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, s);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, t);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.generateMipmap(gl.TEXTURE_2D);
    // Where the chip can, look along the road without blurring it across.
    const wide = gl.getExtension('EXT_texture_filter_anisotropic');
    if (wide) gl.texParameterf(gl.TEXTURE_2D, wide.TEXTURE_MAX_ANISOTROPY_EXT, 8);
    return texture;
  }

  protected mesh(mesh: Mesh, index: Uint16Array): { v: WebGLBuffer; i: WebGLBuffer } {
    const { gl } = this;
    const v = gl.createBuffer()!;
    gl.bindBuffer(gl.ARRAY_BUFFER, v);
    gl.bufferData(gl.ARRAY_BUFFER, mesh.data, gl.STATIC_DRAW);
    const i = gl.createBuffer()!;
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, i);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, index, gl.STATIC_DRAW);
    return { v, i };
  }

  /** The far view on a drum around the eye: the painting, twice round. */
  protected skyMesh(
    art: Pick<SkyArt, 'horizon' | 'skyTall'> = this.art,
    land: Land = this.land,
  ): { v: WebGLBuffer; i: WebGLBuffer } {
    const data = new ArrayBuffer(66 * VERTEX_BYTES);
    const f = new Float32Array(data);
    const b = new Uint8Array(data);
    const index: number[] = [];
    const { horizon = 0.7, skyTall = 0.25 } = art;
    for (let k = 0; k <= 32; k++) {
      const a = (k / 32) * Math.PI * 2;
      for (const top of [0, 1]) {
        const i = k * 2 + top;
        // 100 out, half a turn is one painting.
        const y = top ? 96 : land.ground ? -58 : -110;
        f.set(
          [Math.sin(a) * 100, y, Math.cos(a) * 100, (k / 32) * 2, horizon - y / (skyTall * 314)],
          i * 6,
        );
        b.set([128, 128, 128, 255], i * VERTEX_BYTES + 20);
      }
      if (k < 32) index.push(k * 2, k * 2 + 1, k * 2 + 2, k * 2 + 1, k * 2 + 3, k * 2 + 2);
    }
    return this.mesh({ data, vertices: 66 }, new Uint16Array(index));
  }

  protected bind(mesh: { v: WebGLBuffer; i: WebGLBuffer }): void {
    const { gl } = this;
    gl.bindBuffer(gl.ARRAY_BUFFER, mesh.v);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, mesh.i);
    gl.vertexAttribPointer(0, 3, gl.FLOAT, false, VERTEX_BYTES, 0);
    gl.vertexAttribPointer(1, 2, gl.FLOAT, false, VERTEX_BYTES, 12);
    gl.vertexAttribPointer(2, 4, gl.UNSIGNED_BYTE, true, VERTEX_BYTES, 20);
  }
  protected draw(count: number, from: number): void {
    if (count <= 0) return;
    this.gl.drawElements(this.gl.TRIANGLES, count, this.gl.UNSIGNED_SHORT, from * 2);
    this.stats.calls++;
    this.stats.triangles += count / 3;
  }
  protected rings(mesh: RingMesh, first: number, count: number): void {
    this.bind(this.meshes.get(mesh)!);
    const start = ((first % mesh.rings) + mesh.rings) % mesh.rings;
    const head = Math.min(count, mesh.rings - start);
    this.draw(head * mesh.perRing, start * mesh.perRing);
    this.draw((count - head) * mesh.perRing, 0);
  }
  protected solid(solid: Solid, first: number, count: number): void {
    const { from } = solid;
    const rings = from.length - 1;
    const start = ((first % rings) + rings) % rings;
    const end = start + Math.min(count, rings);
    const near = from[Math.min(end, rings)]! - from[start]!;
    const over = end > rings ? from[end - rings]! : 0;
    if (!near && !over) return;
    this.bind(this.meshes.get(solid)!);
    this.draw(near, from[start]!);
    this.draw(over, 0);
  }

  private camera(view: View): void {
    const { eye, look, roll, focal } = view;
    let [fx, fy, fz] = [look.x - eye.x, look.y - eye.y, look.z - eye.z];
    const fl = Math.hypot(fx, fy, fz);
    [fx, fy, fz] = [fx / fl, fy / fl, fz / fl];
    // Right of forward on the plane, then up from both; roll turns the pair.
    const rl = Math.hypot(fx, fz);
    const [rx, rz] = [-fz / rl, fx / rl];
    const [ux, uy, uz] = [-rz * fy, rz * fx - rx * fz, rx * fy];
    const [c, s] = [Math.cos(roll), Math.sin(roll)];
    const R = [rx * c + ux * s, uy * s, rz * c + uz * s];
    const U = [ux * c - rx * s, uy * c, uz * c - rz * s];
    const [px, py] = [focal / 256, focal / 150];
    this.dots = (px * this.width) / 2;
    const [near, far] = [1, 1000];
    const [za, zb] = [(far + near) / (far - near), (-2 * far * near) / (far - near)];
    const dot = (v: number[]) => -(v[0]! * eye.x + v[1]! * eye.y + v[2]! * eye.z);
    const F = [fx, fy, fz];
    for (let k = 0; k < 3; k++) {
      this.m[k * 4] = R[k]! * px;
      this.m[k * 4 + 1] = U[k]! * py;
      this.m[k * 4 + 2] = F[k]! * za;
      this.m[k * 4 + 3] = F[k]!;
    }
    this.m[12] = dot(R) * px;
    this.m[13] = dot(U) * py;
    this.m[14] = dot(F) * za + zb;
    this.m[15] = dot(F);
    this.eye = eye;
    this.fwd = { x: fx, y: fy, z: fz };
    this.right = { x: R[0]!, y: R[1]!, z: R[2]! };
    this.up = { x: U[0]!, y: U[1]!, z: U[2]! };
  }

  protected vertex(
    x: number,
    y: number,
    z: number,
    u: number,
    v: number,
    c: readonly number[],
  ): void {
    const i = this.n * 6;
    this.f[i] = x;
    this.f[i + 1] = y;
    this.f[i + 2] = z;
    this.f[i + 3] = u;
    this.f[i + 4] = v;
    const k = this.n * VERTEX_BYTES + 20;
    for (let j = 0; j < 3; j++) this.b[k + j] = Math.max(0, Math.min(255, c[j]! * 128));
    this.b[k + 3] = Math.max(0, Math.min(255, c[3]! * 255));
    this.n++;
  }
  /** Everything put down since the last call is drawn with this texture. */
  protected run(texture: WebGLTexture): void {
    const last = this.runs[this.runs.length - 1];
    const from = last ? last.to : 0;
    if (this.n === from) return;
    if (last?.texture === texture) last.to = this.n;
    else this.runs.push({ texture, from, to: this.n });
  }
  private full(): boolean {
    return this.n > (SPRITES - 24) * 4;
  }

  /** A picture standing up and facing the eye, its foot at (x, y, z). */
  protected stand(
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    cell: readonly number[],
    c: readonly number[],
    flip = false,
    right = this.right,
  ): void {
    const [u0, v0, u1, v1] = cell as [number, number, number, number];
    const [a, b] = flip ? [u1, u0] : [u0, u1];
    const [hx, hy, hz] = [(right.x * w) / 2, (right.y * w) / 2, (right.z * w) / 2];
    this.vertex(x - hx, y - hy, z - hz, a, v1, c);
    this.vertex(x + hx, y + hy, z + hz, b, v1, c);
    this.vertex(x - hx, y - hy + h, z - hz, a, v0, c);
    this.vertex(x + hx, y + hy + h, z + hz, b, v0, c);
  }

  /** A flat patch of road from s to s + length, as wide as asked. */
  protected patch(
    s: number,
    length: number,
    x: number,
    half: number,
    lift: number,
    v: number,
    c: readonly number[],
    raise?: (p: Place) => number,
    cell = [0, 0, 1, 1],
  ): void {
    const steps = Math.max(1, Math.ceil(length / (raise ? 4 : 6)));
    const p: Place = { x: 0, y: 0, z: 0 };
    for (let k = 0; k < steps; k++)
      for (const [t, side] of [
        [k, -1],
        [k, 1],
        [k + 1, -1],
        [k + 1, 1],
      ] as const) {
        this.land.at(s + (t / steps) * length, x + side * half, lift, p);
        const row = v > 0 ? -(t / steps) * v : cell[3]! + (cell[1]! - cell[3]!) * (t / steps);
        this.vertex(p.x, p.y + (raise?.(p) ?? 0), p.z, side < 0 ? cell[0]! : cell[2]!, row, c);
      }
  }

  /** A racer, painted from behind. The picture faces the eye squarely, and which
   * one is shown follows the angle the eye really sees the craft from: how far
   * its nose points away from the line of sight, and how high the eye is above
   * it. So a rival drawing alongside turns as it passes, as a real one would. */
  private craft(pose: CraftPose, time: number): void {
    const { eye, right, up } = this;
    const [cy, sy] = [Math.cos(pose.yaw), Math.sin(pose.yaw)];
    const [hx, hz] = [pose.fx * cy + pose.rx * sy, pose.fz * cy + pose.rz * sy];
    const { sheet } = this.art;
    const scale = sheet.scale ?? 1;
    const foot = pose.y + pose.lift;
    const [dx, dy, dz] = [pose.x - eye.x, eye.y - foot - sheet.mid * scale, pose.z - eye.z];
    const away = Math.hypot(dx, dz);
    const turn =
      (Math.atan2((hx * -dz + hz * dx) / away, (hx * dx + hz * dz) / away) * 180) / Math.PI;
    const above = ((Math.atan2(dy, away) + Math.atan(pose.grade)) * 180) / Math.PI;
    const view = craftView(
      sheet,
      pose.cell,
      { turn, above, hang: pose.hang, frame: pose.frame },
      this.shown.get(pose.cell),
    );
    this.shown.set(pose.cell, view);
    // Leaning turns the picture in its own plane, about the racer's foot.
    const [c, s] = [Math.cos(pose.roll + pose.bank), -Math.sin(pose.roll + pose.bank)];
    const [wide, tall] = [sheet.half[0] * scale, sheet.half[1] * scale];
    // The tail is really nearer the eye than the middle is, but the picture is
    // flat: bring all of it that much nearer, and smaller to match, so the road
    // does not cut its foot off.
    // What of a swimmer is under water would be behind the water, too.
    const near = Math.max(0.3, 1 - (pose.water ? 3.4 : pose.shade[1]) / Math.hypot(away, dy));
    // Middle and half size, in units of the racer.
    const piece = (
      mx: number,
      my: number,
      half: readonly [number, number],
      uv: readonly number[],
      tint: readonly number[],
      level?: (x: number) => number,
    ) => {
      for (const [i, j, u, v] of [
        [-1, -1, uv[0]!, uv[3]!],
        [1, -1, uv[2]!, uv[3]!],
        [-1, 1, uv[0]!, uv[1]!],
        [1, 1, uv[2]!, uv[1]!],
      ] as const) {
        const px = mx + i * half[0];
        const py = my + j * half[1] + sheet.mid * scale;
        const [x, y] = [px * c - py * s, px * s + py * c - sheet.mid * scale];
        this.vertex(
          eye.x + (dx + right.x * x + up.x * y) * near,
          eye.y + (-dy + right.y * x + up.y * y) * near,
          eye.z + (dz + right.z * x + up.z * y) * near,
          u + (level?.(px) ?? 0),
          v,
          tint,
        );
      }
    };
    const { seen } = pose;
    const [l, b, r, t] = view.box;
    // Lugs too small to be told apart would only flicker.
    const lug = (LUG * scale * this.dots) / Math.max(1, Math.hypot(away, dy));
    const clear = pose.tread * Math.max(0, Math.min(1, (lug - 2.5) / 2.5));
    const spin = Math.floor((pose.spin / 2 - Math.floor(pose.spin / 2)) * SPIN_STEPS);
    const wet = this.swims ? pose.water : undefined;
    const wash = Math.round((wet?.wash ?? 0) * WASHES);
    const uv = this.wheels
      ? view.uv.map((v, k) => v + (k % 2 ? Math.round(clear * TREAD_STEPS) : spin))
      : wet
        ? view.uv.map((v, k) => v + (k % 2 ? wash : 0))
        : view.uv;
    const level = wet
      ? (x: number) => {
          const high = (wet.level + x * wet.tilt) / scale - LEVELS.low;
          return Math.round(Math.max(0, Math.min(12, high)) * LEVELS.steps);
        }
      : undefined;
    piece(
      ((l + r) / 2) * wide,
      ((b + t) / 2) * tall,
      [((r - l) / 2) * wide, ((t - b) / 2) * tall],
      uv,
      [seen, seen, seen, seen],
      level,
    );
    this.run(this.tex.craft);
    // Exhaust: light added over the picture (alpha 0 adds), one on each nozzle.
    const jet = sheet.racers[pose.cell]!.jet ?? sheet.jet;
    if (!jet || (!pose.idle && pose.burn < 0.6)) return;
    const beat = 0.88 + Math.sin(time * 47 + pose.cell) * 0.12;
    const [jx, jy, jz, mouth] = jet;
    const glow = (1.65 + pose.burn * 2.86) * beat * mouth;
    const hot = (pose.burn > 0.6 ? [0.3, 0.95, 1.4, 0] : [1.4, 0.85, 0.4, 0]).map((v) => v * seen);
    for (const side of jx ? [-1, 1] : [1]) {
      const [gx, gy] = onCraft(sheet, side * jx, jy, jz, view);
      for (const [size, tint] of [
        [glow * scale, hot],
        [glow * scale * 0.42, [2 * seen, 2 * seen, 2 * seen, 0]],
      ] as const)
        piece(gx * wide, gy * tall, [size, size], GLOW, tint);
    }
    this.run(this.tex.props);
  }

  render(
    view: View,
    s: number,
    crafts: readonly CraftPose[],
    pads: ReadonlyArray<{ start: number; length: number }>,
    time: number,
    extras: Extras = { specks: [], posts: [], bands: [], high: 0 },
  ): void {
    if (this.lost) return;
    const { gl, land } = this;
    this.stats = { triangles: 0, calls: 0 };
    this.camera(view);
    this.pictures(crafts, pads, time, extras);
    gl.viewport(0, 0, this.width, this.height);
    const { haze } = this.art;
    gl.clearColor(haze[0], haze[1], haze[2], 1);
    gl.depthMask(true);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.quads.v);
    gl.bufferData(
      gl.ARRAY_BUFFER,
      new Uint8Array(this.data, 0, this.n * VERTEX_BYTES),
      gl.STREAM_DRAW,
    );

    // Nearest first, so what they hide is never painted at all.
    gl.enable(gl.DEPTH_TEST);
    gl.disable(gl.BLEND);
    this.solids(
      view,
      { first: Math.floor(land.ringOf(s)) - BEHIND_RINGS, count: VIEW_RINGS + BEHIND_RINGS },
      time,
      extras.high,
    );

    gl.enable(gl.BLEND);
    gl.depthMask(false);
    const own = this.swims ?? this.wheels;
    if (own && this.runs.some(({ texture }) => texture === this.tex.craft)) {
      const at = this.use(own);
      if (this.swims) {
        const { foam, thick } = this.art.liquid ?? PLAIN_WATER;
        gl.uniform3f(at.foam, foam[0], foam[1], foam[2]);
        gl.uniform1f(at.thick, thick);
        // Round and round, so that it stays a small number.
        gl.uniform1f(at.time, (time * 9) % (Math.PI * 2));
      }
    }
    this.bind(this.quads);
    for (const run of this.runs) {
      gl.useProgram((own && run.texture === this.tex.craft ? own : this.land3d).program);
      gl.bindTexture(gl.TEXTURE_2D, run.texture);
      this.draw(((run.to - run.from) / 4) * 6, (run.from / 4) * 6);
    }
    // Send the frame off now. Without this the Pi 3 sometimes lost the depth in the
    // middle of a frame, and the ground and sky covered the road and buildings:
    // rarely in play, one frame in ten while its screen was being recorded.
    gl.flush();
  }

  /** Makes a painter the one that draws, with this frame's view and haze. */
  protected use({ program, at }: Painter, haze = this.art.haze): Painter['at'] {
    const { gl } = this;
    gl.useProgram(program);
    gl.uniformMatrix4fv(at.m, false, this.m);
    gl.uniform2f(at.f, 55, 1 / 330);
    gl.uniform3f(at.z, haze[0], haze[1], haze[2]);
    return at;
  }

  /** Everything that hides what is behind it. */
  protected solids(view: View, stretch: Stretch, time: number, high: number): void {
    const { gl, land, tex } = this;
    gl.bindTexture(gl.TEXTURE_2D, tex.road);
    if (this.water) {
      this.flowing(this.use(this.water), time, high, this.art.liquid);
      this.track(land, stretch);
    }
    const at = this.use(this.land3d);
    if (!this.water) this.track(land, stretch);
    this.around({ land, tex }, view, stretch);
    this.farView(view, at, 'sky', tex.sky);
  }

  /** How what is raced on moves, where that is a liquid. */
  protected flowing(
    at: Painter['at'],
    time: number,
    high: number,
    { foam, glow, thick }: Racing2Liquid = PLAIN_WATER,
  ): void {
    const { gl } = this;
    gl.uniform1f(at.time, time);
    gl.uniform1f(at.high, high);
    gl.uniform2f(at.l, glow, thick);
    gl.uniform3f(at.foam, foam[0] * 0.47, foam[1] * 0.54, foam[2] * 0.52);
    gl.uniform1f(at.thick, thick);
  }

  /** What is raced on. */
  protected track({ road, whole }: Land, { first, count }: Stretch): void {
    this.rings(road, whole ? 0 : first, whole ? road.rings : count);
  }

  /** What stands and lies beside the track. */
  protected around(world: World, view: View, stretch: Stretch): void {
    this.beside(world, stretch);
    this.lying(world, view);
  }
  /** What is laid along the track. */
  protected beside({ land, tex }: World, { first, count }: Stretch): void {
    const { gl } = this;
    for (const skin of ['towers', 'rock', 'inner', 'light', 'ground', 'road', 'water'] as const) {
      const picture = tex[skin] ?? tex.rock;
      if (skin === 'towers' || skin === 'light')
        if (!land.solids.some((solid) => solid.skin === skin)) continue;
      gl.bindTexture(gl.TEXTURE_2D, picture);
      for (const strip of land.strips)
        if (strip.skin === skin)
          this.rings(strip, strip.whole ? 0 : first, strip.whole ? strip.rings : count);
      for (const solid of land.solids) if (solid.skin === skin) this.solid(solid, first, count);
    }
  }
  /** The land all round, or what lies far below. */
  protected lying({ land, tex }: World, view: View): void {
    const { gl } = this;
    gl.bindTexture(gl.TEXTURE_2D, tex.ground);
    if (land.ground) this.bind(this.meshes.get(land.ground)!);
    for (const c of land.ground?.chunks ?? []) {
      const [dx, dz] = [c.x - view.eye.x, c.z - view.eye.z];
      const along = dx * this.fwd.x + dz * this.fwd.z;
      const across = Math.abs(dx * -this.fwd.z + dz * this.fwd.x);
      if (along < -110 || along > 640 || across > along * 0.8 + 150) continue;
      this.draw(c.count, c.from);
    }
  }

  /** The far view: centred on the eye, and only where nothing is in front. */
  protected farView(
    view: View,
    at: Painter['at'],
    mesh: 'sky' | 'nextSky',
    picture: WebGLTexture,
  ): void {
    const { gl } = this;
    const drum = new Float32Array(this.m);
    for (let r = 0; r < 4; r++)
      drum[12 + r] =
        drum[12 + r]! +
        this.m[r]! * view.eye.x +
        this.m[4 + r]! * view.eye.y +
        this.m[8 + r]! * view.eye.z;
    // Just short of the furthest depth there is, whatever its distance. One that
    // takes another's place is before it, or the two would tear.
    const depth = mesh === 'sky' ? 0.9999 : 0.9998;
    for (let k = 0; k < 4; k++) drum[k * 4 + 2] = drum[k * 4 + 3]! * depth;
    gl.uniformMatrix4fv(at.m, false, drum);
    gl.uniform2f(at.f, 1e6, 0);
    this.bind(this.meshes.get(mesh)!);
    gl.bindTexture(gl.TEXTURE_2D, picture);
    this.draw(192, 0);
    gl.uniformMatrix4fv(at.m, false, this.m);
    gl.uniform2f(at.f, 55, 1 / 330);
  }

  /** Everything flat on the road or standing on it, far to near. */
  private pictures(
    crafts: readonly CraftPose[],
    pads: ReadonlyArray<{ start: number; length: number }>,
    time: number,
    extras: Extras,
  ): void {
    const { land } = this;
    this.n = 0;
    this.runs = [];
    const { eye, fwd } = this;
    const depth = (p: Place) => (p.x - eye.x) * fwd.x + (p.z - eye.z) * fwd.z;
    const spot: Place = { x: 0, y: 0, z: 0 };
    const raise = extras.high > 0 ? (p: Place) => swellAt(p.x, p.z, time, extras.high) : undefined;
    for (const { cell, tint, points } of extras.bands) {
      const uv = BITS[cell];
      for (let k = 1; k < points.length && !this.full(); k++) {
        const [a, b] = [points[k - 1]!, points[k]!];
        const v = (p: typeof a) => uv[1] + (uv[3] - uv[1]) * p.along;
        for (const [p, side] of [
          [a, -1],
          [a, 1],
          [b, -1],
          [b, 1],
        ] as const) {
          const o = tint[3] * p.alpha;
          this.vertex(
            p.x + p.rx * p.half * side,
            p.y,
            p.z + p.rz * p.half * side,
            side < 0 ? uv[0] : uv[2],
            v(p),
            [tint[0] * o, tint[1] * o, tint[2] * o, o],
          );
        }
      }
    }
    this.run(this.tex.bits);
    for (const pad of pads) {
      const d = depth(land.at(pad.start + pad.length / 2, 0, 0, spot));
      if (d > -40 && d < 420)
        this.patch(
          pad.start,
          pad.length,
          0,
          2.8,
          raise ? 0.14 : 0.05,
          pad.length / 5.6,
          [1.2, 1.2, 1.2, 0.9],
          raise,
        );
    }
    this.run(this.tex.pad);
    for (const c of crafts) {
      const d = depth(c);
      if (d < 1 || d > 420) continue;
      // In the water it casts none on it.
      if (c.water && c.lift < 0.35) continue;
      // Fainter and smaller the higher the racer is above it.
      const high = 1 / (1 + Math.max(0, c.lift - 0.8) * 0.5);
      const [wide, long] = [c.shade[0] * high, c.shade[1] * high];
      const [lx, lz] = [c.fx * long, c.fz * long];
      const [wx, wz] = [c.rx * wide, c.rz * wide];
      const y = c.y + (raise ? 0.16 : 0.07);
      const dark = [1, 1, 1, (raise ? 0.5 : 0.85) * high];
      this.vertex(
        c.x - lx - wx,
        y - c.grade * long + c.bank * wide,
        c.z - lz - wz,
        SHADOW[0]!,
        SHADOW[3]!,
        dark,
      );
      this.vertex(
        c.x - lx + wx,
        y - c.grade * long - c.bank * wide,
        c.z - lz + wz,
        SHADOW[2]!,
        SHADOW[3]!,
        dark,
      );
      this.vertex(
        c.x + lx - wx,
        y + c.grade * long + c.bank * wide,
        c.z + lz - wz,
        SHADOW[0]!,
        SHADOW[1]!,
        dark,
      );
      this.vertex(
        c.x + lx + wx,
        y + c.grade * long - c.bank * wide,
        c.z + lz + wz,
        SHADOW[2]!,
        SHADOW[1]!,
        dark,
      );
    }
    this.run(this.tex.props);

    const list: Array<{
      d: number;
      prop?: Prop;
      /** How much of its full size the prop is. */
      grown?: number;
      craft?: CraftPose;
      post?: Post;
      speck?: Speck;
      own?: () => void;
    }> = [];
    for (const prop of this.standing) {
      const d = depth(prop);
      if (d < 2 || d > (prop.cell === 4 || prop.size >= LARGE ? 620 : 400)) continue;
      const across = Math.abs((prop.x - eye.x) * -fwd.z + (prop.z - eye.z) * fwd.x);
      if (across > d * 0.75 + prop.size) continue;
      const grown = this.grown(prop);
      if (grown > 0) list.push({ d, prop, grown });
    }
    this.more(time, (at, own) => {
      const d = depth(at);
      if (d > 1.2) list.push({ d, own });
    });
    for (const craft of crafts) {
      const d = depth(craft);
      if (d > 1 && d < 420) list.push({ d, craft });
    }
    for (const post of extras.posts) list.push({ d: depth(post), post });
    for (const speck of extras.specks) {
      const d = depth(speck);
      if (d > 1.2) list.push({ d, speck });
    }
    list.sort((a, b) => b.d - a.d);
    for (const { prop, grown, craft, post, speck, own } of list) {
      if (this.full()) break;
      if (prop) {
        this.prop(prop, grown!, time);
      } else if (craft) {
        this.craft(craft, time);
      } else if (own) {
        own();
      } else if (post) {
        this.stand(post.x, post.y, post.z, post.w, post.h, BITS[post.cell], [1, 1, 1, 1]);
        this.run(this.tex.bits);
      } else if (speck) {
        const [r, g, b, a] = speck.tint;
        const { up } = this;
        const half = speck.size / 2;
        // Colours go in already dimmed by how see-through they are.
        const c = [r * a, g * a, b * a, speck.glow ? 0 : a];
        this.stand(
          speck.x - up.x * half,
          speck.y - up.y * half,
          speck.z - up.z * half,
          speck.size,
          speck.size,
          BITS[speck.cell],
          c,
          speck.flip,
        );
        this.run(this.tex.bits);
      }
    }
  }

  /** What stands about. */
  protected get standing(): readonly Prop[] {
    return this.land.props;
  }
  /** How much of its full size one of them is now. */
  protected grown(_prop: Prop): number {
    return 1;
  }
  /** Further things to draw among the others: each is given with where it is,
   * and puts itself down when its turn comes. */
  protected more(_time: number, _add: (at: Place, draw: () => void) => void): void {}

  /** One picture of a sheet of scenery, standing. */
  protected prop(
    prop: Prop,
    grown: number,
    time: number,
    sheet: { picture: WebGLTexture; wide?: number | undefined; floats: boolean } = {
      picture: this.tex.props,
      wide: this.art.wide,
      floats: this.land.whole,
    },
  ): void {
    const { cell, shade: k, thing } = prop;
    const own = this.many && thing !== undefined ? this.art.things!.list[thing] : undefined;
    if (own) return this.thing(prop, own, grown, time, sheet.floats);
    const { picture, wide = 0.28, floats } = sheet;
    const uv =
      cell === 4
        ? [0.002, 0.502, 0.498, 0.5 + wide]
        : cell === 5
          ? [0.752, 0.504, 0.998, 0.998]
          : [cell / 4 + 0.002, 0.004, (cell + 1) / 4 - 0.002, 0.498];
    const tall = cell === 4 ? prop.size * wide : prop.size;
    const float = cell === 4 || floats ? Math.sin(time * 0.5 + prop.s) * 1.2 : 0;
    this.stand(
      prop.x,
      prop.y + float,
      prop.z,
      prop.size * grown,
      tall * grown,
      uv,
      [k * 1.08, k, k, 1],
      prop.flip,
    );
    this.run(picture);
  }

  /** One of the game's own things, as large as its spot allows. */
  private thing(
    prop: Prop,
    { spot, box, fill }: Racing2Thing,
    grown: number,
    time: number,
    floats: boolean,
  ): void {
    const [W, H] = this.art.things!.size;
    const [x, y, w, h] = box;
    const { size, shade: k, wall } = prop;
    const hangs = !wall && (spot === 4 || floats);
    const [wide, tall] = [size * fill[0] * grown, size * fill[1] * grown];
    // It hangs in the middle of its spot, and stands at the foot of it.
    const room = spot === 4 ? size * 0.5 : size;
    const up = hangs ? (room - size * fill[1]) / 2 + Math.sin(time * 0.5 + prop.s) * 1.2 : 0;
    this.stand(
      prop.x,
      prop.y + up,
      prop.z,
      wide,
      tall,
      [(x + 0.5) / W, (y + 0.5) / H, (x + w - 0.5) / W, (y + h - 0.5) / H],
      [k * 1.04, k, k, 1],
      prop.flip,
      wall ? { x: wall.x, y: 0, z: wall.z } : undefined,
    );
    this.run(this.many!);
  }

  dispose(): void {
    const { gl } = this;
    if (this.many) gl.deleteTexture(this.many);
    for (const texture of Object.values(this.tex)) gl.deleteTexture(texture);
    for (const mesh of [...this.meshes.values(), this.quads]) {
      gl.deleteBuffer(mesh.v);
      gl.deleteBuffer(mesh.i);
    }
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    this.canvas.width = this.canvas.height = 1;
  }
}
