'use client';
import { useActionState } from 'react';
import { useFormStatus } from 'react-dom';
import { favoriteAction, manageGameAction, retryGameAction } from './arcade-actions';
import type { WebsiteRetry } from '@/lib/website-retry';

export function SubmitButton({
  children,
  className = 'arc-button',
  disabled = false,
  pressed,
}: {
  children: React.ReactNode;
  className?: string;
  disabled?: boolean;
  pressed?: boolean;
}) {
  const { pending } = useFormStatus();
  return (
    <button
      className={className}
      disabled={disabled || pending}
      type="submit"
      aria-pressed={pressed}
    >
      {pending ? 'Working…' : children}
    </button>
  );
}
/** Only for people with an account: anyone else has nowhere to keep it. */
export function FavoriteButton({
  id,
  saved,
  className = 'arc-heart',
}: {
  id: string;
  saved: boolean;
  className?: string;
}) {
  const [result, action] = useActionState(favoriteAction, { error: '' });
  return (
    <form action={action}>
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="wanted" value={String(!saved)} />
      <SubmitButton className={className} pressed={saved}>
        {saved ? '♥ Saved' : '♡ Save'}
      </SubmitButton>
      {result.error && (
        <p role="alert" className="arc-fine-print">
          {result.error}
        </p>
      )}
    </form>
  );
}
export function OwnerControls({
  id,
  published,
  deleted,
  ready,
  canDelete,
  retry = null,
}: {
  id: string;
  published: boolean;
  deleted: boolean;
  ready: boolean;
  canDelete: boolean;
  retry?: WebsiteRetry;
}) {
  return (
    <div className="arc-owner-controls">
      {deleted ? (
        <form action={manageGameAction}>
          <input name="id" value={id} type="hidden" />
          <input name="action" value="restore" type="hidden" />
          <SubmitButton className="arc-button-secondary">Restore (within 7 days)</SubmitButton>
        </form>
      ) : (
        <>
          {retry?.available && <RetryGameControl retry={retry} />}
          {ready && (
            <form action={manageGameAction}>
              <input name="id" value={id} type="hidden" />
              <input name="action" value={published ? 'unpublish' : 'publish'} type="hidden" />
              <SubmitButton className="arc-button-secondary">
                {published ? 'Unpublish' : 'Publish'}
              </SubmitButton>
            </form>
          )}
          {canDelete && (
            <form
              action={manageGameAction}
              onSubmit={(e) => {
                if (
                  !window.confirm(
                    'Delete this game? It will disappear from all links. You can restore it from your library within 7 days.',
                  )
                )
                  e.preventDefault();
              }}
            >
              <input name="id" value={id} type="hidden" />
              <input name="action" value="delete" type="hidden" />
              <SubmitButton className="arc-text-button">Delete</SubmitButton>
            </form>
          )}
        </>
      )}
    </div>
  );
}

export function RetryGameControl({
  retry,
  className = 'arc-button-secondary',
}: {
  retry: WebsiteRetry;
  className?: string;
}) {
  if (!retry) return null;
  if (!retry.available) return <p className="arc-fine-print">{retry.message}</p>;
  return (
    <form action={retryGameAction}>
      <input type="hidden" name="jobId" value={retry.jobId} />
      <SubmitButton className={className}>Try again</SubmitButton>
    </form>
  );
}
