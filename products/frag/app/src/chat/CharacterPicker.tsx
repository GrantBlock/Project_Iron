// T10: the character picker in the chat header (D10, D24, D25). A button "Character: <name>" with the active pack's icon opens a
// listbox "Character": the bundled packs in PACK_ORDER (Frag first, then Thud); disabled packs (Batter, Quiver) are shown "off"
// and cannot be chosen. Keyboard: the list opens on the active option; ArrowUp / ArrowDown (stop at the ends), Home / End;
// Enter or Space chooses; Escape or Tab closes; focus goes back to the button. A click outside closes it.
import { useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent } from "react";
import { Icon } from "../ds";
import { characterChoices, packById } from "../frag/character";
import { PackIcon } from "./PackIcon";

export interface CharacterPickerProps {
  /** The active pack's id. */
  value: string;
  onChange: (id: string) => void;
}

export function CharacterPicker({ value, onChange }: CharacterPickerProps) {
  const [open, setOpen] = useState(false);
  const [at, setAt] = useState(0);
  const button = useRef<HTMLButtonElement>(null);
  const wrap = useRef<HTMLDivElement>(null);
  const items = useRef<(HTMLDivElement | null)[]>([]);
  const listId = useId();
  const active = packById(value) ?? characterChoices[0];
  const name = active?.name ?? "Frag";

  const close = (focusButton: boolean) => {
    setOpen(false);
    if (focusButton) button.current?.focus();
  };

  const choose = (i: number) => {
    const p = characterChoices[i];
    if (!p || !p.enabled) return; // a disabled entry: nothing happens, the list stays open
    onChange(p.id);
    close(true);
  };

  useLayoutEffect(() => {
    if (open) items.current[at]?.focus();
  }, [open, at]);

  useEffect(() => {
    if (!open) return;
    // pointerdown covers mouse, pen and touch.
    const onDown = (e: PointerEvent) => {
      if (wrap.current && !wrap.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", onDown);
    return () => document.removeEventListener("pointerdown", onDown);
  }, [open]);

  const onKey = (e: KeyboardEvent) => {
    const last = characterChoices.length - 1;
    if (e.key === "ArrowDown") setAt((i) => Math.min(last, i + 1));
    else if (e.key === "ArrowUp") setAt((i) => Math.max(0, i - 1));
    else if (e.key === "Home") setAt(0);
    else if (e.key === "End") setAt(last);
    else if (e.key === "Enter" || e.key === " ") choose(at);
    else if (e.key === "Escape") close(true);
    else if (e.key === "Tab") {
      setOpen(false);
      return;
    } else return;
    e.preventDefault();
    e.stopPropagation();
  };

  return (
    <div className="charpick" ref={wrap}>
      <button
        ref={button}
        type="button"
        className="charbtn"
        data-testid="character-picker"
        aria-label={`Character: ${name}`}
        title="Who answers in this chat"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        onClick={() => {
          if (open) return close(false);
          setAt(Math.max(0, characterChoices.findIndex((p) => p.id === active?.id)));
          setOpen(true);
        }}
      >
        <PackIcon id={active?.id ?? "frag"} size={16} />
        <span className="charname">{name}</span>
        <Icon name="chevron-down" />
      </button>
      {open && (
        <div className="charlist" role="listbox" id={listId} aria-label="Character" onKeyDown={onKey}>
          {characterChoices.map((p, i) => (
            <div
              key={p.id}
              ref={(el) => {
                items.current[i] = el;
              }}
              role="option"
              tabIndex={-1}
              className={`charopt${p.enabled ? "" : " off"}`}
              aria-selected={p.id === active?.id}
              aria-disabled={p.enabled ? undefined : true}
              onClick={() => choose(i)}
              onMouseMove={() => i !== at && setAt(i)}
            >
              <PackIcon id={p.id} size={18} />
              <span className="charname">{p.name}</span>
              {!p.enabled && (
                <>
                  {" "}
                  <span className="charoff">off</span>
                </>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
