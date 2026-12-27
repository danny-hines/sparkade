// A stored game that plays itself: what it needs is loaded first, then it is
// built and started on a canvas. The attract mode and the library's previews
// both run on this.
import { GameHost } from '@sparkade/engine';
import { archetypes, type Archetype } from '@sparkade/archetypes';
import {
  designArchetypeFor,
  isShooterFamily,
  type RuntimeGameSpec,
  type ShooterSpec,
} from '@sparkade/shared';
import { api } from './api';
import { PilotBroker, playsItself } from './demo-pilot';
import { loadLikenessAssets } from './likeness-assets';
import { loadRecordedMusic, type RecordedMusic } from './recorded-music';
import { storedAdventure2Archetype } from './stored-adventure2';
import { storedFighter2Archetype } from './stored-fighter2';
import { storedHShooter2Archetype } from './stored-hshooter2';
import { storedPlatformer2Archetype } from './stored-platformer2';
import { storedShooter2Archetype } from './stored-shooter2';

export interface SelfPlayGame {
  spec: RuntimeGameSpec;
  archetype: Archetype;
  likeness: Awaited<ReturnType<typeof loadLikenessAssets>>;
  recordedMusic?: RecordedMusic;
}

export interface SelfPlay {
  host: GameHost;
  pilot: PilotBroker;
}

/** Everything the game is played with, or null for one that is not ready or
 * does not play itself. */
export async function loadSelfPlay(
  gameId: string,
  { music }: { music: boolean },
): Promise<SelfPlayGame | null> {
  const { item, spec: stored, assets } = await api.getGame(gameId);
  // A stored V2 game comes back with its own archetype ('platformer2').
  const spec = stored as RuntimeGameSpec | null;
  if (!spec || item.status !== 'ready' || !playsItself(spec.archetype)) return null;
  const [likeness, recordedMusic, archetype] = await Promise.all([
    // With the baked likeness the hero wears the same face as in the real game.
    loadLikenessAssets(gameId, assets),
    music ? loadRecordedMusic(gameId, assets) : undefined,
    // A V2 game's code and its own art load on demand.
    spec.archetype === 'platformer2'
      ? storedPlatformer2Archetype(gameId, spec, assets)
      : spec.archetype === 'shooter2'
        ? storedShooter2Archetype(gameId)
        : spec.archetype === 'hshooter2'
          ? storedHShooter2Archetype(gameId)
          : spec.archetype === 'fighter2'
            ? storedFighter2Archetype(gameId)
            : spec.archetype === 'adventure2'
              ? storedAdventure2Archetype(gameId)
              : archetypes[spec.archetype],
  ]);
  return { spec, archetype, likeness, ...(recordedMusic ? { recordedMusic } : {}) };
}

/** Builds the game on `canvas`, ready to `host.start()`. It loops for ever.
 * `music`: how loud, and how long it takes to come up; without it the game is
 * silent. Throws for a game this version cannot play. */
export function buildSelfPlay(
  canvas: HTMLCanvasElement,
  { spec, archetype, likeness, recordedMusic }: SelfPlayGame,
  music?: { volume: number; fadeInMs: number },
): SelfPlay {
  const pilot = new PilotBroker(
    designArchetypeFor(spec.archetype),
    isShooterFamily(spec.archetype) ? (spec as ShooterSpec).shooterStyle : undefined,
  );
  const host = new GameHost({
    canvas,
    spec,
    archetype,
    input: pilot,
    likeness,
    ...(recordedMusic ? { recordedMusic } : {}),
    volumes: { musicVol: music?.volume ?? 0, sfxVol: 0, uiVol: 0 },
    attract: true,
    silent: !music,
    ...(music ? { attractMusicFadeInMs: music.fadeInMs } : {}),
    callbacks: {
      onQuit: () => {},
      onVolumesChanged: () => {},
      initialScores: [],
      submitScore: async () => [],
    },
  });
  pilot.host = host;
  return { host, pilot };
}
