// Play screen: fullscreen engine canvas. The GameHost owns the loop, pause,
// initials and leaderboard flow; the shell hands over the InputBroker and gets
// it back on quit.
import { useEffect, useRef, useState } from 'preact/hooks';
import type { ComponentChildren } from 'preact';
import { GameHost } from '@sparkade/engine';
import { archetypes } from '@sparkade/archetypes';
import type { RuntimeGameSpec } from '@sparkade/shared';
import { api, type AssetFileName, type GameDetail, type SettingsPayload } from '../api';
import { shellInput } from '../shell-input';
import { Btn } from '../icons';
import { RacingTouch } from '../racing-touch';
import { adaptiveKioskEnabled } from '../kiosk-viewport';
import type { Screen } from '../app';
import { loadLikenessAssets } from '../likeness-assets';
import { createLateArt, heroArtVersion, terrainArtVersion, versionedAssetUrl } from '../late-art';
import { storedPlatformer2 } from '../stored-platformer2';
import { loadRecordedMusic } from '../recorded-music';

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
    let lateArt: ReturnType<typeof createLateArt<GameDetail['assets']>> | null = null;
    let disposed = false;

    void (async () => {
      try {
        const detail = await api.getGame(props.id);
        // A stored platformer2 game comes back with archetype 'platformer2'.
        const spec = detail.spec as RuntimeGameSpec | null;
        if (!spec || detail.item.status !== 'ready') {
          setError('This game is not playable yet.');
          return;
        }
        const scores = await api.getScores(props.id).catch(() => []);
        // A game the server opened once its first level was ready: its art
        // is fetched by content version, and while the rest is still being
        // made the running game is kept up to date (late-art.ts).
        const loadArt = (
          assets: typeof detail.assets,
          versions: Record<string, string> | undefined,
        ) =>
          loadLikenessAssets(
            props.id,
            assets,
            versions
              ? (filename) =>
                  versionedAssetUrl(api.assetUrl(props.id, filename), filename, versions)
              : undefined,
          );
        const recordedMusicLoading = loadRecordedMusic(props.id, detail.assets);
        const likeness = await loadArt(detail.assets, detail.lateArt?.versions);
        const recordedMusic = await recordedMusicLoading;
        // platformer2 draws its hero from the game's own sheet, loaded on
        // demand; a hero stored again while the game runs is loaded again and
        // shown from the next level start.
        const urlFor = (versions: Record<string, string>) => (filename: AssetFileName) =>
          versionedAssetUrl(api.assetUrl(props.id, filename), filename, versions);
        let heroVersion = heroArtVersion(detail.lateArt?.versions ?? {});
        let terrainVersion = terrainArtVersion(detail.lateArt?.versions ?? {});
        const hero =
          spec.archetype === 'platformer2'
            ? await storedPlatformer2(
                props.id,
                spec,
                detail.lateArt ? urlFor(detail.lateArt.versions) : undefined,
                detail.assets,
              )
            : null;
        if (detail.lateArt?.finishing && !disposed)
          lateArt = createLateArt({
            initial: detail.lateArt,
            fetchState: () => api.getGame(props.id),
            load: async (assets, versions) => {
              const version = heroArtVersion(versions);
              if (hero && version !== heroVersion) {
                await hero.reload(urlFor(versions));
                heroVersion = version;
              }
              // A level's painted terrain that landed since: drawn from that
              // level's start.
              const painted = terrainArtVersion(versions);
              if (hero && painted !== terrainVersion) {
                await hero.reloadTerrain(assets, urlFor(versions));
                terrainVersion = painted;
              }
              return loadArt(assets, versions);
            },
            adopt: (art) => host?.adoptArt(art),
          });
        const archetype =
          spec.archetype === 'platformer2' ? hero!.archetype : archetypes[spec.archetype];
        if (disposed || !canvasRef.current) return;

        // Hand raw input over to the engine for the duration of play.
        shellInput.setSuspended(true);
        shellInput.setRemapHoldEnabled(false);

        host = new GameHost({
          canvas: canvasRef.current,
          spec,
          archetype,
          input: shellInput.broker,
          likeness,
          recordedMusic,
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
            initialScores: scores.map((s) => ({ initials: s.initials, score: s.score })),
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
