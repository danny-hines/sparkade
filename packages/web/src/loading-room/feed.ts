// What a waiting room does with each thing the generator reports. The
// events are the ones the building screen lists (`GenerationFeedEvent`); this
// file only decides, and ./controller carries it out.
import type { RoomPieceLook } from '@sparkade/archetypes';
import type { GenerationFeedEvent, JobEvent } from '@sparkade/shared';
import { generationAssetKind } from '../generation-feed';

export type RoomAction =
  /** What the machine's screen says. */
  | { type: 'status'; text: string }
  /** The game has a name, and colours. */
  | { type: 'game'; title: string; accent: string | null }
  /** Something finished: it rides the belt. `filename` is null for a piece
   * that is not a file (the design). */
  | {
      type: 'piece';
      id: string;
      label: string;
      look: RoomPieceLook;
      filename: string | null;
      width: number;
      height: number;
      /** A sprite's longer side on the belt, in world units. */
      size?: number;
    }
  /** The player's hero can be loaded. */
  | { type: 'hero' };

/** The waiting rooms: the workshop for a painted platformer, the hangar for a
 * painted shooter, whose ship is seen from the side when it is a horizontal
 * one, the gym for a painted fighter, the test track for a painted racer, and the
 * test dungeon for a painted adventure. No other kind of game has one. */
export type RoomKind =
  'workshop' | 'hangar' | 'side-hangar' | 'gym' | 'test-track' | 'test-dungeon';

/** The room for the job these events are of, or null. The first event says
 * what is made; a cloud that does not yet is known by a platformer hero's
 * first step, which no other kind has. */
export function roomKind(events: readonly GenerationFeedEvent[]): RoomKind | null {
  for (const { payload } of events) {
    if (payload?.makes === 'platformer2' || payload?.hero === 'body-start') return 'workshop';
    if (payload?.makes === 'shooter2') return 'hangar';
    if (payload?.makes === 'hshooter2') return 'side-hangar';
    if (payload?.makes === 'fighter2') return 'gym';
    if (payload?.makes === 'racing2') return 'test-track';
    if (payload?.makes === 'adventure2') return 'test-dungeon';
  }
  return null;
}

/** Whether the building screen cannot tell yet if this job has a room: its
 * state or its history has not arrived. It shows neither the room nor the list
 * until it can, or the list would flash by before the room. */
export function roomUndecided(
  job: JobEvent | null,
  events: readonly GenerationFeedEvent[],
  historyIn: boolean,
): boolean {
  if (job && job.type !== 'progress') return false;
  return roomKind(events) ? job === null : !historyIn;
}

/** The hero's own files: never on the belt, where the player would see their
 * hero before the robot changes into it. */
const HERO_ROLE = /^platformer2Hero/;
/** Cut out on transparency: shown as they are, without a picture frame. */
const SPRITE_ROLE = /^platformer(Prop|Enemy|Boss)/;

/** About how large each cut-out is in the game, in world units along its
 * longer side (the hero is 28 tall). The gate and the boss are larger than
 * the belt has room for. */
const SPRITE_SIZES: readonly [RegExp, number][] = [
  [/Projectile/, 11],
  [/^platformerProp(Collectible|Health|Powerup)/, 14],
  [/^platformerPropSpring/, 15],
  [/^platformerEnemy/, 22],
  [/^platformerPropCheckpoint/, 26],
  [/^platformer(PropExitGate|Boss)/, 28],
];
export const roomSpriteSize = (role: string): number =>
  SPRITE_SIZES.find(([kind]) => kind.test(role))?.[1] ?? 16;

const LABELS: Record<string, string> = {
  keyArt: 'Cover',
  storyIntro: 'Opening scene',
  storyBoss: 'Boss scene',
  storyVictory: 'Victory scene',
  storyDefeat: 'Defeat scene',
  generatedPortrait: 'Portrait',
  generatedPortraitDefeat: 'Sad portrait',
  platformer2MusicLevel: 'Level music',
  platformer2MusicBoss: 'Boss music',
  platformer2TerrainBoss: 'Boss arena',
  platformerBackdropBoss: 'Boss sky',
  platformerBoss: 'The boss',
};

/** A short name for a finished asset, from its role. */
export function roomPieceLabel(role: string): string {
  const known = LABELS[role];
  if (known) return known;
  const ground = /^platformer2TerrainLevel(\d)$/.exec(role);
  if (ground) return `Level ${ground[1]} ground`;
  const sky = /^platformerBackdropLevel(\d)$/.exec(role);
  if (sky) return `Level ${sky[1]} background`;
  const words = role
    .replace(/^platformer2?(Prop|Enemy)?/, '')
    .replace(/([a-z])([A-Z0-9])/g, '$1 $2')
    .trim()
    .toLowerCase();
  return (words.charAt(0).toUpperCase() + words.slice(1)).slice(0, 24) || 'New art';
}

/** The liveliest colour of a palette: bright and far from grey. */
export function accentColor(palette: readonly unknown[]): string | null {
  let best: string | null = null;
  let bestScore = 0;
  for (const color of palette) {
    if (typeof color !== 'string' || !/^#[0-9a-f]{6}$/i.test(color)) continue;
    const channels = [1, 3, 5].map((at) => parseInt(color.slice(at, at + 2), 16) / 255);
    const high = Math.max(...channels);
    const low = Math.min(...channels);
    if (high < 0.6) continue;
    const score = (high - low) * high;
    if (score > bestScore) {
      bestScore = score;
      best = color;
    }
  }
  return best;
}

const text = (value: unknown): string => (typeof value === 'string' ? value.trim() : '');
const size = (value: unknown): number =>
  typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : 0;

/** What one event means for the room, in order; often nothing. */
export function roomActions(event: GenerationFeedEvent): RoomAction[] {
  const payload = event.payload ?? {};
  switch (event.kind) {
    case 'progress':
      // Work that is starting ends in dots; the rest are the pipeline's notes
      // on what it finished, and the belt shows that better.
      return /(…|\.\.\.)$/.test(event.message)
        ? [{ type: 'status', text: event.message.replace(/(…|\.\.\.)$/, '').replace(/’/g, "'") }]
        : [];
    case 'decision': {
      const title = text(payload.title);
      if (!title) return [];
      return [
        { type: 'game', title, accent: accentColor(asArray(payload.palette)) },
        {
          type: 'piece',
          id: 'design',
          label: 'The design',
          look: 'plan',
          filename: null,
          width: 0,
          height: 0,
        },
      ];
    }
    case 'asset': {
      const role = text(payload.role);
      const filename = text(payload.filename);
      if (role === 'platformer2HeroManifest') return [{ type: 'hero' }];
      const kind = generationAssetKind(filename);
      if (!role || !kind || kind === 'data' || HERO_ROLE.test(role)) return [];
      const look = kind === 'music' ? 'record' : SPRITE_ROLE.test(role) ? 'sprite' : 'picture';
      return [
        {
          type: 'piece',
          id: filename,
          label: roomPieceLabel(role),
          look,
          filename,
          width: size(payload.width),
          height: size(payload.height),
          ...(look === 'sprite' ? { size: roomSpriteSize(role) } : {}),
        },
      ];
    }
    case 'complete':
      // Made, but maybe not here yet: a cabinet still downloads a cloud game.
      // The door opens when the shell can play it, not on this.
      return [{ type: 'status', text: 'Getting it ready to play' }];
    default:
      return [];
  }
}

const asArray = (value: unknown): readonly unknown[] => (Array.isArray(value) ? value : []);
