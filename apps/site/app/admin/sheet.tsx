'use client';

import { useEffect, useRef, useState, type ReactNode } from 'react';

/** A panel from the side of the page, or from the bottom on a phone. */
export function Sheet({
  label,
  onClose,
  children,
}: {
  label: string;
  onClose: () => void;
  children: ReactNode;
}) {
  const dialog = useRef<HTMLDialogElement>(null),
    pressedOutside = useRef(false);
  useEffect(() => {
    const element = dialog.current!;
    element.showModal();
    // Opening puts the cursor on the first button, which is Close. A form wants its first field.
    element.querySelector<HTMLElement>('[data-first-field]')?.focus();
    return () => element.close();
  }, []);
  return (
    <dialog
      ref={dialog}
      className="adm-sheet"
      aria-label={label}
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      onPointerDown={(event) => {
        pressedOutside.current = event.target === event.currentTarget;
      }}
      onClick={(event) => {
        // Selecting text and letting go outside the panel must not close it.
        if (pressedOutside.current && event.target === event.currentTarget) onClose();
      }}
    >
      <div className="adm-sheet-body">
        <button type="button" className="adm-btn adm-sheet-x" aria-label="Close" onClick={onClose}>
          ✕
        </button>
        {children}
      </div>
    </dialog>
  );
}

/** A button that opens a short form in a side panel. */
export function SheetButton({
  label,
  title,
  className = 'adm-btn',
  children,
}: {
  label: string;
  title: string;
  className?: string;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className={className} onClick={() => setOpen(true)}>
        {label}
      </button>
      {open && (
        <Sheet label={title} onClose={() => setOpen(false)}>
          <h2 className="adm-sheet-title">{title}</h2>
          {children}
        </Sheet>
      )}
    </>
  );
}
