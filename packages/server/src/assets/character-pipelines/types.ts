// Shared types for character pipelines: how a library body (a headless
// figure with a magenta ball for a head) and a head reference picture become
// a finished hero. See index.ts for the registry and engine.ts for the work.
import type { heroManifestFromBody } from '@sparkade/archetypes';
import type { DecodedMask } from '../platformer-run-rig';

/** One column of an animation in `body.json`. */
export interface BodyFrame {
  column: number;
  sourceFrame: number;
  /** Maps source-frame pixels to canvas pixels:
   * canvas = anchor + (source - native) * scale. */
  native: { x: number; y: number; scale: number };
  /** Head ball in canvas pixels at scale 1; null when the frame has none. */
  head: { x: number; y: number; r: number } | null;
}

/** The parts of `body.json` the pipelines read. */
export interface BodyJson {
  id?: string;
  canvas: { width: number; height: number; anchorX: number; baseline: number };
  animations: Record<string, { row: number; file?: string; frames: BodyFrame[] }>;
}

/** A body's sheet layers at one scale (`sheet[@Nx].png`, `sheet-front[@Nx].png`). */
export interface BodyLayers {
  sheet: Buffer;
  front?: Buffer;
}

export interface CharacterBodyInput {
  /** The body's `body.json`, parsed. */
  json: unknown;
  /** Body id, for `character.json`; defaults to `json.id`. */
  id?: string;
  /** Body sheet layers by scale (1 = sheet.png, 2 = sheet@2x.png). Needed
   * for the flattened hero sheets, and as the source of the frames sent to
   * the model when `sourceFrame` is not given (the largest scale is used,
   * with a magenta ball painted at each frame's head). */
  layers?: Partial<Record<number, BodyLayers>>;
  /** The body's original source frames (PNG, magenta ball included), as cut
   * from its clips at the body's frame rate: sharper boards than the sheet.
   * Called once for each (animation, sourceFrame) with a head; must return a
   * buffer for each. */
  sourceFrame?: (animation: string, sourceFrame: number) => Buffer;
}

/** Who the head is drawn from. */
export interface HeadReference {
  /** A photo of the player, or a picture of the hero (key art, a portrait). */
  image: Buffer;
  kind: 'photo' | 'picture';
  /** A short text naming who to draw ("a red-haired girl with freckles").
   * Optional with a photo; recommended with a picture. */
  description?: string;
}

export interface ImageEditRequest {
  /** Stable name of this paid call, e.g. `hero-head:run/try-0`. The same
   * label always means the same board and attempt within one body/pipeline. */
  label: string;
  /** The board, PNG. */
  image: Buffer;
  prompt: string;
  width: number;
  height: number;
  board: number;
  attempt: number;
}
/** An image edit: returns the edited image (any size; it is resized to the board). */
export type ImageEditFn = (request: ImageEditRequest) => Promise<Buffer>;

export interface FaceSegmentRequest {
  /** Stable name of this paid call, e.g. `hero-head:run/try-0/face`. */
  label: string;
  /** The edited board, PNG, at board size. */
  image: Buffer;
  concept: 'face';
  board: number;
  attempt: number;
}
/** A mask in board pixels: `raster` (width x height, 0/1) stretched over `bounds`. */
export type FaceMask = DecodedMask;
/** Face segmentation: the faces found, or null when there is no answer
 * (the step then cannot check facing or head size on that board). */
export type FaceSegmentFn = (request: FaceSegmentRequest) => Promise<readonly FaceMask[] | null>;

export interface CharacterPipelineDeps {
  edit: ImageEditFn;
  segment: FaceSegmentFn;
  /** Spend to record in `character.json`. Without it, calls are counted as
   * made through `edit` / `segment` and the cost is 0. */
  usage?: () => { imageCalls: number; segmentCalls: number; costUsd: number };
  /** Called as each board is settled (its kept attempt chosen). */
  onBoard?: (board: BoardReport) => void;
}

