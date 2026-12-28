// Everything the play screen needs to start a stored game: its spec and code,
// its art and recorded music, its scores. The loading room gets it ready while
// the player is still walking to the door, so the game opens at once.
import type { ArchetypeRuntime, GameHost, LikenessAssets } from '@sparkade/engine';
import { archetypes } from '@sparkade/archetypes';
import type { RuntimeGameSpec, ScoreRow } from '@sparkade/shared';
import { api, type AssetFileName, type GameDetail } from './api';
import { createLateArt, heroArtVersion, terrainArtVersion, versionedAssetUrl } from './late-art';
import { loadLikenessAssets } from './likeness-assets';
import { loadRecordedMusic, type RecordedMusic } from './recorded-music';
import { storedPlatformer2 } from './stored-platformer2';
import { storedFighter2Archetype } from './stored-fighter2';
import { storedAdventure2 } from './stored-adventure2';
import { storedHShooter2 } from './stored-hshooter2';
import { storedRacing2 } from './stored-racing2';
import { storedShooter2 } from './stored-shooter2';

type GameLateArt = ReturnType<typeof createLateArt<GameDetail['assets']>>;
/** How long a V2 level waits to be painted, while the player has something to
 * do: a bonus lap, bonus waves, or a hunt for gems. */
const PAINTED_MAX_WAIT_MS = 120_000;

export interface PlayableGame {
  spec: RuntimeGameSpec;
  archetype: ArchetypeRuntime;
  likeness: LikenessAssets | null;
  recordedMusic: RecordedMusic;
  scores: ScoreRow[];
  /** For a game the server opened early: keeps it up to date while it is
   * played, from now on. Null for a finished one. `host`: whoever plays it, once
   * there is one. */
  startLateArt(
    host: () => Pick<GameHost, 'adoptArt' | 'adoptMusic'> | null | undefined,
  ): GameLateArt | null;
}

export async function loadPlayableGame(id: string): Promise<PlayableGame> {
  const detail = await api.getGame(id);
  // A stored V2 game comes back with its own archetype ('platformer2').
  const spec = detail.spec as RuntimeGameSpec | null;
  if (!spec || detail.item.status !== 'ready') throw new Error('This game is not playable yet.');
  const scores = await api.getScores(id).catch(() => []);
  // A game the server opened once its first level was ready: its art is
  // fetched by content version, and while the rest is still being made the
  // running game is kept up to date (late-art.ts).
  const loadArt = (assets: typeof detail.assets, versions: Record<string, string> | undefined) =>
    loadLikenessAssets(
      id,
      assets,
      versions
        ? (filename) => versionedAssetUrl(api.assetUrl(id, filename), filename, versions)
        : undefined,
    );
  const urlFor = (versions: Record<string, string>) => (filename: AssetFileName) =>
    versionedAssetUrl(api.assetUrl(id, filename), filename, versions);
  const firstUrlFor = detail.lateArt ? urlFor(detail.lateArt.versions) : undefined;
  const recordedMusicLoading = loadRecordedMusic(id, detail.assets, firstUrlFor);
  const likeness = await loadArt(detail.assets, detail.lateArt?.versions);
  const recordedMusic = await recordedMusicLoading;
  // platformer2 draws its hero from the game's own sheet, loaded on demand; a
  // hero stored again while the game runs is loaded again and shown from the
  // next level start.
  let heroVersion = heroArtVersion(detail.lateArt?.versions ?? {});
  let terrainVersion = terrainArtVersion(detail.lateArt?.versions ?? {});
  const hero =
    spec.archetype === 'platformer2'
      ? await storedPlatformer2(id, spec, firstUrlFor, detail.assets)
      : null;
  // racing2, shooter2, hshooter2 and adventure2: a later level may still be on
  // its way.
  const cup = spec.archetype === 'racing2' ? await storedRacing2(id, firstUrlFor) : null;
  const flight =
    spec.archetype === 'shooter2'
      ? await storedShooter2(id, firstUrlFor)
      : spec.archetype === 'hshooter2'
        ? await storedHShooter2(id, firstUrlFor)
        : null;
  const quest = spec.archetype === 'adventure2' ? await storedAdventure2(id, firstUrlFor) : null;
  const inLevels = flight ?? quest;
  const levels = cup
    ? { has: cup.hasRace, reload: cup.reload }
    : inLevels && { has: inLevels.hasLevel, reload: inLevels.reload };
  const tracks = new Set(Object.keys(recordedMusic));
  const archetype =
    spec.archetype === 'platformer2'
      ? hero!.archetype
      : spec.archetype === 'shooter2' || spec.archetype === 'hshooter2'
        ? flight!.archetype
        : spec.archetype === 'fighter2'
          ? await storedFighter2Archetype(id)
          : spec.archetype === 'racing2'
            ? cup!.archetype
            : spec.archetype === 'adventure2'
              ? quest!.archetype
              : archetypes[spec.archetype];
  return {
    spec,
    archetype,
    likeness,
    recordedMusic,
    scores,
    startLateArt: (host) =>
      detail.lateArt?.finishing
        ? createLateArt({
            initial: detail.lateArt,
            fetchState: () => api.getGame(id),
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
              await levels?.reload(urlFor(versions));
              // A track the game plays already stays as it is until next time.
              const music = await loadRecordedMusic(id, assets, urlFor(versions), tracks);
              for (const track of Object.keys(music)) tracks.add(track);
              host()?.adoptMusic(music);
              return loadArt(assets, versions);
            },
            adopt: (art) => host()?.adoptArt(art),
            ...(levels ? { hasLevel: levels.has, maxWaitMs: PAINTED_MAX_WAIT_MS } : {}),
          })
        : null,
  };
}

let prepared: { id: string; game: Promise<PlayableGame> } | null = null;

/** Load a game now, to be played soon. One at a time: a kiosk has little memory. */
export function prepareGame(
  id: string,
  load: (id: string) => Promise<PlayableGame> = loadPlayableGame,
): void {
  if (prepared?.id === id) return;
  const game = load(id);
  // Whoever plays it hears of a failure by loading it again.
  game.catch(() => {});
  prepared = { id, game };
}

/** The player went somewhere else: let the prepared game go. */
export function forgetPreparedGame(id: string): void {
  if (prepared?.id === id) prepared = null;
}

/** The game to play: the prepared one if it is this one and loaded well. */
export async function takePlayableGame(
  id: string,
  load: (id: string) => Promise<PlayableGame> = loadPlayableGame,
): Promise<PlayableGame> {
  const ready = prepared?.id === id ? prepared.game : null;
  prepared = null;
  return ready ? ready.catch(() => load(id)) : load(id);
}
