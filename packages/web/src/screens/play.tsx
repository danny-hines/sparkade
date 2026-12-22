// Play screen: fullscreen engine canvas. The GameHost owns the loop, pause,
// initials and leaderboard flow; the shell hands over the InputBroker and gets
// it back on quit.
import { useEffect, useRef, useState } from 'preact/hooks';
import type { ComponentChildren } from 'preact';
import { GameHost } from '@sparkade/engine';
import type { RuntimeGameSpec } from '@sparkade/shared';
import { api, type SettingsPayload } from '../api';
import { shellInput } from '../shell-input';
import { Btn } from '../icons';
import { RacingTouch } from '../racing-touch';
import { adaptiveKioskEnabled } from '../kiosk-viewport';
import type { Screen } from '../app';
import { takePlayableGame, type PlayableGame } from '../playable-game';

export function PlayScreen(props: {
  go: (s: Screen) => void;
  id: string;
  settings: SettingsPayload | null;
  onSettingsChanged: () => void;
}): ComponentChildren {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [error, setError] = useState('');
  const [gameHost, setGameHost] = useState<GameHost | null>(null);
  const [playingSpec, setPlayingSpec] = useState<RuntimeGameSpec | null>(null);

  useEffect(() => {
    let host: GameHost | null = null;
    let lateArt: ReturnType<PlayableGame['startLateArt']> = null;
    let disposed = false;

    void (async () => {
      try {
        const game = await takePlayableGame(props.id);
        if (disposed || !canvasRef.current) return;
        const { spec } = game;
        lateArt = game.startLateArt((art) => host?.adoptArt(art));

        // Hand raw input over to the engine for the duration of play.
        shellInput.setSuspended(true);
        shellInput.setRemapHoldEnabled(false);

        host = new GameHost({
          canvas: canvasRef.current,
          spec,
          archetype: game.archetype,
          input: shellInput.broker,
          likeness: game.likeness,
          recordedMusic: game.recordedMusic,
          ...(lateArt ? { lateArt } : {}),
          volumes: props.settings?.audio ?? { musicVol: 0.7, sfxVol: 0.8, uiVol: 0.4 },
          callbacks: {
            onQuit: () => {
              shellInput.setSuspended(false);
              props.go({ name: 'home', id: props.id });
            },
            onVolumesChanged: (v) => {
              void api.saveSettings({ audio: v }).then(props.onSettingsChanged);
            },
            initialScores: game.scores.map((s) => ({ initials: s.initials, score: s.score })),
            submitScore: async (initials, score) => {
              const rows = await api.submitScore(props.id, initials, score);
              return rows.map((s) => ({ initials: s.initials, score: s.score }));
            },
          },
        });
        setPlayingSpec(spec);
        setGameHost(host);
        host.start();
        // Development builds only: the running host, for checks in the console.
        if (import.meta.env.DEV)
          (window as Window & { sparkadePlay?: GameHost }).sparkadePlay = host;
      } catch (e) {
        setError(e instanceof Error ? e.message : 'Failed to load the game.');
      }
    })();

    return () => {
      disposed = true;
      lateArt?.stop();
      if (import.meta.env.DEV) delete (window as Window & { sparkadePlay?: GameHost }).sparkadePlay;
      host?.dispose();
      shellInput.setSuspended(false);
    };
  }, [props.id]);

  useEffect(() => {
    if (!error) return undefined;
    return shellInput.pushHandler((btn) => {
      if (btn === 'A' || btn === 'B') props.go({ name: 'home', id: props.id });
    });
  }, [error, props.go, props.id]);

  return (
    <div class="screen play-screen">
      {error ? (
        <div class="center-col">
          <div style="color:var(--danger);font-size:22px">{error}</div>
          <div style="color:var(--text-dim)">
            <Btn>A</Btn> Back
          </div>
        </div>
      ) : (
        <canvas ref={canvasRef} width={1024} height={600} />
      )}
      {/* Adaptive kiosks own touch controls, including the explicit off setting. */}
      {!error && gameHost && playingSpec?.archetype === 'racing' && !adaptiveKioskEnabled() && (
        <RacingTouch
          input={shellInput.broker}
          host={gameHost}
          traversal={playingSpec.identity?.traversal}
        />
      )}
    </div>
  );
}
