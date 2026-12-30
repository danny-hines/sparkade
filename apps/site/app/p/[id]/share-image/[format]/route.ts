import { GENERATED_GAME_ASSET_FILES } from '@sparkade/shared';
import { readWebsiteFile } from '@/lib/website-generation';
import { NextResponse } from 'next/server';
import { getPublicGame } from '@/lib/public-games';
import { renderPublicGameShareImage } from '@/lib/public-game-share-image';
import {
  getPublicGameDisplayTitle,
  getPublicGameKeyArtUrl,
  isPublicGameShareImageFormat,
} from '@/lib/public-game-sharing';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type RouteContext = { params: Promise<{ id: string; format: string }> };

export async function GET(_request: Request, context: RouteContext) {
  const { id, format } = await context.params;
  if (!isPublicGameShareImageFormat(format)) {
    return NextResponse.json({ error: 'share image not found' }, { status: 404 });
  }

  const game = await getPublicGame(id);
  if (!game || game.status !== 'ready') {
    return NextResponse.json({ error: 'game not ready' }, { status: 404 });
  }

  const art = game.ownerId
    ? await readWebsiteFile(game.id, GENERATED_GAME_ASSET_FILES.keyArt)
    : null;
  const response = renderPublicGameShareImage({
    format,
    gameId: game.id,
    keyArtUrl: art
      ? `data:${art.mimeType};base64,${art.bytes.toString('base64')}`
      : getPublicGameKeyArtUrl(game),
    title: getPublicGameDisplayTitle(game),
  });
  response.headers.set('Cache-Control', 'private, no-store');
  return response;
}
