// Validation for a generated game's asset manifest, shared by every reader
// (Pi server, cloud bundle installs, the Portal shell). Entries for roles this
// build knows are validated strictly. Well-formed entries for roles a newer
// build added are skipped rather than rejecting the whole game, so adding an
// asset role never breaks games on kiosks that have not updated yet.
import {
  GENERATED_GAME_ASSET_FILES,
  PLATFORMER2_HERO_MANIFEST_ROLE,
  PLATFORMER2_MUSIC_ROLES,
  PLATFORMER2_ONLY_ROLES,
  type GeneratedGameAssetRole,
} from './constants';
import type { GeneratedGameAsset } from './types';

const MUSIC_ROLES: readonly string[] = Object.values(PLATFORMER2_MUSIC_ROLES);

/** The one content type an entry for `role` may have: JSON for the platformer2
 * hero manifest, WAV for a platformer2 music track, PNG for everything else. */
export function generatedGameAssetMimeType(
  role: GeneratedGameAssetRole,
): GeneratedGameAsset['mimeType'] {
  if (role === PLATFORMER2_HERO_MANIFEST_ROLE) return 'application/json';
  return MUSIC_ROLES.includes(role) ? 'audio/wav' : 'image/png';
}

/** Why `roles` may not be stored in a game of `archetype`, or null when they
 * may: the platformer2 roles (hero and recorded music) belong to platformer2
 * games only, because kiosk builds that predate them drop a game's whole art
 * on an unknown role. */
export function platformer2HeroRoleProblem(
  archetype: string,
  roles: Iterable<string>,
): string | null {
  if (archetype === 'platformer2') return null;
  const misplaced = [...roles].filter((role) =>
    (PLATFORMER2_ONLY_ROLES as readonly string[]).includes(role),
  );
  return misplaced.length
    ? `platformer2 assets (${misplaced.join(', ')}) cannot be stored in a ${archetype} game`
    : null;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

const SHA256 = /^[a-f0-9]{64}$/;

/** An entry for a role this build knows, with every field valid. */
export function isGeneratedGameAsset(value: unknown): value is GeneratedGameAsset {
  if (!isRecord(value) || typeof value.role !== 'string') return false;
  if (!Object.prototype.hasOwnProperty.call(GENERATED_GAME_ASSET_FILES, value.role)) return false;
  const role = value.role as GeneratedGameAssetRole;
  return (
    value.filename === GENERATED_GAME_ASSET_FILES[role] &&
    value.mimeType === generatedGameAssetMimeType(role) &&
    Number.isSafeInteger(value.width) &&
    Number(value.width) > 0 &&
    Number.isSafeInteger(value.height) &&
    Number(value.height) > 0 &&
    typeof value.model === 'string' &&
    value.model.length > 0 &&
    typeof value.promptVersion === 'string' &&
    value.promptVersion.length > 0 &&
    typeof value.promptSha256 === 'string' &&
    SHA256.test(value.promptSha256) &&
    typeof value.sha256 === 'string' &&
    SHA256.test(value.sha256)
  );
}

/** The file kinds a game asset may be, with each one's content type: what a
 * kiosk can download, store and serve (the Portal's native `CloudPolicy`
 * allows the same three). */
const ASSET_KINDS: Readonly<Record<string, string>> = {
  png: 'image/png',
  json: 'application/json',
  wav: 'audio/wav',
};

/** The content type a game asset file is served with, from its extension, or
 * null for a file that is none of the three kinds. */
export function gameAssetContentType(filename: string): string | null {
  const kind = /\.([a-z0-9]+)$/.exec(filename)?.[1];
  return (kind !== undefined && ASSET_KINDS[kind]) || null;
}

/** A well-formed entry for a role this build doesn't know (added later): a
 * picture, or a data (JSON) or sound (WAV) file as a later game type may add,
 * the way platformer2 did. Its filename can never collide with a known role's
 * file. */
export function isForeignGameAsset(value: unknown): boolean {
  if (!isRecord(value) || typeof value.role !== 'string' || !/^[A-Za-z0-9]{1,64}$/.test(value.role))
    return false;
  if (Object.prototype.hasOwnProperty.call(GENERATED_GAME_ASSET_FILES, value.role)) return false;
  const kind =
    typeof value.filename === 'string'
      ? /^[a-z0-9][a-z0-9-]{0,95}\.(png|json|wav)$/.exec(value.filename)?.[1]
      : undefined;
  return (
    kind !== undefined &&
    !Object.values(GENERATED_GAME_ASSET_FILES).includes(value.filename as never) &&
    value.mimeType === ASSET_KINDS[kind] &&
    typeof value.sha256 === 'string' &&
    SHA256.test(value.sha256)
  );
}

/** The entries this build knows, skipping newer builds' roles; null when any
 * entry is malformed or a filename repeats. */
export function knownGameAssets(assets: unknown): GeneratedGameAsset[] | null {
  if (!Array.isArray(assets)) return null;
  const known: GeneratedGameAsset[] = [];
  const filenames = new Set<string>();
  for (const asset of assets) {
    if (isGeneratedGameAsset(asset)) known.push(asset);
    else if (!isForeignGameAsset(asset)) return null;
    const filename = (asset as { filename: string }).filename;
    if (filenames.has(filename)) return null;
    filenames.add(filename);
  }
  return known;
}
