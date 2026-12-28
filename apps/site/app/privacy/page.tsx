import type { Metadata } from 'next';
import { LegalPage } from '../components/legal-page';

export const metadata: Metadata = {
  title: 'Privacy policy',
  description: 'How Sparkade handles personal links, game ideas, photos, and activity.',
  alternates: { canonical: '/privacy' },
  openGraph: { title: 'Privacy policy · Sparkade', url: '/privacy' },
};

export default function PrivacyPage() {
  return (
    <LegalPage title="Privacy policy">
      <p>
        Sparkade is a service operated by Danny Hines that lets you create, play, and share games.
        This policy covers sparkade.dev and its connected game-generation services. Contact{' '}
        <a href="mailto:dannyhines@gmail.com">dannyhines@gmail.com</a> with privacy questions or
        requests.
      </p>

      <h2>Information we use</h2>
      <ul>
        <li>
          Your personal link: the name the person who made your link gave it, the code in it, how
          much it can be used, and when it was last opened. Sparkade has no sign-up and does not ask
          for your email address or a password.
        </li>
        <li>
          Game information: your ideas, chosen hero names, optional uploaded photos, generated
          games, generation progress, review results, and error information needed to operate the
          service.
        </li>
        <li>
          Activity: your Sparkade handle, published games, favorites, plays, and what your games
          cost to make.
        </li>
        <li>
          Technical information: cookies, browser and network information, request logs, and
          security records processed by Sparkade and its hosting provider.
        </li>
      </ul>
      <p>
        We use this information to recognize you, generate and deliver games, keep to each
        link&apos;s limit, prevent abuse, review content, troubleshoot problems, and respond to
        support requests. Cookies keep you signed in on a device after you open your link there, and
        count plays without identifying visitors who have no link.
      </p>

      <h2>Personal links</h2>
      <p>
        Your link works like a key. Anyone who has it can see your library, including your unlisted
        games and the ideas and photos behind them, and can make games with what is left on it. Keep
        it to yourself. If it gets out, ask the person who sent it for a new one; the old link then
        stops working on every device.
      </p>

      <h2>Game generation and optional photos</h2>
      <p>
        Game creation sends the ideas and optional photos you submit to configured AI providers,
        including Meta and Google, to generate and review game content. A description of the
        game&apos;s music, without your photo or your words, may be sent to a music provider (fal).
        Connected arcade cabinets may also send recorded ideas to a transcription provider.
      </p>
      <p>
        Some configured Meta model tiers may use submitted inputs and generated responses for model
        training. Do not include sensitive information in game ideas or upload a photo unless you
        have permission to use it. AI-generated characters and artwork may reflect your photo and
        become visible when you share the game.
      </p>
      <p>
        Original website photos are held in private generation storage and are not served as public
        game assets. The game owner and authorized administrators may access them while a generation
        is in progress or eligible for recovery. Private generation files may be retained for
        retries and troubleshooting until cleanup runs.
      </p>

      <h2>Sharing and public content</h2>
      <p>
        We use Vercel for hosting and file storage, Neon for application records, and configured AI
        providers for generation and review. These providers process the information needed to
        provide their services. Authorized administrators can access records needed for support,
        moderation, and security. We may also disclose information when required by law or needed to
        investigate misuse and protect users.
      </p>
      <p>
        Published games and creator handles are public. Unlisted games can be played by anyone who
        has their link. Favorites are private, while aggregate play and like counts may be public.
        Unpublishing or deleting a game cannot remove copies other people have already saved. We do
        not sell your personal information.
      </p>

      <h2>Retention and your choices</h2>
      <p>
        We retain link and game records as needed to provide the service, recover from failures,
        keep to spending limits, and investigate abuse. Deleting a game first removes access through
        Sparkade and allows restoration for seven days; it does not immediately erase every stored
        copy, generation record, or log. Backups and records needed for security or legal
        obligations may remain after a deletion request.
      </p>
      <p>
        You can change your handle and manage your games from Your arcade. To request access,
        correction, or deletion of your data, email{' '}
        <a href="mailto:dannyhines@gmail.com">dannyhines@gmail.com</a>. We may ask you to show that
        the link is yours before acting on a request.
      </p>

      <h2>Updates</h2>
      <p>We will update this page when our practices change.</p>
    </LegalPage>
  );
}