export interface CharacterPipelineInput {
  body: CharacterBodyInput;
  head: HeadReference;
  /** The character's name (folder name in the lab). */
  name: string;
  /** Image model id, for `character.json`. */
  model: string;
  /** What the hero looks like; required by pipelines that redraw the figure. */
  character?: string;
  /** Attempts per board before the best is kept (3). */
  tries?: number;
  /** Palette size of the character sheet (the pipeline's own default). */
  colors?: number;
  /** full-edit: share of a frame in colours the first board lacks above which it is at fault (0.1). */
  outfitLimit?: number;
  /** Sheet scales to write (1 and 2). */
  scales?: number[];
}

export interface FrameReport {
  animation: string;
  sourceFrame: number;
  board: number;
  /** Faults the checks found on the kept attempt (empty when clean). */
  faults: string[];
  /** No head was drawn where the ball was. */
  noHead: boolean;
  /** Magenta ball still shows. */
  magenta: boolean;
}

export interface AttemptReport {
  attempt: number;
  label: string;
  /** Frames at fault, plus all of them when the board's heads were drawn far
   * off size, plus (full-edit) how bare the template was left; below 1 is clean. */
  bad: number;
  flagged: { animation: string; sourceFrame: number; faults: string[] }[];
  /** Set when the segmentation call failed; facing and size went unchecked. */
  segmentError?: string;
}

export interface BoardReport {
  index: number;
  label: string;
  animations: string[];
  frames: { animation: string; sourceFrame: number }[];
  tries: number;
  chosen: number;
  attempts: AttemptReport[];
  /** The board sent on the first try (later tries send the same board). */
  input: Buffer;
  /** The kept model result. */
  output: Buffer;
}

export type HeroManifest = ReturnType<typeof heroManifestFromBody>;

export interface ScaledSheet {
  scale: number;
  png: Buffer;
}

export interface CharacterJson {
  version: 'character-lab-v1';
  body: string;
  name: string;
  pipeline: string;
  over: 'body' | 'none';
  character: string | null;
  model: string;
  boards: number;
  calls: number;
  samCalls: number;
  costUsd: number;
  seconds: number;
  scales: Record<string, number>;
  warnings: string[];
  frames: {
    animation: string;
    sourceFrame: number;
    shift: [number, number];
    fit: number;
    overlap: number;
    outfit: number;
    undressed: number;
    bodyChanged: number;
    size: number;
    facing: number | null;
    face: number | null;
    rescale: number;
  }[];
}

export interface CharacterResult {
  /** Every board ended on an attempt with no frame at fault. */
  ok: boolean;
  /** No frame is missing its head or still shows magenta (warnings aside). */
  usable: boolean;
  /** Why `ok` is false (empty when ok). */
  reasons: string[];
  pipeline: string;
  /** The character layer (`sheet.png`, `sheet@2x.png`, ...): the head alone
   * for `over: 'body'`, the whole figure for `over: 'none'`. Best attempt
   * even when not ok. */
  sheets: ScaledSheet[];
  characterJson: CharacterJson;
  boards: BoardReport[];
  frames: FrameReport[];
  /** One flattened sheet per scale plus its manifest; present when the body
   * layers for those scales were given. */
  hero?: { manifest: HeroManifest; sheets: ScaledSheet[] };
}

export interface CharacterPipeline {
  id: string;
  summary: string;
  /** 'head': only the head is kept, drawn over the untouched body.
   * 'figure': the whole figure is kept; the body is only a pose template. */
  keeps: 'head' | 'figure';
  colors: number;
  /** Label prefix for paid calls. */
  labelPrefix: string;
  /** `headPixels`: how many pixels across the heads are on the game's
   * sprite at scale 1 (the median head ball's diameter). */
  prompt(
    count: number,
    withReference: boolean,
    character: string,
    head: HeadReference,
    headPixels?: number,
  ): string;
  run(input: CharacterPipelineInput, deps: CharacterPipelineDeps): Promise<CharacterResult>;
}
