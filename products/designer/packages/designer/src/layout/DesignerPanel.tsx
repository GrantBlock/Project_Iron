/**
 * The designer panel beside the 3D view: the header card, the Chat / Parts / Details tabs and,
 * on the Chat tab, the desktop composer.
 */
import { useLayoutEffect, useRef, type KeyboardEvent } from "react";
import { detailsFor, formatBodies, type Design, type DesignMessage, type DesignVersion } from "../design";
import type { DesignerTab } from "../test-hook";
import { Composer } from "./Composer";
import { Icon } from "./Icon";

const TABS: ReadonlyArray<{ id: DesignerTab; label: string }> = [
  { id: "chat", label: "Chat" },
  { id: "parts", label: "Parts" },
  { id: "details", label: "Details" },
];

export interface DesignerPanelProps {
  design: Design;
  version: DesignVersion;
  tab: DesignerTab;
  selected: string | null;
  hidden: readonly string[];
  onTab(tab: DesignerTab): void;
  onSelect(part: string): void;
  onToggleHidden(part: string): void;
  onSend(text: string): boolean;
}

export function DesignerPanel(props: DesignerPanelProps) {
  const { design, version, tab, selected, onTab, onSend } = props;
  return (
    <aside className="p8-side" aria-label="Designer">
      <div className="p8-panel">
        <div className="p8-panel-head">
          <div className="p8-file">
            <div className="de-eyebrow">
              3D design <span className="de-tag">Extension</span>
            </div>
            <h1>{design.name}</h1>
            <div className="row">
              <span className="de-tag">In Vault</span>
              <span>{version.name}</span>
            </div>
          </div>
          <div className="p8-tabs">
            <div className="p8-seg" role="group" aria-label="Panel">
              {TABS.map((t) => (
                <button key={t.id} type="button" aria-pressed={tab === t.id} onClick={() => onTab(t.id)}>
                  {t.label}
                </button>
              ))}
            </div>
          </div>
        </div>
        <ChatPane messages={design.messages} open={tab === "chat"} />
        <PartsPane {...props} open={tab === "parts"} />
        <DetailsPane version={version} selected={selected} open={tab === "details"} />
        <Composer hidden={tab !== "chat"} partName={selected ? selected.toLowerCase() : null} context={selected ?? ""} onSend={onSend} />
      </div>
    </aside>
  );
}

function ChatPane({ messages, open }: { messages: readonly DesignMessage[]; open: boolean }) {
  const pane = useRef<HTMLDivElement>(null);
  // Keep the newest message in sight, as the prototype does.
  useLayoutEffect(() => {
    const el = pane.current;
    if (el && open) el.scrollTop = el.scrollHeight;
  }, [messages, open]);
  return (
    <div ref={pane} className="p8-pane de-scroll" tabIndex={0} role="log" aria-label="Design chat" hidden={!open}>
      <div className="p8-chat" aria-live="polite">
        {messages.map((m, i) => (
          <div key={i} className={`de-msg${m.role === "user" ? " is-user" : ""}`}>
            <span className="de-label">{m.role === "user" ? "You" : "[Assistant name]"}</span>
            <div className="de-msg-body">{m.text}</div>
            {m.reference ? (
              <span className="p8-chip-ref">
                <Icon name="cube" />
                <span>{m.reference}</span>
              </span>
            ) : null}
          </div>
        ))}
      </div>
    </div>
  );
}

function PartsPane({ version, selected, hidden, onSelect, onToggleHidden, open }: DesignerPanelProps & { open: boolean }) {
  const onKeyDown = (e: KeyboardEvent<HTMLLIElement>, name: string) => {
    if (e.target !== e.currentTarget) return;
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      onSelect(name);
    }
  };
  return (
    <div className="p8-pane de-scroll" hidden={!open}>
      <div className="de-section-head">
        <span className="de-label">Parts</span>
        <span className="de-tag de-tag-plain">{`${version.parts.length} parts`}</span>
      </div>
      <ul className="p8-parts">
        {version.parts.map((p) => {
          const on = p.name === selected;
          const shown = !hidden.includes(p.name);
          return (
            <li
              key={p.name}
              className={`p8-part${on ? " is-on" : ""}${shown ? "" : " is-off"}`}
              tabIndex={0}
              role="button"
              aria-pressed={on}
              onClick={() => onSelect(p.name)}
              onKeyDown={(e) => onKeyDown(e, p.name)}
            >
              <span className="p8-pn">{p.name}</span> <span className="p8-pc">{formatBodies(p.bodies)}</span>{" "}
              <button
                className="de-iconbtn de-iconbtn-sm"
                type="button"
                aria-label={`${shown ? "Hide" : "Show"} ${p.name}`}
                onClick={(e) => {
                  e.stopPropagation();
                  onToggleHidden(p.name);
                }}
              >
                <Icon name={shown ? "eye" : "eyeOff"} />
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

function DetailsPane({ version, selected, open }: { version: DesignVersion; selected: string | null; open: boolean }) {
  const { title, rows } = detailsFor(version, selected);
  return (
    <div className="p8-pane de-scroll" hidden={!open}>
      <div className="de-section-head">
        <span className="de-label">Details</span>
        <span className="de-tag de-tag-plain">{title}</span>
      </div>
      <dl className="p8-props">
        {Object.entries(rows).map(([label, value]) => (
          <div key={label} className="p8-prop">
            <dt>{label}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}
