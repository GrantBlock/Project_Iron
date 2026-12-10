"use client";

/**
 * Save and Download in the top bar (D08), where the P08 prototype's design has "Save to Vault" and
 * "Download": Save stores the current version through the host; Download opens a menu with GLB and
 * STL. The line beside them (a live region) says what is happening: saving, saved, or an error.
 */
import { useEffect, useId, useRef, useState, type KeyboardEvent } from "react";
import type { ExportFormat } from "../versions/export";
import { Icon } from "./Icon";

export interface VersionActionsProps {
  /** Save or a download is in flight: both buttons wait. */
  busy: boolean;
  /** No current version with a model: nothing to save or download. */
  disabled: boolean;
  /** Saved versions are still loading: Save waits (Download does not). */
  saveDisabled?: boolean;
  /** The status line ("Saving…", "Saved", an error); empty for none. */
  status: string;
  /** True when `status` is an error. */
  error: boolean;
  onSave(): void;
  onDownload(format: ExportFormat): void;
}

const FORMATS: ReadonlyArray<{ format: ExportFormat; label: string; hint: string }> = [
  { format: "glb", label: "GLB", hint: "binary glTF" },
  { format: "stl", label: "STL", hint: "binary, mm" },
];

export function VersionActions({ busy, disabled, saveDisabled = false, status, error, onSave, onDownload }: VersionActionsProps) {
  const [open, setOpen] = useState(false);
  const menuId = useId();
  const trigger = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const off = busy || disabled;

  // Open: focus the first item; a press outside the menu closes it.
  useEffect(() => {
    if (!open) return;
    menu.current?.querySelector<HTMLButtonElement>("[role=menuitem]")?.focus();
    const away = (e: PointerEvent) => {
      const t = e.target as Node;
      if (!menu.current?.contains(t) && !trigger.current?.contains(t)) setOpen(false);
    };
    document.addEventListener("pointerdown", away);
    return () => document.removeEventListener("pointerdown", away);
  }, [open]);

  const close = (focusTrigger: boolean) => {
    setOpen(false);
    if (focusTrigger) trigger.current?.focus();
  };

  const onMenuKey = (e: KeyboardEvent<HTMLDivElement>) => {
    const items = [...(menu.current?.querySelectorAll<HTMLButtonElement>("[role=menuitem]") ?? [])];
    const at = items.indexOf(document.activeElement as HTMLButtonElement);
    if (e.key === "Escape") {
      e.preventDefault();
      close(true);
    } else if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      const step = e.key === "ArrowDown" ? 1 : -1;
      items[(at + step + items.length) % items.length]?.focus();
    } else if (e.key === "Home" || e.key === "End") {
      e.preventDefault();
      items[e.key === "Home" ? 0 : items.length - 1]?.focus();
    } else if (e.key === "Tab") {
      close(false);
    }
  };

  return (
    <div className="p8-vact">
      <span className={`p8-vact-status${error ? " is-error" : ""}`} role="status" aria-live="polite" data-designer="save-status">
        {status}
      </span>
      {/* While busy the buttons are aria-disabled (not disabled), so focus stays on them. */}
      <button className="de-btn" type="button" onClick={() => !off && !saveDisabled && onSave()} disabled={disabled || saveDisabled} aria-disabled={busy || undefined}>
        <Icon name="save" />
        Save
      </button>
      <div className="p8-vact-menu">
        <button
          ref={trigger}
          className="de-btn"
          type="button"
          aria-haspopup="menu"
          aria-expanded={open}
          aria-controls={open ? menuId : undefined}
          disabled={disabled}
          aria-disabled={busy || undefined}
          onClick={() => !off && setOpen((o) => !o)}
          onKeyDown={(e) => {
            if (e.key === "ArrowDown" && !open && !off) {
              e.preventDefault();
              setOpen(true);
            }
          }}
        >
          <Icon name="download" />
          Download
        </button>
        {open ? (
          <div ref={menu} id={menuId} className="dx-menu p8-vact-list" role="menu" aria-label="Download format" onKeyDown={onMenuKey}>
            {FORMATS.map((f) => (
              <button
                key={f.format}
                className="dx-item"
                type="button"
                role="menuitem"
                tabIndex={-1}
                onClick={() => {
                  close(true);
                  onDownload(f.format);
                }}
              >
                {f.label}
                <small>{f.hint}</small>
              </button>
            ))}
          </div>
        ) : null}
      </div>
    </div>
  );
}
