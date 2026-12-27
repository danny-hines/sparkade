// The archetype interface — layer 2 of the three-layer architecture.
import type { EngineContext, GameInstance } from '@sparkade/engine';
import type {
  ContentFloors,
  ControlLabel,
  LintError,
  RuntimeArchetypeId,
  RuntimeGameSpec,
} from '@sparkade/shared';

export interface Archetype {
  id: RuntimeArchetypeId;
  version: string;
  /** Full JSON Schema for this archetype's game.json (from @sparkade/shared). */
  schema: Record<string, unknown>;
  /** Semantic checks beyond schema; errors carry {code, path, message}. */
  lint(spec: RuntimeGameSpec): LintError[];
  /** Crude duration estimate (seconds of meaningful interactive play). */
  estimateDurationS(spec: RuntimeGameSpec): number;
  create(engine: EngineContext, spec: RuntimeGameSpec): GameInstance;
  /** Its world is painted, not pixel art. */
  painted?: boolean;
  /** Its games show their world on a canvas of their own, under the host's. */
  ownCanvas?: boolean;
  /** Shown on the pre-game "how to play" card and the pause Controls screen. */
  controlHelp: ControlLabel[];
  /** Optional per-game labels for mechanics whose fiction is authored in the spec. */
  controlHelpFor?(spec: RuntimeGameSpec): ControlLabel[];
  /** Machine-checkable minimums (also listed in prompt templates). */
  contentFloors: ContentFloors;
}
