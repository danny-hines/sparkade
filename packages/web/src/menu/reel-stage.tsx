// Where the attract mode's games are played: over the whole menu, with a line
// at the bottom that says what it is and that any button ends it.
import { useEffect, useRef } from 'preact/hooks';
import type { ComponentChildren } from 'preact';
import { buildSelfPlay, type SelfPlayGame } from '../self-play';
import { shellInput } from '../shell-input';
import type { ReelGame, ReelStep } from './reel';

/** Builds a game on a canvas of its own in `stage`; both go together. */
export function reelGame(stage: HTMLElement, game: SelfPlayGame): ReelGame {
  const canvas = document.createElement('canvas');
  const { host, pilot } = buildSelfPlay(canvas, game);
  stage.prepend(canvas);
  return {
    start: () => host.start(),
    hold: (held) => host.setHeld(held),
    get stuck() {
      return pilot.stuck;
    },
    dispose: () => {
      host.dispose();
      canvas.remove();
      // Its memory now, not when it is collected.
      canvas.width = canvas.height = 0;
    },
  };
}

export function ReelStage(props: {
  stage: { current: HTMLDivElement | null };
  step: ReelStep;
  title: string;
  onInput: () => void;
}): ComponentChildren {
  const { step } = props;
  const covers = step === 'dive' || step === 'play' || step === 'out';
  const onInput = useRef(props.onInput);
  onInput.current = props.onInput;
  useEffect(() => (covers ? shellInput.drawCurtain(() => onInput.current()) : undefined), [covers]);
  return (
    <div
      class={`menu-reel ${covers ? `at-${step}` : ''}`}
      ref={props.stage}
      aria-hidden="true"
      onPointerDown={(event) => event.stopPropagation()}
      // Once the finger is up: what is under it is not touched as well.
      onPointerUp={() => setTimeout(() => onInput.current())}
      onContextMenu={(event) => event.preventDefault()}
    >
      <div class="menu-reel-line">
        <span>{props.title}</span>
        <b>PRESS ANY BUTTON</b>
      </div>
    </div>
  );
}
