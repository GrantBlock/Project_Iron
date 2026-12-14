// A modal confirm (review r1, must-fix 4): focus moves to the safe choice (Cancel) on open, Tab stays inside,
// Escape cancels, and focus goes back to the button that opened it on close.
import { useEffect, useRef, type ReactNode } from "react";

export function ConfirmDialog({
  id,
  title,
  children,
  confirmLabel,
  onCancel,
  onConfirm,
  error,
  busy,
}: {
  id: string;
  title: string;
  children: ReactNode;
  confirmLabel: string;
  onCancel: () => void;
  onConfirm: () => void;
  error?: string | null;
  busy?: boolean;
}) {
  const box = useRef<HTMLDivElement>(null);
  const cancel = useRef<HTMLButtonElement>(null);
  const onCancelRef = useRef(onCancel);
  onCancelRef.current = onCancel;

  useEffect(() => {
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    cancel.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onCancelRef.current();
        return;
      }
      if (e.key !== "Tab" || !box.current) return;
      const items = [...box.current.querySelectorAll<HTMLElement>("button:not([disabled]), [href], input, [tabindex]:not([tabindex='-1'])")];
      if (items.length === 0) return;
      const first = items[0];
      const last = items[items.length - 1];
      const active = document.activeElement;
      if (e.shiftKey && (active === first || !box.current.contains(active))) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && (active === last || !box.current.contains(active))) {
        e.preventDefault();
        first.focus();
      }
    };
    document.addEventListener("keydown", onKey, true);
    return () => {
      document.removeEventListener("keydown", onKey, true);
      if (opener && opener.isConnected) opener.focus();
    };
  }, []);

  return (
    <div className="dialog-backdrop">
      <div
        ref={box}
        className="dialog"
        data-testid={`${id}-dialog`}
        role="alertdialog"
        aria-modal="true"
        aria-labelledby={`${id}-title`}
        aria-describedby={`${id}-body`}
      >
        <h2 id={`${id}-title`} className="dialog__title">
          {title}
        </h2>
        <div id={`${id}-body`} className="dialog__body">
          {children}
        </div>
        {error ? (
          <p className="dialog__error" data-testid={`${id}-error`} role="alert">
            {error}
          </p>
        ) : null}
        <div className="dialog__actions">
          <button ref={cancel} type="button" className="settings__button" data-testid={`${id}-cancel`} onClick={onCancel}>
            Cancel
          </button>
          <button type="button" className="settings__button settings__button--danger" data-testid={`${id}-confirm`} onClick={onConfirm} disabled={busy}>
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
