// Shared types for character pipelines: how a library body (a headless
// figure with a magenta ball for a head) and a head reference picture become
// a finished hero. See index.ts for the registry and engine.ts for the work.
import type { heroManifestFromBody } from '@sparkade/archetypes';
import type { DecodedMask } from '../platformer-run-rig';
import type { HeadFinish } from './head-finish';
import type { PhotoWords } from './head-tones';
import type { HeroStyle } from './prompts';

export type { HeadFinish };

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
  /** Further pictures for a model that takes several (PNG or JPEG), and the
   * words that name them: whoever sends the pictures adds `words` to the end
   * of `prompt` (after a blank line); an edit sent with the one picture
   * leaves both out. */
  references?: { pictures: readonly Buffer[]; words: string };
}
/** An image edit: returns the edited image (any size; it is resized to the
 * board). With `budget` or `tileFaces`, a retry answered with the very Buffer
 * returned for an earlier try of the same board (as a caller's time limit
 * does) settles that board: it is not tried again. */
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
  /** `make`'s result, or the one kept under `key`: a cloud job runs the step
   * again from the start each time one of its calls is answered. A key names
   * every picture and number its result comes from. Absent: always made. */
  keep?: <T>(key: string, make: () => Promise<T>) => Promise<T>;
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
  /** How a redrawn figure is rendered (pipelines that redraw it). Default
   * `pixel`. */
  style?: HeroStyle;
  /** Attempts per board before the best is kept (3). */
  tries?: number;
  /** Most paid calls (image edits plus face segmentations) the step makes.
   * Giving it runs the step in rounds: the first board, then the first tries
   * of the others together, then retries, worst board first (one with a
   * missing head or magenta left before one with soft faults, then by frames
   * at fault), only while the budget covers each retry's edit and its
   * segmentation. First tries are always made. Absent: no limit, and each
   * board retries on its own as soon as it is flagged (as the lab does). */
  budget?: number;
  /** Most image edits the step makes, counted apart from the face
   * segmentations `budget` also counts. A retry is made only while both
   * allow it; first tries are always made. Absent: no limit of its own. */
  editBudget?: number;
  /** Segment the heads of every board in a round in one call: a window
   * around each head, cut from the edits at full size, laid out in one
   * mosaic; the faces found are moved back to their boards. Also runs the
   * step in rounds (see `budget`). Absent: one call per edited board. */
  tileFaces?: boolean;
  /** head-edit: flag "body does not line up" relative to the body's own fine
   * detail (measured on the board sent), so a high-contrast body such as
   * astronaut-01 is not flagged where a plainer one would not be. Absent: the
   * fixed limit of 70 for every body. */
  relativeFit?: boolean;
  /** What a board is tried again for. `faults` (the default): any frame the
   * checks flag. `failures`: only a frame that cannot be used as drawn (no
   * figure or head where the template stood, magenta left, or a head facing
   * backwards); the try with the fewest such frames is kept, and the other
   * checks only break ties. For a redrawn figure, whose outline never matches
   * the template's exactly. */
  retryOn?: 'faults' | 'failures';
  /** Palette size of the character sheet (the pipeline's own default). */
  colors?: number;
  /** full-edit: share of a frame in colours the first board lacks above which it is at fault (0.1). */
  outfitLimit?: number;
  /** Sheet scales to write (1 and 2). */
  scales?: number[];
  /** head-edit with a photo: measure the photo locally (head-tones.ts, no
   * call) and use it: the hair colour, long hair and stubble it shows are
   * named in the prompt, and a board whose heads' hair or skin tone is far
   * from the photo's (or, after the first board, from the first board's) is
   * at fault, so a budgeted retry can redo it and the closer try is kept. The
   * first board is retried before the others when its tones miss, as they
   * copy it. Absent: neither (the lab's behaviour). */
  photoLikeness?: boolean;
  /** head-edit: how the heads are finished to match the body's pixel art
   * (DEFAULT_HEAD_FINISH; each part can be turned off). Not used by
   * pipelines that redraw the whole figure. */
  finish?: Partial<HeadFinish>;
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
  /** head-edit: the model's head for this frame could not be used (no head,
   * or magenta left) and the finished sheet carries this frame's head instead. */
  borrowedFrom?: { animation: string; sourceFrame: number };
}

