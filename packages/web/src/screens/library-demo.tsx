// A self-playing preview of a game, shown in the library's detail panel. It
// deliberately holds on the cover art before booting a GameHost in attract mode
// driven by a PilotBroker: the game plays itself, loops forever, and runs with
// soft music and no SFX. Falls back to the static cover while dwelling/loading
// or for games that aren't ready.
import { useEffect, useRef, useState } from 'preact/hooks';
import type { ComponentChildren } from 'preact';
import { GameHost } from '@sparkade/engine';
import { archetypes } from '@sparkade/archetypes';
import {
  designArchetypeFor,
  isShooterFamily,
  type ArchetypeId,
  type RuntimeGameSpec,
  type ShooterSpec,
} from '@sparkade/shared';
import { api } from '../api';
import { PilotBroker } from '../demo-pilot';
import { loadLikenessAssets } from '../likeness-assets';
import { storedPlatformer2Archetype } from '../stored-platformer2';
import { storedFighter2Archetype } from '../stored-fighter2';
import { storedHShooter2Archetype } from '../stored-hshooter2';
import { storedShooter2Archetype } from '../stored-shooter2';
import { loadRecordedMusic } from '../recorded-music';

const COVER_SHOWCASE_MS = 4_000;
const CROSSFADE_MS = 2_400;
const DEMO_VOLUMES = { musicVol: 0.3, sfxVol: 0, uiVol: 0 }; // soft theme, no SFX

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
  fallback: ComponentChildren;
}): ComponentChildren {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [live, setLive] = useState(false);

  useEffect(() => {
    setLive(false);
    if (!props.ready) return undefined;
    let host: GameHost | null = null;
    let disposed = false;

    const showcase = setTimeout(() => {
      void (async () => {
        try {
          const detail = await api.getGame(props.gameId);
          // A stored V2 game comes back with its own archetype ('platformer2').
          const spec = detail.spec as RuntimeGameSpec | null;
          if (disposed || !spec || detail.item.status !== 'ready' || !canvasRef.current) return;
          // A 3D race needs most of a cabinet's graphics memory: the library
          // keeps showing its cover.
          if (spec.archetype === 'racing2') return;
          // Load the baked likeness so the demo hero wears the SAME face as the
          // real game (photo games composite it onto the hero head — without it
          // the demo would show a different, faceless sprite).
          const recordedMusicLoading = loadRecordedMusic(props.gameId, detail.assets);
          const likeness = await loadLikenessAssets(props.gameId, detail.assets);
          const recordedMusic = await recordedMusicLoading;
          // platformer2: its code and the game's own hero load on demand.
          const archetype =
            spec.archetype === 'platformer2'
              ? await storedPlatformer2Archetype(props.gameId, spec, detail.assets)
              : spec.archetype === 'shooter2'
                ? await storedShooter2Archetype(props.gameId)
                : spec.archetype === 'hshooter2'
                  ? await storedHShooter2Archetype(props.gameId)
                  : spec.archetype === 'fighter2'
                    ? await storedFighter2Archetype(props.gameId)
                    : archetypes[spec.archetype];
          if (disposed || !canvasRef.current) return;
          host = new GameHost({
            canvas: canvasRef.current,
            spec,
            archetype,
            input: new PilotBroker(
              designArchetypeFor(spec.archetype),
              isShooterFamily(spec.archetype) ? (spec as ShooterSpec).shooterStyle : undefined,
            ),
            likeness,
            recordedMusic,
            volumes: DEMO_VOLUMES,
            attract: true,
            attractMusicFadeInMs: CROSSFADE_MS,
            callbacks: {
              onQuit: () => {},
              onVolumesChanged: () => {},
              initialScores: [],
              submitScore: async () => [],
            },
          });
          host.start();
          if (!disposed) setLive(true);
        } catch {
          /* demo is optional — leave the static cover in place */
        }
      })();
    }, COVER_SHOWCASE_MS);

    return () => {
      disposed = true;
      clearTimeout(showcase);
      host?.dispose();
    };
  }, [props.gameId, props.ready]);

  return (
    <div class="lib-demo" style={`--lib-demo-crossfade:${CROSSFADE_MS}ms`}>
      <canvas
        ref={canvasRef}
        class={`lib-demo-canvas ${live ? 'on' : ''}`}
        style={`object-position:${CROP[props.archetype] ?? '50% 88%'}`}
      />
      <div class={`lib-demo-fallback ${live ? 'off' : ''}`}>{props.fallback}</div>
    </div>
  );
}
