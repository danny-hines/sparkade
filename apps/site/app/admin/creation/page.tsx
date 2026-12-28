import { redirect } from 'next/navigation';

/** Creation used to be its own section. Its games and its limits moved to Games and Money. */
export default function CreationPage() {
  redirect('/admin/games');
}