/** A frame whose head was taken from another frame of the same run (no call):
 * the model drew no usable head for it. For a pipeline that redraws the whole
 * figure, the frame shows the other frame's whole figure (always a frame of
 * the same animation). */
export interface BorrowedHead {
  animation: string;
  frame: number;
  fromAnimation: string;
  fromFrame: number;
  /** The faults that made the frame's own head unusable ("magenta left", "no head drawn"). */
  why: string;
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
  /** The tone check (`photoLikeness`): the board's lit hair tone and skin
   * (OKLab), their distances to the photo's and to the first board's, and
   * the faults found. */
  tone?: {
    hair: number[] | null;
    skin: number[] | null;
    hairToPhoto: number | null;
    skinToPhoto: number | null;
    hairToFirst: number | null;
    skinToFirst: number | null;
    faults: string[];
  };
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
  /** head-edit with `photoLikeness`: the words measured from the photo for
   * the prompt, how far the first board's hair tone was moved toward the
   * photo's, and the boards whose hair or skin ramp was moved (OKLab
   * distance moved). */
  likeness?: {
    words: PhotoWords;
    hairPull: number;
    toneShifts: { board: string; hair: number | null; skin: number | null }[];
  };
  /** head-edit: frames carrying another frame's head (CharacterResult.borrowedHeads). */
  borrowedHeads?: BorrowedHead[];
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
    /** With `relativeFit`: the board's body-fit limit. */
    fitLimit?: number;
    /** head-edit, measured only when `fit` is over FIT_LIMIT: how far (in
     * ball radii) the neck and shoulders under the head line up from where
     * the whole body does, i.e. how far the head lands off the neck it was
     * drawn on; null when the neck could not be measured. */
    neckOff?: number | null;
    /** head-edit: the head's hair and skin as the model drew it (board
     * pixels), and as finished on the sheet the game draws (head-tones.ts). */
    tones?: ToneRecord;
    finishedTones?: ToneRecord;
  }[];
}

/** A head's measured tones (head-tones.ts `HeadTones`), OKLab, rounded. */
export interface ToneRecord {
  hair: number[] | null;
  hairLight: number[] | null;
  skin: number[] | null;
  jaw: number | null;
  hairArea: number;
  hairFront: number;
  hairDown: number;
  hairBack: number;
  hairUp: number;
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
  /** Calls the step sent to `edit` and `segment`, and their sum as `budget`
   * counts them (a call the caller answers without paying, from its cache or
   * with an earlier answer, is counted all the same). */
  paidCalls: { edits: number; segmentations: number; counted: number };
  /** Retries the checks asked for, those sent to `edit`, and those the
   * budget did not cover. */
  retries: { wanted: number; made: number; skippedForBudget: number };
  /** One flattened sheet per scale plus its manifest; present when the body
   * layers for those scales were given. */
  hero?: { manifest: HeroManifest; sheets: ScaledSheet[] };
  /** head-edit: frames that carry another frame's head (see BorrowedHead);
   * empty when none was needed or the repair was over its limit (then
   * `usable` is false). */
  borrowedHeads: BorrowedHead[];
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
  /** `character-sheet`: the caller first draws the hero's model sheet (one
   * image call, `characterSheetPrompt`) and passes the panel cut from it
   * (`characterSheetReference`) as `head`, on a plain mannequin body. */
  needs?: 'character-sheet';
  /** A board with empty cells has them filled with repeats of its own frames,
   * and each frame keeps the better of its copies. The model re-arranges a
   * half-empty board (five punches on a board of eight came back moved,
   * enlarged or drawn as the reference's run), and holds a full grid. */
  fillBoards?: boolean;
  /** `headPixels`: how many pixels across the heads are on the game's
   * sprite at scale 1 (the median head ball's diameter). */
  prompt(
    count: number,
    withReference: boolean,
    character: string,
    head: HeadReference,
    headPixels?: number,
    /** Likeness words measured from a photo (`photoLikeness`). */
    likeness?: PhotoWords,
    /** The animations whose frames are on this board, in board order. */
    animations?: readonly string[],
    /** `CharacterPipelineInput.style`. */
    style?: HeroStyle,
  ): string;
  run(input: CharacterPipelineInput, deps: CharacterPipelineDeps): Promise<CharacterResult>;
}
