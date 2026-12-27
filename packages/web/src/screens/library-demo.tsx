// A game of the library playing itself, over its cover. It deliberately holds
// on the cover before the game starts to play: it loops forever, with soft
// music and no other sounds. Nothing is drawn while it loads, or for a game
// that is not ready.
import { useEffect, useRef, useState } from 'preact/hooks';
import type { ComponentChildren } from 'preact';
import type { ArchetypeId } from '@sparkade/shared';
import { buildSelfPlay, loadSelfPlay, type SelfPlay } from '../self-play';

const COVER_SHOWCASE_MS = 4_000;
const CROSSFADE_MS = 2_400;
const MUSIC = { volume: 0.3, fadeInMs: CROSSFADE_MS };

// The banner is wider-than-tall, so `cover` crops the game vertically. Choose
// which slice survives per archetype — for side-view games the FLOOR/hero at the
// bottom is what matters, so pin to the bottom and let the HUD/sky at the top go.
const CROP: Record<ArchetypeId, string> = {
  platformer: '50% 100%',
  fighter: '50% 100%',
  shooter: '50% 88%', // player sits low; keep a little sky for incoming enemies
  hshooter: '50% 55%',
  adventure: '50% 50%', // top-down: hero roams, no privileged edge
  racing: '50% 100%', // behind-craft view: road and HUD read at the bottom
};

export function LibraryDemo(props: {
  gameId: string;
  ready: boolean;
  archetype: ArchetypeId;
}): ComponentChildren {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [live, setLive] = useState(false);

  useEffect(() => {
    setLive(false);
    if (!props.ready) return undefined;
    let play: SelfPlay | null = null;
    let disposed = false;

    const showcase = setTimeout(() => {
      void (async () => {
        try {
          const game = await loadSelfPlay(props.gameId, { music: true });
          if (disposed || !game || !canvasRef.current) return;
          play = buildSelfPlay(canvasRef.current, game, MUSIC);
          play.host.start();
          setLive(true);
        } catch {
          /* demo is optional — leave the static cover in place */
        }
      })();
    }, COVER_SHOWCASE_MS);

    return () => {
      disposed = true;
      clearTimeout(showcase);
      play?.host.dispose();
    };
  }, [props.gameId, props.ready]);

  return (
    <div class="lib-demo" style={`--lib-demo-crossfade:${CROSSFADE_MS}ms`}>
      <canvas
        ref={canvasRef}
        class={`lib-demo-canvas ${live ? 'on' : ''}`}
        style={`object-position:${CROP[props.archetype] ?? '50% 88%'}`}
      />
    </div>
  );
}
