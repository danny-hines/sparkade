import { getSql } from '@/lib/db';
import { ensureArcadeSchema, env } from '@/lib/arcade';
import { getAdminIdentity } from '@/lib/admin-auth';
import { readWebsiteFile } from '@/lib/website-generation';
export const runtime = 'nodejs';
export async function GET(
  _request: Request,
  { params }: { params: Promise<{ id: string; filename: string }> },
) {
  const { id, filename } = await params;
  if (!/^[a-zA-Z0-9_.-]+$/.test(filename)) return new Response(null, { status: 404 });
  await ensureArcadeSchema();
  const [game] =
    await getSql()`SELECT owner_id,moderation,deleted_at FROM public_games WHERE id=${id} AND environment=${env()}`;
  if (!game || game.deleted_at) return new Response(null, { status: 404 });
  if (game.moderation !== 'approved') {
    if (!(await getAdminIdentity())) return new Response(null, { status: 404 });
  }
  const file = await readWebsiteFile(id, filename);
  if (!file) return new Response(null, { status: 404 });
  // As a stream: Vercel refuses a whole answer over 4.5 MB, and a painted level
  // or a recorded song can come near that.
  return new Response(new Blob([new Uint8Array(file.bytes)]).stream(), {
    headers: {
      'content-type': file.mimeType,
      'content-length': String(file.bytes.length),
      'cache-control': 'private, no-store',
      'x-content-type-options': 'nosniff',
    },
  });
}
