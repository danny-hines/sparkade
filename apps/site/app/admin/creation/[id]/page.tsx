import { redirect } from 'next/navigation';

export default async function OldReviewPage({ params }: { params: Promise<{ id: string }> }) {
  redirect(`/admin/games/${encodeURIComponent((await params).id)}`);
}
