import type { SegmentationMaskRecord } from '@meta-sam/parser';
import type { CompleteRequest, CompleteResponse, StageName } from '@sparkade/shared';
import type { Db } from '../storage/db';

/** Control flow for one branch reaching an unfinished external dependency. */
export class PipelineSuspended extends Error {
  readonly code = 'suspended';
  constructor() {
    super('Waiting for cloud steps');
    this.name = 'PipelineSuspended';
  }
}

/** The runner needs a job ledger, not a particular database implementation. */
export type PipelineStore = Pick<
  Db,
  | 'getJob'
  | 'getJobForGame'
  | 'getJobByIdempotencyKey'
  | 'insertJob'
  | 'updateJob'
  | 'listJobs'
  | 'getGame'
  | 'listGames'
  | 'upsertGame'
  | 'setGameStatus'
  | 'setGameCost'
  | 'resetGameForRetry'
  | 'reconcileInterruptedJobs'
  | 'closeInterruptedOpenJobs'
  | 'jobPriceSnapshot'
  | 'jobImagePriceSnapshot'
  | 'insertUsage'
  | 'gameCost'
  | 'usageForGame'
  | 'insertRepairEvent'
  | 'repairEventsForJob'
  | 'appendGenerationEvent'
>;

export interface DurableImageRequest {
  role: string;
  label: string;
  prompt: string;
  reference?: Buffer;
  size?: string;
}

export interface DurableSegmentRequest {
  role: string;
  concept: string;
  /** PNG sent to SAM 3.1. */
  image: Buffer;
}

/** One picture edited by a named image model (`providers/image-edit.ts`),
 * instead of the host's own image model: the platformer2 hero's edits. */
export interface DurableImageEditRequest {
  role: string;
  /** `<provider>:<model id>`, as `platformer2.heroImageModel` is written. */
  model: string;
  prompt: string;
  /** PNG sent to the model; without one it paints from the words alone. */
  image?: Buffer;
  /** Further pictures the model looks at (PNG or JPEG), named in `prompt`;
   * only for a model that takes several (`imageEditTakesReferences`). */
  references?: readonly Buffer[];
  /** The size asked for; the answer is resized to it. */
  width: number;
  height: number;
  /** The named resolution asked of the model (`2K`, `4K`); a host that does
   * not know the field asks for its usual one. */
  imageSize?: string;
}

/** One clip from the music model (`providers/fal-music.ts`): the platformer2
 * recorded tracks. */
export interface DurableMusicRequest {
  role: string;
  model: string;
  prompt: string;
  seconds: number;
}

export interface DurablePipelineCalls {
  abort: AbortController;
  suspended(): boolean;
  /** The job's game folder now holds a playable, unfinished game (a
   * platformer2 job with `openEarly`): called in each pass that ends with one
   * and more work to come, with the asset roles that may still arrive. */
  opened?(pending: string[]): void;
  /** The game is opened before it is finished, on what the steps of turn 0
   * make: until it is, a pass is given the answers in turns (`answersHeld` in
   * durable-pass.ts). `turn` goes by a step's role; a text step is always 0. */
  takesTurns?(turn: (role: string) => number): void;
  complete(stage: StageName, request: CompleteRequest, model: string): Promise<CompleteResponse>;
  image(request: DurableImageRequest): Promise<{ image: Buffer; imageCount: number }>;
  /** SAM 3.1 concept segmentation. Hosts without it skip optional
   * segmentation steps. */
  segment?(request: DurableSegmentRequest): Promise<{ masks: SegmentationMaskRecord[] }>;
  /** Hosts without it draw the platformer2 hero with `image`. */
  imageEdit?(request: DurableImageEditRequest): Promise<{ image: Buffer; costUsd: number | null }>;
  /** Hosts without it make no recorded music (the game plays its composed
   * music). The answer is the model's audio file, a WAV. */
  music?(request: DurableMusicRequest): Promise<{ audio: Buffer; costUsd: number | null }>;
}
