import type {
  CreationBrief,
  GameAssetManifest,
  GameMetaFile,
  GameSpec,
  GenerationFeedEvent,
  JobRecord,
  PublicGameLink,
  PublicGamePublication,
  CoverData,
  GameStatus,
} from './types';
import type { ArchetypeId } from './constants';

export interface CloudGenerationInput {
  promptText: string;
  idempotencyKey: string;
  sourceKind: 'voice' | 'preset' | 'surprise' | 'typed';
  requestedArchetype?: ArchetypeId;
  creationBrief?: CreationBrief;
  presetId?: string;
  /** Every game type the sending kiosk's build can install and play (its
   * engine registry), so the cloud never answers with one it cannot. A kiosk
   * that predates this field sends none and gets only the types in
   * `ARCHETYPE_IDS`. The ids are not checked against this build's own list:
   * a newer kiosk may name a type this cloud does not make yet. */
  playableArchetypes?: string[];
  /** The game types the sending kiosk's build can open before they are
   * finished, and keep up to date while they are played. Every kiosk installs
   * whatever a snapshot offers as `early`, whether or not its build can wait
   * for the rest of that type, so the cloud offers a type early only to a
   * kiosk that names it here. (platformer2 came before this field: it is
   * offered without.) Written and checked like `playableArchetypes`. */
  opensEarly?: string[];
}

/** The most ids a kiosk may list in `playableArchetypes`. */
export const PLAYABLE_ARCHETYPES_LIMIT = 32;
/** What one id in `playableArchetypes` looks like. */
export const PLAYABLE_ARCHETYPE_ID = /^[a-z][a-z0-9]{0,31}$/;

export interface CloudGenerationSnapshot {
  job: JobRecord;
  game: {
    id: string;
    title: string;
    tagline: string;
    archetype: ArchetypeId;
    status: GameStatus;
    createdAt: string;
    golden: boolean;
    jobId: string | null;
    costUsd: number | null;
    cover: CoverData | null;
    failure: { code: string; message: string } | null;
    engineVersion: string;
    archetypeVersion: string;
  };
  events: GenerationFeedEvent[];
  publicGame?: PublicGameLink;
  publication?: PublicGamePublication;
  /** The game can be played already, though the job is still running: its
   * first level can be, and the rest is being made (a platformer2, shooter2,
   * hshooter2, racing2 or adventure2 game with `openEarly`). A kiosk that predates this field
   * ignores it and installs the finished game as before. */
  early?: CloudEarlyGame;
}

/** An unfinished game that can be played. While it is offered, the job's
 * `bundle` and `assets` answer with the game as it stands. */
export interface CloudEarlyGame {
  /** Changes whenever more of the game is there to be fetched. */
  version: string;
  /** The asset roles that may still arrive. */
  pending: string[];
}

export interface CloudGameBundle {
  spec: GameSpec;
  meta: GameMetaFile;
  manifest: GameAssetManifest;
}

export interface CloudGenerationSession {
  origin: string;
  token: string;
  expiresAt: number;
}
