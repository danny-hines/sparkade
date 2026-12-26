// Validation for a generated game's asset manifest, shared by every reader
// (Pi server, cloud bundle installs, the Portal shell). Entries for roles this
// build knows are validated strictly. Well-formed entries for roles a newer
// build added are skipped rather than rejecting the whole game, so adding an
// asset role never breaks games on kiosks that have not updated yet.
import {
  ARCHETYPE_ONLY_ROLES,
  GENERATED_GAME_ASSET_FILES,
  type GeneratedGameAssetRole,
} from './constants';
import type { GeneratedGameAsset } from './types';

/** The file kinds a game asset may be, with each one's content type: what a
 * kiosk can download, store and serve (the Portal's native `CloudPolicy`
 * allows the same four; builds before shooter2 allowed no WebP, which only a
 * game type those builds cannot play may hold). */
const ASSET_KINDS = {
  png: 'image/png',
  json: 'application/json',
  wav: 'audio/wav',
  webp: 'image/webp',
} as const satisfies Record<string, GeneratedGameAsset['mimeType']>;
const kindOf = (filename: string) =>
  /\.([a-z0-9]+)$/.exec(filename)?.[1] as keyof typeof ASSET_KINDS | undefined;

/** The one content type an entry for `role` may have: that of its file's kind
 * (PNG, but for the V2 games' own JSON, WAV and WebP roles). */
export function generatedGameAssetMimeType(
  role: GeneratedGameAssetRole,
): GeneratedGameAsset['mimeType'] {
  return ASSET_KINDS[kindOf(GENERATED_GAME_ASSET_FILES[role])!];
}

/** Why `roles` may not be stored in a game of `archetype`, or null when they
 * may: the roles of one V2 game type (platformer2's hero and recorded music,
 * shooter2's art) belong to games of that type only, because kiosk builds that
 * predate them drop a game's whole art on an unknown role. */
export function archetypeRoleProblem(archetype: string, roles: Iterable<string>): string | null {
  const held = [...roles];
  for (const [owner, only] of Object.entries(ARCHETYPE_ONLY_ROLES)) {
    if (owner === archetype) continue;
    const misplaced = held.filter((role) => (only as readonly string[]).includes(role));
    if (misplaced.length)
      return `${owner} assets (${misplaced.join(', ')}) cannot be stored in a ${archetype} game`;
  }
  return null;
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

/** The content type a game asset file is served with, from its extension, or
 * null for a file that is none of the four kinds. */
export function gameAssetContentType(filename: string): string | null {
  const kind = kindOf(filename);
  return kind && Object.hasOwn(ASSET_KINDS, kind) ? ASSET_KINDS[kind] : null;
}

/** A well-formed entry for a role this build doesn't know (added later): a
 * picture (PNG or WebP), or a data (JSON) or sound (WAV) file as a later game type may add,
 * the way platformer2 did. Its filename can never collide with a known role's
 * file. */
export function isForeignGameAsset(value: unknown): boolean {
  if (!isRecord(value) || typeof value.role !== 'string' || !/^[A-Za-z0-9]{1,64}$/.test(value.role))
    return false;
  if (Object.prototype.hasOwnProperty.call(GENERATED_GAME_ASSET_FILES, value.role)) return false;
  const kind =
    typeof value.filename === 'string'
      ? (/^[a-z0-9][a-z0-9-]{0,95}\.(png|json|wav|webp)$/.exec(value.filename)?.[1] as
          keyof typeof ASSET_KINDS | undefined)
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
