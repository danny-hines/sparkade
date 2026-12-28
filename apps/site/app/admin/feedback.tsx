'use client';

import { useRouter } from 'next/navigation';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  useTransition,
  type ReactNode,
} from 'react';
import type { AdminResult } from './result';

type AdminAction = (form: FormData) => Promise<AdminResult>;

const FeedbackContext = createContext<(result: AdminResult) => void>(() => {});

/** Shows what the last action did, wherever on the page it was started. */
export function AdminFeedback({ children }: { children: ReactNode }) {
  const [shown, setShown] = useState<(AdminResult & { at: number }) | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const show = useCallback((result: AdminResult) => setShown({ ...result, at: Date.now() }), []);
  useEffect(() => {
    const element = box.current;
    // Closing and opening again keeps it above a side panel that is already open.
    element?.hidePopover?.();
    if (!shown) return;
    element?.showPopover?.();
    const timer = window.setTimeout(() => setShown(null), shown.ok ? 3500 : 9000);
    return () => window.clearTimeout(timer);
  }, [shown]);
  return (
    <FeedbackContext value={show}>
      {children}
      <div
        ref={box}
        popover="manual"
        className={`adm-toast ${shown?.ok === false ? 'bad' : ''}`}
        role={shown?.ok === false ? 'alert' : 'status'}
      >
        {shown?.message}
      </div>
    </FeedbackContext>
  );
}

export function useAdminAction() {
  const show = useContext(FeedbackContext),
    router = useRouter();
  const [pending, start] = useTransition();
  const run = useCallback(
    (work: () => Promise<AdminResult>, after?: (result: AdminResult) => void) =>
      start(async () => {
        let result: AdminResult;
        try {
          result = await work();
        } catch {
          // Most often the sign-in ran out while the page was open.
          result = { ok: false, message: 'That didn’t go through. Reload the page and try again.' };
        }
        show(result);
        if (!result.ok) return;
        after?.(result);
        if (result.href) router.push(result.href);
      }),
    [router, show],
  );
  return { run, pending, show };
}

export function AdminForm({
  action,
  children,
  className = 'adm-form',
  onDone,
}: {
  action: AdminAction;
  children: ReactNode;
  className?: string;
  onDone?: (result: AdminResult) => void;
}) {
  const { run, pending } = useAdminAction();
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        const { submitter } = event.nativeEvent as SubmitEvent;
        const data = new FormData(event.currentTarget, submitter);
        run(() => action(data), onDone);
      }}
    >
      <fieldset className={className} disabled={pending} aria-busy={pending}>
        {children}
      </fieldset>
    </form>
  );
}

/** One press, for changes that are easy to undo. */
export function ActionButton({
  action,
  fields,
  children,
  className = 'adm-btn',
}: {
  action: AdminAction;
  fields: Record<string, string>;
  children: ReactNode;
  className?: string;
}) {
  const { run, pending } = useAdminAction();
  return (
    <button
      type="button"
      className={className}
      disabled={pending}
      onClick={() => run(() => action(formOf(fields)))}
    >
      {children}
    </button>
  );
}

/** Says what will happen, and needs a second press. */
export function ConfirmButton({
  action,
  fields,
  label,
  explain,
  yes,
  className = 'adm-btn warn',
  children,
  onDone,
}: {
  action: AdminAction;
  fields: Record<string, string>;
  label: string;
  explain: string;
  yes: string;
  className?: string;
  /** Extra inputs to fill in first. */
  children?: ReactNode;
  onDone?: (result: AdminResult) => void;
}) {
  const [open, setOpen] = useState(false);
  if (!open)
    return (
      <button type="button" className={className} onClick={() => setOpen(true)}>
        {label}
      </button>
    );
  return (
    <div className="adm-confirm">
      <p>{explain}</p>
      <AdminForm
        action={action}
        onDone={(result) => {
          setOpen(false);
          onDone?.(result);
        }}
      >
        {Object.entries(fields).map(([name, value]) => (
          <input key={name} type="hidden" name={name} value={value} />
        ))}
        {children}
        <div className="adm-acts">
          <button type="submit" className={className} autoFocus={!children}>
            {yes}
          </button>
          <button type="button" className="adm-btn" onClick={() => setOpen(false)}>
            Cancel
          </button>
        </div>
      </AdminForm>
    </div>
  );
}

function formOf(fields: Record<string, string>) {
  const form = new FormData();
  for (const [name, value] of Object.entries(fields)) form.set(name, value);
  return form;
}
