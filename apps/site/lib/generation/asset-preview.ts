import { GENERATED_GAME_ASSET_FILES, type CloudGameBundle } from '@sparkade/shared';
import { isGeneratedGameAsset, sha256 } from '@sparkade/server/assets/manifest';
import { readCheckpointFile, type StoredCheckpoint } from './checkpoints';
import { readPrivate } from './storage';
import type { GenerationRow } from './store';

const publicFilenames = new Set<string>(Object.values(GENERATED_GAME_ASSET_FILES));

/** Match the kiosk server's manifest and checksum rules without restoring the whole job. */
export async function readGenerationAssetPreview(
  row: Pick<GenerationRow, 'id' | 'state' | 'checkpoint'>,
  filename: string,
): Promise<Buffer | null> {
  if (!publicFilenames.has(filename) || !row.checkpoint) return null;
  const checkpoint = await readPrivate<StoredCheckpoint>(row.checkpoint);
  const directories = [`staging/${row.id}/assets`];
  // The last pipeline pass moves files before the final bundle is published.
  // A game that is offered early is fetched file by file from its own folder,
  // which its bundle lists; staging has only what is newer.
  if (row.state.job?.gameId)
    directories[row.state.early ? 'unshift' : 'push'](`games/${row.state.job.gameId}/assets`);
  for (const directory of directories) {
    const raw = await readCheckpointFile(checkpoint, `${directory}/manifest.json`);
    if (!raw) continue;
    const manifest = JSON.parse(Buffer.from(raw, 'base64').toString('utf8')) as {
      version?: unknown;
      assets?: unknown;
    } | null;
    if (
      manifest?.version !== 1 ||
      !Array.isArray(manifest.assets) ||
      !manifest.assets.every(isGeneratedGameAsset)
    )
      return null;
    const asset = manifest.assets.find((entry) => entry.filename === filename);
    if (!asset) continue;
    const data = await readCheckpointFile(checkpoint, `${directory}/${filename}`);
    if (!data) return null;
    const bytes = Buffer.from(data, 'base64');
    return sha256(bytes) === asset.sha256 ? bytes : null;
  }
  return null;
}

/** The unfinished game a kiosk may already play (snapshot `early`), as the
 * latest checkpoint has it. Null when the job offers none. */
export async function readEarlyBundle(
  row: Pick<GenerationRow, 'state' | 'checkpoint' | 'status'>,
): Promise<CloudGameBundle | null> {
  const gameId = row.state.job?.gameId;
  if (!row.state.early || !gameId || !row.checkpoint || row.status === 'canceled') return null;
  const checkpoint = await readPrivate<StoredCheckpoint>(row.checkpoint);
  const read = async <T>(name: string): Promise<T | null> => {
    const raw = await readCheckpointFile(checkpoint, `games/${gameId}/${name}`);
    return raw ? (JSON.parse(Buffer.from(raw, 'base64').toString('utf8')) as T) : null;
  };
  const [spec, meta, manifest] = await Promise.all([
    read<CloudGameBundle['spec']>('game.json'),
    read<CloudGameBundle['meta']>('meta.json'),
    read<CloudGameBundle['manifest']>('assets/manifest.json'),
  ]);
  return spec && meta && manifest ? { spec, meta, manifest } : null;
}
