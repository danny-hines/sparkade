// racing2: the racer in real 3D, on courses drawn for each game, in painted
// places, with painted racers who drive, ride or run. Never offered (see
// DEV_ARCHETYPE_IDS); generated only with the racing2 generation setting on, as
// a racing game, and stored as racing2. A stored one races in its own art
// (packages/web/src/stored-racing2.ts). Where that cannot be loaded, or there is
// no 3D graphics, it is played as the racing game it was designed as.
import type { EngineContext, GameInstance, InputSnapshot } from '@sparkade/engine';
import type { Racing2Spec, RacingSpec, RuntimeGameSpec } from '@sparkade/shared';
import type { Archetype } from '../types';
import { racing } from '../racing/index';
import { COURSE_STYLES } from './course';
import { Racing2Game, racing2Controls, type Racing2Art } from './game';
import { WAYS } from './ways';

export { racing2Controls, rivalScales, type Racing2Art } from './game';

/** The same cup for a painted 3D world, which has light and air of its own: the
 * pixel game's tint and weather would only lie flat over it. */
export const toRacing2Spec = ({ weather: _weather, ...spec }: RacingSpec): Racing2Spec => ({
  ...spec,
  archetype: 'racing2',
  lighting: 'none',
});
const asRacingSpec = (spec: RuntimeGameSpec): RacingSpec =>
  ({ ...spec, archetype: 'racing' }) as RacingSpec;

/** Seconds of racing in a cup, at the pace of a player who gets round well. */
export function cupSeconds(ride: Racing2Art['ride']): number {
  const { course, top } = ride === 'hover' ? { course: 1, top: 80 } : WAYS[ride];
  return Object.values(COURSE_STYLES).reduce(
    (sum, { length }) => sum + (3 * length * course) / (top * 0.85),
    0,
  );
}

/** The game in 3D for as long as it can be shown; from then on the plain one. */
class Racing2 implements GameInstance {
  game: GameInstance;

  constructor(
    private engine: EngineContext,
    private spec: Racing2Spec,
    art: Racing2Art,
  ) {
    try {
      this.game = new Racing2Game(engine, spec, art);
    } catch (error) {
      console.error('this racer cannot be shown in 3D:', error);
      this.game = this.plain();
    }
  }
  private plain(): GameInstance {
    return racing.create(this.engine, asRacingSpec(this.spec));
  }

  start(): void {
    this.game.start();
  }
  update(dt: number, input: InputSnapshot): void {
    if (this.game instanceof Racing2Game && this.game.lost) {
      this.game.dispose();
      this.game = this.plain();
      this.game.start();
    }
    this.game.update(dt, input);
  }
  render(): void {
    // The plain game paints the whole of what the 3D one left see-through.
    this.game.render();
  }
  renderHud(): void {
    this.game.renderHud?.();
  }
  restart(): void {
    this.game.restart();
  }
  setPaused(paused: boolean): void {
    this.game.setPaused?.(paused);
  }
  get hud() {
    return this.game.hud;
  }
  get result() {
    return this.game.result;
  }
  get waitingForArt() {
    return this.game.waitingForArt ?? false;
  }
  get worldCanvas() {
    return this.game.worldCanvas ?? null;
  }
  dispose(): void {
    this.game.dispose();
  }
}

export function racing2Archetype(art?: Racing2Art): Archetype {
  return {
    ...racing,
    id: 'racing2',
    ...(art ? { painted: true, ownCanvas: true, controlHelp: racing2Controls(art.ride) } : {}),
    create: (engine, spec) =>
      art
        ? new Racing2(engine, spec as Racing2Spec, art)
        : racing.create(engine, asRacingSpec(spec)),
    lint: (spec) => racing.lint(asRacingSpec(spec)),
    estimateDurationS: (spec) =>
      art ? cupSeconds(art.ride) : racing.estimateDurationS(asRacingSpec(spec)),
  };
}

export const racing2: Archetype = /* @__PURE__ */ racing2Archetype();
