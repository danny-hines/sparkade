// The gym: the waiting room of a painted fight, playable while the game is
// being made. The player spars with weak robots, as one themself, by the
// fight's own rules and controls (./sparring.ts); ./state.ts decides what else
// happens and ./look.ts draws it.
//
// It runs in the ordinary GameHost, so it has the shell's controls, volumes and
// pause menu, but it is no archetype of a game: it is not in the archetype
// registry, nothing generates it, and its spec is never stored or linted.
import type { ArchetypeRuntime } from '@sparkade/engine';
import type { ControlLabel, FighterSpec } from '@sparkade/shared';
import type { PaintedFighter } from '../fighter2/painted-fight';
import { letGo, type GymArt } from './art';
import { faceOf, GymLook, type OwnFighter } from './look';
import { SparringGame } from './sparring';
import { gymSpec } from './spec';
import { GymState } from './state';

const CONTROLS: ControlLabel[] = [
  { button: 'LEFT', label: 'Walk' },
  { button: 'RIGHT', label: 'Walk' },
  { button: 'UP', label: 'Jump' },
  { button: 'DOWN', label: 'Crouch' },
  { button: 'Y', label: 'High punch' },
  { button: 'B', label: 'Low punch' },
  { button: 'X', label: 'High kick' },
  { button: 'A', label: 'Low kick' },
  { button: 'L', label: 'Block' },
];

export interface Gym {
  readonly spec: FighterSpec;
  readonly archetype: ArchetypeRuntime;
  /** Report what has been made here; the gym shows it in its own time. */
  readonly state: GymState;
  /** The player's own fighter, painted. The first one takes the robot's place;
   * a later one, corrected, that one's. */
  showFighter(fighter: PaintedFighter): void;
  /** The first arena, as it is seen through the gate. */
  showArena(picture: CanvasImageSource): void;
  /** Gives the memory back that the game needs next. Nothing is drawn after. */
  close(): void;
}

export interface GymOptions {
  art: GymArt;
  onEnter(): void;
  /** What SELECT opens, if the shell has something to open. */
  select?: { label: string; open(): void };
}

export function createGym(options: GymOptions): Gym {
  const state = new GymState();
  const own: OwnFighter = { fighter: null, arena: null };
  let look: GymLook | null = null;
  return {
    spec: gymSpec(),
    state,
    archetype: {
      id: 'gym',
      version: '1',
      controlHelp: options.select
        ? [...CONTROLS, { button: 'SELECT', label: options.select.label }]
        : CONTROLS,
      create: (engine) => {
        look = new GymLook(engine, options.art, state, own, options);
        return new SparringGame(engine, state, look, options);
      },
    },
    showFighter(fighter) {
      const before = own.fighter;
      own.fighter = fighter;
      const face = faceOf(fighter);
      if (face) state.setSlot('you', { face });
      state.callFighter();
      look?.refreshFighter();
      if (before) letGo(before.sheet);
    },
    showArena(picture) {
      own.arena = picture;
    },
    close: () => look?.close(),
  };
}
