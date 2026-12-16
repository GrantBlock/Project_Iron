// SPDX-License-Identifier: AGPL-3.0-only
// T3: the Shared explorer's parts, as in design/prototype/index.html (README "Prototype layout"): the folder tabs, the
// address bar, the folder sidebar (Frequent, History, Shared · Netting, This PC, Other devices), the files toolbar and
// list/grid, the Open column, the dialogs (name box, Move to…, Trash, Conflict) and the toasts. Roles, names and test
// ids: test/T3-CONTRACT.md section 1. State and actions: useExplorer.ts.
import { useEffect, useLayoutEffect, useRef, useState, type DragEvent as ReactDragEvent, type KeyboardEvent as ReactKeyboardEvent, type MouseEvent as ReactMouseEvent, type ReactNode } from "react";
import { EDITOR_APP, type Item } from "../contract";
import { APP_LABELS } from "./appLabels";
import { Icon } from "../ds";
import { batchProblem } from "./images";
import { dateText, itemFrom, sizeText, typeLabel, type SortKey } from "./format";
import { ROOT, SCHEME, ancestors, fromActive, isRoot, nameOf, pcOf, toActive } from "./paths";
import type { ConflictChoice, ConflictSide } from "./resolve";
import type { Explorer, SectionKey } from "./useExplorer";
import type { RequestView } from "../picker/useRequests";

/** R2-2: `data-accepted` of a file in a request tab (folders and ordinary tabs: none). */
const acceptedAttr = (r: RequestView | null | undefined, it: Item): { "data-accepted"?: "true" | "false" } => {
  const ok = r?.accepted(it);
  return ok === undefined ? {} : { "data-accepted": ok ? "true" : "false" };
};

// ---------------------------------------------------------------------------------------------------------------- tabs

export function FolderTabs({ x }: { x: Explorer }) {
  return (
    <div className="ftabs" role="tablist" aria-label="Open folders">
      {x.tabs.map((t, i) => (
        <div
          key={t.id}
          className="ftab"
          role="tab"
          data-testid="folder-tab"
          {...(t.request ? { "data-request-id": t.request } : {})}
          aria-selected={i === x.activeTab}
          title={t.path}
          tabIndex={i === x.activeTab ? 0 : -1}
          onClick={() => x.pickTab(i)}
          onKeyDown={(e) => {
            if (e.key === "Enter" || e.key === " ") x.pickTab(i);
          }}
        >
          <Icon name="folder" size={15} className="ftabicon" />
          <span className="ftabname">{t.title}</span>
          <button
            type="button"
            className="ftabx"
            aria-label="Close tab"
            title="Close tab"
            onClick={(e) => {
              e.stopPropagation();
              x.closeTab(i);
            }}
          >
            <Icon name="x" size={13} />
          </button>
        </div>
      ))}
      <button type="button" className="newtab" data-testid="new-tab" aria-label="New tab" title="New tab" onClick={x.newTab}>
        <Icon name="plus" size={16} />
      </button>
    </div>
  );
}

// --------------------------------------------------------------------------------------------------------- address bar

/** The address bar's title of a location (R2-3: also the save bar's `Saving into <title>`). */
export const addressTitle = (path: string): string => (path === ROOT ? "Shared · Netting" : nameOf(path));

export function AddressBar({ x }: { x: Explorer }) {
  const path = x.shownPath;
  const parts = ancestors(path);
  const title = addressTitle(path);
  const shared = x.shownSide === "shared";
  const rootText = shared ? SCHEME : x.rootPath;
  return (
    <div className="addr">
      <button type="button" className="round" aria-label="Back" title="Back" disabled={!x.can.back} onClick={x.back}>
        <Icon name="arrow-left" size={17} />
      </button>
      <button type="button" className="round" aria-label="Forward" title="Forward" disabled={!x.can.forward} onClick={x.forward}>
        <Icon name="arrow-right" size={17} />
      </button>
      <button type="button" className="round" aria-label="Up one level" title="Up one level" disabled={!x.can.up} onClick={x.up}>
        <Icon name="arrow-up" size={17} />
      </button>
      <button type="button" className="round" aria-label="Refresh" title="Refresh" onClick={x.refresh}>
        <Icon name="refresh-cw" size={16} />
      </button>
      <span className="atile" aria-hidden="true">
        <Icon name="folder" size={16} />
      </span>
      <div className="astack">
        <b className="aname" data-testid="address-title">
          {title}
        </b>
        <span className="apath" data-testid="address-path">
          <button type="button" disabled={isRoot(path)} onClick={() => x.go(x.rootPath)}>
            {rootText}
          </button>
          {parts.map((p, i) => (
            <span key={p} className="aseg">
              {i > 0 && <i>/</i>}
              <button type="button" disabled={i === parts.length - 1} onClick={() => x.go(p)}>
                {nameOf(p)}
              </button>
            </span>
          ))}
          <i className="aloc">
            {" · "}
            <span data-testid="location-suffix" data-offline={x.suffix === "offline"}>
              {x.suffix}
            </span>
          </i>
        </span>
      </div>
      <span className="grow" />
      <label className="srch">
        <input aria-label="Search" placeholder={`Search ${path === ROOT ? "Shared" : nameOf(path)}`} value={x.query} onChange={(e) => x.setQuery(e.target.value)} />
        <Icon name="search" size={14} />
      </label>
    </div>
  );
}

// ------------------------------------------------------------------------------------------------------------- sidebar

const SECTION_LABELS: Record<SectionKey, string> = { frequent: "Frequent", history: "History", shared: "Shared · Netting", pc: "This PC", devices: "Other devices" };

function SectionHead({ x, k, label, onOpen }: { x: Explorer; k: SectionKey; label?: string; onOpen?: () => void }) {
  const open = x.sections[k];
  const name = label ?? SECTION_LABELS[k];
  return (
    <div className="shd" data-testid="side-section" data-section={k}>
      <button type="button" className="shc" aria-label={`${open ? "Collapse" : "Expand"} ${name}`} aria-expanded={open} onClick={() => x.toggleSection(k)}>
        <Icon name="chevron-right" size={12} className={open ? "chev open" : "chev"} />
      </button>
      {onOpen ? (
        <button type="button" className="shl shb" onClick={onOpen}>
          {name}
        </button>
      ) : (
        <span className="shl">{name}</span>
      )}
    </div>
  );
}

/** T4: a drop target (a sidebar row, a folder row or tile): accepts a drag from the file area, Shift = move. */
export function dropProps(x: Explorer, loc: string) {
  return {
    onDragOver: (e: ReactDragEvent) => {
      if (!x.dragging()) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = e.shiftKey ? "move" : "copy";
    },
    onDrop: (e: ReactDragEvent) => {
      if (!x.dragging()) return;
      e.preventDefault();
      e.stopPropagation();
      x.dropOn(loc, e.shiftKey);
    },
  };
}

/** T4: a row or tile of the file area starts a drag (an unselected one drags only itself). */
function dragProps(x: Explorer, it: Item) {
  return {
    draggable: true,
    onDragStart: (e: ReactDragEvent) => {
      x.startDrag(it);
      e.dataTransfer.effectAllowed = "copyMove";
      e.dataTransfer.setData("text/plain", it.name);
    },
    onDragEnd: () => x.endDrag(),
  };
}

interface RowProps {
  x: Explorer;
  section: SectionKey;
  path: string;
  name: string;
  depth?: number;
  tree?: { open: boolean; hasKids: boolean; onToggle: () => void };
  note?: string;
  /** T4: a device's row: whether that device is reachable now. */
  online?: boolean;
}

function SideRow({ x, section, path, name, depth = 0, tree, note, online }: RowProps) {
  const key = toActive(path);
  const pinned = x.isPinned(key);
  const current = x.shownPath === path;
  const openIt = () => x.go(path);
  return (
    <div
      className={`srow${pinned && section === "frequent" ? " pinned" : ""}${online === false ? " off" : ""}`}
      {...(online === undefined ? {} : { "data-online": online, "data-offline": !online })}
      {...dropProps(x, path)}
      role="button"
      tabIndex={0}
      data-testid="side-row"
      data-section={section}
      data-name={name}
      data-path={key}
      aria-current={current || undefined}
      style={{ ["--d" as string]: depth }}
      title={key}
      onClick={openIt}
      onKeyDown={(e: ReactKeyboardEvent) => {
        if (e.target === e.currentTarget && (e.key === "Enter" || e.key === " ")) {
          e.preventDefault();
          openIt();
        }
      }}
    >
      {tree && tree.hasKids ? (
        <span
          className="tchev"
          data-testid="side-toggle"
          aria-expanded={tree.open}
          onClick={(e) => {
            e.stopPropagation();
            tree.onToggle();
          }}
        >
          <Icon name="chevron-right" size={12} className={tree.open ? "chev open" : "chev"} />
        </span>
      ) : (
        <span className="tchev" aria-hidden="true" />
      )}
      <Icon name="folder" size={15} className="sfi" />
      <span className="sname">{name}</span>
      {note && <small className="snote">{note}</small>}
      <button
        type="button"
        className={`pinb${pinned && section === "frequent" ? " on" : ""}`}
        aria-label={pinned ? "Unpin" : "Pin to Frequent"}
        title={pinned ? "Unpin" : "Pin to Frequent"}
        onClick={(e) => {
          e.stopPropagation();
          x.togglePin(key);
        }}
      >
        <Icon name="pin" size={13} />
      </button>
    </div>
  );
}

/** A row "has or may have" children (contract section 1): its list was never read, or it holds a folder. */
const mayHaveKids = (x: Explorer, path: string) => !x.treeKnown(path) || x.treeChildren(path).length > 0;

function Tree({ x, path, depth, section = "shared", online }: { x: Explorer; path: string; depth: number; section?: SectionKey; online?: boolean }) {
  const kids = x.treeChildren(path);
  return (
    <>
      {kids.map((f) => {
        const open = x.expanded.has(f.path);
        return (
          <div key={f.path} className="tnode">
            <SideRow x={x} section={section} path={f.path} name={f.name} depth={depth} online={online} tree={{ open, hasKids: mayHaveKids(x, f.path), onToggle: () => x.toggleTree(f.path) }} />
            {open && <Tree x={x} path={f.path} depth={depth + 1} section={section} online={online} />}
          </div>
        );
      })}
    </>
  );
}

const noteOf = (key: string): string => pcOf(fromActive(key)) ?? "Netting";

export function Sidebar({ x }: { x: Explorer }) {
  const offlineNote = x.offline ? <p className="hint placeholder soff">offline · the last known folders</p> : null;
  return (
    <aside className="side" data-col="sidebar" data-testid="col-sidebar" aria-label="Folders">
      <section className="ssec" aria-label="Frequent">
        <SectionHead x={x} k="frequent" />
        {x.sections.frequent && (x.frequent.length ? x.frequent.map((f) => <SideRow key={f.key} x={x} section="frequent" path={fromActive(f.key)} name={f.name} note={noteOf(f.key)} />) : <p className="hint placeholder">Pin a folder, or open one, to see it here.</p>)}
      </section>
      <section className="ssec" aria-label="History">
        <SectionHead x={x} k="history" />
        {x.sections.history && (x.history.length ? x.history.map((h) => <SideRow key={h.key} x={x} section="history" path={fromActive(h.key)} name={h.name} note={noteOf(h.key)} />) : <p className="hint placeholder">No folders opened yet.</p>)}
      </section>
      <section className="ssec" data-testid="sidebar-shared" data-offline={x.offline} aria-label={x.offline ? "Shared · Netting (offline)" : "Shared · Netting"}>
        <SectionHead x={x} k="shared" />
        {x.sections.shared && (
          <>
            {offlineNote}
            {x.treeChildren(ROOT).length ? <Tree x={x} path={ROOT} depth={0} /> : <p className="hint placeholder">No folders yet.</p>}
          </>
        )}
      </section>
      <section className="ssec" data-testid="sidebar-pc" data-offline={false} aria-label="This PC">
        <SectionHead x={x} k="pc" label={`This PC · ${x.thisPc}`} onOpen={x.pcReady ? () => x.go(`${x.thisPc}:/`) : undefined} />
        {x.sections.pc &&
          (!x.pcReady ? (
            <p className="hint placeholder">Waiting for the Netting Agent on this PC…</p>
          ) : x.treeChildren(`${x.thisPc}:/`).length ? (
            <Tree x={x} path={`${x.thisPc}:/`} depth={0} section="pc" />
          ) : (
            <p className="hint placeholder">No folders yet.</p>
          ))}
      </section>
      <section className="ssec" data-testid="sidebar-devices" data-offline={x.offline} aria-label={x.offline ? "Other devices (offline)" : "Other devices"}>
        <SectionHead x={x} k="devices" />
        {x.sections.devices && (
          <>
            {x.offline && <p className="hint placeholder soff">offline · the last known folders</p>}
            {x.otherDevices.length === 0 && <p className="hint placeholder">No other PCs yet.</p>}
            {x.otherDevices.map((d) => {
              const root = `${d.name}:/`;
              const online = x.deviceOnline(d.name);
              const open = x.expanded.has(root);
              return (
                <div key={d.id} className="tnode">
                  <SideRow x={x} section="devices" path={root} name={d.name} online={online} note={online ? "online" : `offline · ${dateText(d.lastSeen)}`} tree={{ open, hasKids: mayHaveKids(x, root), onToggle: () => x.toggleTree(root) }} />
                  {open && <Tree x={x} path={root} depth={1} section="devices" online={online} />}
                </div>
              );
            })}
          </>
        )}
      </section>
    </aside>
  );
}

// ------------------------------------------------------------------------------------------------------------- toolbar

interface MenuItem {
  label: string;
  disabled?: boolean;
  onSelect: () => void;
}

/** A role="menu" under its button (position: fixed, so the toolbar's scrolling never clips it). Escape or a click outside closes it. */
function Menu({ anchor, items, label, onClose }: { anchor: HTMLElement | null; items: MenuItem[]; label: string; onClose: () => void }) {
  const box = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ left: number; top: number }>({ left: 0, top: 0 });
  useLayoutEffect(() => {
    const r = anchor?.getBoundingClientRect();
    if (!r) return;
    const width = box.current?.offsetWidth ?? 200;
    setPos({ left: Math.max(4, Math.min(r.left, window.innerWidth - width - 4)), top: r.bottom + 4 });
  }, [anchor]);
  useEffect(() => {
    const down = (e: PointerEvent) => {
      if (e.target instanceof Node && !box.current?.contains(e.target) && !anchor?.contains(e.target)) onClose();
    };
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("pointerdown", down, true);
    window.addEventListener("keydown", key);
    box.current?.querySelector<HTMLButtonElement>("button:not([disabled])")?.focus();
    return () => {
      window.removeEventListener("pointerdown", down, true);
      window.removeEventListener("keydown", key);
    };
  }, [anchor, onClose]);
  return (
    <div className="menu" role="menu" aria-label={label} ref={box} style={{ left: pos.left, top: pos.top }}>
      {items.map((it) => (
        <button
          key={it.label}
          type="button"
          role="menuitem"
          disabled={it.disabled}
          aria-disabled={it.disabled || undefined}
          onClick={() => {
            if (it.disabled) return;
            onClose();
            it.onSelect();
          }}
        >
          {it.label}
        </button>
      ))}
    </div>
  );
}

const SORTS: { key: SortKey; label: string }[] = [
  { key: "name", label: "Name" },
  { key: "modified", label: "Date modified" },
  { key: "type", label: "Type" },
  { key: "size", label: "Size" },
  { key: "from", label: "From" },
  { key: "status", label: "Status" },
];

function ToolButton({ label, icon, disabled, onClick, className, title }: { label: string; icon: string; disabled?: boolean; onClick: () => void; className?: string; title?: string }) {
  return (
    <button type="button" className={`c i${className ? ` ${className}` : ""}`} aria-label={label} title={title ?? label} disabled={disabled} onClick={onClick}>
      <Icon name={icon} size={16} />
    </button>
  );
}

export function Toolbar({ x }: { x: Explorer }) {
  const [menu, setMenu] = useState<"new" | "more" | null>(null);
  const newBtn = useRef<HTMLButtonElement>(null);
  const moreBtn = useRef<HTMLButtonElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const photosInput = useRef<HTMLInputElement>(null);
  const snipInput = useRef<HTMLInputElement>(null);
  const close = () => setMenu(null);
  // T9b: inside an archive the write buttons say why they are off (the reason contains "read-only").
  const ro = x.readOnlyReason;
  const why = (label: string) => (ro ? `${label}: ${ro}` : label);
  const addImages = async (kind: "photo" | "snip") => {
    if ((await x.addImages(kind)) === "input") (kind === "photo" ? photosInput : snipInput).current?.click();
  };
  const onImages = async (kind: "photo" | "snip", el: HTMLInputElement | null) => {
    const files = [...(el?.files ?? [])];
    if (el) el.value = "";
    if (files.length === 0) return;
    // Count, type and size are checked before any file is read (review r1).
    const problem = batchProblem(files, kind === "photo");
    if (problem) {
      x.warn(`${kind === "photo" ? "Add photos" : "Add snip"}: ${problem}`);
      return;
    }
    let picked;
    try {
      picked = await Promise.all(files.map(async (f) => ({ name: f.name, size: f.size, modifiedAt: new Date(f.lastModified || Date.now()).toISOString(), bytes: new Uint8Array(await f.arrayBuffer()) })));
    } catch (e) {
      x.warn(`${kind === "photo" ? "Add photos" : "Add snip"}: a picked file could not be read (${e instanceof Error ? e.message : String(e)}). Nothing was added.`);
      return;
    }
    await x.addToArchive(kind, picked);
  };

  const addFiles = async () => {
    if ((await x.addFiles()) === "input") input.current?.click();
  };
  const onPicked = async (list: FileList | null) => {
    const files = [...(list ?? [])];
    if (input.current) input.current.value = "";
    const picked = await Promise.all(files.map(async (f) => ({ name: f.name, size: f.size, modifiedAt: new Date(f.lastModified || Date.now()).toISOString(), bytes: new Uint8Array(await f.arrayBuffer()) })));
    await x.uploadFiles(picked);
  };
  const cycleSort = () => {
    const i = SORTS.findIndex((s) => s.key === x.sort.key);
    const next = SORTS[(i + 1) % SORTS.length]!;
    x.setSort({ key: next.key, dir: 1 });
    x.say(`Sorted by ${next.label.toLowerCase()}`);
  };

  return (
    <>
      <div className="ctool" role="toolbar" aria-label="File commands">
        <button type="button" className="c new" ref={newBtn} aria-haspopup="menu" aria-expanded={menu === "new"} disabled={!x.can.create} title={ro ? why("New") : undefined} onClick={() => setMenu(menu === "new" ? null : "new")}>
          <Icon name="plus" size={16} />
          New ▾
        </button>
        <ToolButton label="Add files" icon="upload" disabled={!x.can.add} title={why("Add files")} onClick={() => void addFiles()} />
        {/* T9b: an app-session .jolt takes photos and snips into assets/ (a snip is an image file in Run 1, A). */}
        {x.archive?.writable && (
          <>
            <ToolButton label="Add photos" icon="image-plus" disabled={!x.can.addImages} onClick={() => void addImages("photo")} />
            <ToolButton label="Add snip" icon="crop" disabled={!x.can.addImages} onClick={() => void addImages("snip")} />
            <input ref={photosInput} type="file" multiple accept="image/*" hidden tabIndex={-1} aria-hidden="true" onChange={(e) => void onImages("photo", e.target)} />
            <input ref={snipInput} type="file" accept="image/*" hidden tabIndex={-1} aria-hidden="true" onChange={(e) => void onImages("snip", e.target)} />
          </>
        )}
        <span className="dv" />
        <ToolButton label="Cut" icon="scissors" disabled={!x.can.cut} title={why("Cut")} onClick={() => x.cutOrCopy("cut")} />
        <ToolButton label="Copy" icon="copy" disabled={!x.can.copy} title={why("Copy")} onClick={() => x.cutOrCopy("copy")} />
        <ToolButton label="Paste" icon="clipboard-paste" disabled={!x.can.paste} title={why("Paste")} onClick={() => void x.paste()} />
        <ToolButton label="Rename" icon="text-cursor-input" disabled={!x.can.rename} title={why("Rename")} onClick={x.startRename} />
        {/* T4: Share to Netting copies the selected This PC items into Shared /Inbox. */}
        <ToolButton label="Share to Netting" icon="share" disabled={!x.can.share} title={why("Share to Netting")} onClick={() => void x.shareSelected()} />
        <ToolButton label="Delete" icon="trash-2" disabled={!x.can.delete} title={why("Delete")} onClick={() => void x.deleteSelected()} />
        <span className="dv" />
        <ToolButton label="Sort" icon="arrow-up-down" onClick={cycleSort} />
        <span className="dv" />
        <div className="vseg" role="group" aria-label="View">
          <button type="button" aria-pressed={x.view === "list"} onClick={() => x.setView("list")}>
            List
          </button>
          <button type="button" aria-pressed={x.view === "grid"} onClick={() => x.setView("grid")}>
            Grid
          </button>
        </div>
        <button type="button" className="c i" ref={moreBtn} aria-label="See more" title="See more" aria-haspopup="menu" aria-expanded={menu === "more"} onClick={() => setMenu(menu === "more" ? null : "more")}>
          •••
        </button>
        <input ref={input} type="file" multiple hidden tabIndex={-1} aria-hidden="true" onChange={(e) => void onPicked(e.target.files)} />
      </div>
      {menu === "new" && (
        <Menu
          anchor={newBtn.current}
          label="New"
          onClose={close}
          items={[
            { label: "Folder", disabled: !x.can.create, onSelect: () => x.startNew("folder") },
            { label: "Markdown file", disabled: !x.can.create, onSelect: () => x.startNew("markdown") },
            { label: "Snip", disabled: !x.can.create, onSelect: () => x.say("Snip comes with the snipping tool in a later update.") },
          ]}
        />
      )}
      {menu === "more" && (
        <Menu
          anchor={moreBtn.current}
          label="See more"
          onClose={close}
          items={[
            { label: "Download", disabled: !x.can.download, onSelect: () => void x.download() },
            { label: "Restore from Trash", disabled: !x.can.restore, onSelect: () => x.setTrashBox(true) },
            { label: "Move to…", disabled: !x.can.move, onSelect: () => x.setMoveBox({ initial: x.shownPath }) },
          ]}
        />
      )}
    </>
  );
}

// ---------------------------------------------------------------------------------------------------------- list, grid

const mods = (e: ReactMouseEvent) => ({ ctrl: e.ctrlKey || e.metaKey, shift: e.shiftKey });

function ItemIcon({ item }: { item: Item }) {
  const name = item.kind === "folder" ? "folder" : /^image\//.test(item.mime) ? "image" : /^text\//.test(item.mime) ? "file-text" : "file";
  return <Icon name={name} size={16} className={item.kind === "folder" ? "ifolder" : "ifile"} />;
}

export function FileList({ x, req }: { x: Explorer; req?: RequestView | null }) {
  const sel = new Set(x.selection);
  const onHead = (key: SortKey) => x.setSort(x.sort.key === key ? { key, dir: x.sort.dir === 1 ? -1 : 1 } : { key, dir: 1 });
  if (x.view === "grid") {
    return (
      <div className="list" data-view="grid">
        <div className="grid">
          {x.rows.map((it) => (
            <button key={it.path} type="button" className="card" data-testid="grid-item" data-selected={sel.has(it.name)} aria-pressed={sel.has(it.name)} {...dragProps(x, it)} {...(it.kind === "folder" ? dropProps(x, it.path) : {})} data-format={it.format} data-mime={it.mime} {...acceptedAttr(req, it)} onClick={(e) => x.clickItem(it, mods(e))} title={it.name}>
              <span className="th">
                <ItemIcon item={it} />
              </span>
              <b>{it.name}</b>
              <small>{it.kind === "folder" ? "File folder" : sizeText(it.size)}</small>
            </button>
          ))}
        </div>
        {x.rows.length === 0 && <p className="empty">{x.searching ? `Nothing in ${x.shownSide === "shared" ? "Shared" : "this folder"} has that name.` : "This folder is empty."}</p>}
      </div>
    );
  }
  return (
    <div className="list" data-view="list">
      <table>
        <thead>
          <tr>
            {SORTS.map((s) => (
              <th key={s.key} role="columnheader" aria-sort={x.sort.key === s.key ? (x.sort.dir === 1 ? "ascending" : "descending") : "none"} onClick={() => onHead(s.key)}>
                {s.label}
                {x.sort.key === s.key && <span className="so">{x.sort.dir === 1 ? "▲" : "▼"}</span>}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {x.rows.map((it) => (
            <tr
              key={it.path}
              aria-selected={sel.has(it.name)}
              data-kind={it.kind}
              data-format={it.format}
              data-mime={it.mime}
              {...acceptedAttr(req, it)}
              {...dragProps(x, it)}
              {...(it.kind === "folder" ? dropProps(x, it.path) : {})}
              // T4 (A, ISSUES 21): a folder opens from a click on its name (or a double-click anywhere on the row); a click on its
              // other cells selects it, so a drag that ends where it began (a drop onto itself) opens nothing. T9b: a .jolt or .zip
              // row opens the same way, like a folder.
              onClick={(e) => x.clickItem(it, { ...mods(e), selectOnly: (it.kind === "folder" || x.opensAsArchive(it)) && !(e.target as HTMLElement).closest?.("td:first-child") })}
              onDoubleClick={() => (it.kind === "folder" ? x.go(it.path) : x.opensAsArchive(it) && void x.openArchive(it))}
              title={x.searching ? it.path : undefined}
            >
              <td draggable>
                <span className="nm">
                  <ItemIcon item={it} />
                  <b>{it.name}</b>
                </span>
              </td>
              {/* Folders leave Date modified and Status empty, as the prototype does. Every cell is draggable too: Chromium
                  starts no drag from a table cell with Shift held otherwise (Shift+drag moves). */}
              <td draggable>{it.kind === "folder" ? "" : dateText(it.modifiedAt)}</td>
              <td draggable>{typeLabel(it)}</td>
              <td draggable>{it.kind === "folder" ? "" : sizeText(it.size)}</td>
              <td className="from" draggable>{it.kind === "folder" ? "" : itemFrom(it, x.names)}</td>
              <td draggable>
                {it.kind === "file" && (
                  <span className={`st ${x.shownSide === "shared" ? "net" : "loc"}`}>
                    <i />
                    {x.statusOf(it)}
                  </span>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {x.rows.length === 0 && <p className="empty">{x.searching ? `Nothing in ${x.shownSide === "shared" ? "Shared" : "this folder"} has that name.` : "This folder is empty."}</p>}
    </div>
  );
}

/** T9b: the line above an archive's list: what it is and whether Jolt writes it. */
export function ArchiveNote({ x }: { x: Explorer }) {
  const a = x.archive;
  if (!a) return null;
  const text =
    a.kind === "app-session"
      ? "Session archive (.jolt): Add photos and Add snip save into its assets folder. Everything else is read-only here."
      : `${/\.zip$/i.test(a.path) ? "Zip file" : "Jolt file"}: browsing only, this archive is read-only.`;
  return (
    <p className="anote" data-testid="archive-note" data-kind={a.kind} data-writable={String(a.writable)} role="note">
      <Icon name={a.writable ? "image-plus" : "eye"} size={14} />
      {text}
    </p>
  );
}

// ---------------------------------------------------------------------------------------------------------------- Open

/** Run 1: the editor is not hooked up yet (ticket T3 item 5, A): "<editor> hookup comes in <editor>'s next run". */
const EDITOR_HOOKUP = `${APP_LABELS[EDITOR_APP]} hookup comes in ${APP_LABELS[EDITOR_APP]}'s next run`;

export function OpenView({ x, req }: { x: Explorer; req?: RequestView | null }) {
  const o = x.open;
  if (!o) {
    return (
      <div className="canvas">
        <p className="hint">Select a file to see its last save here.</p>
      </div>
    );
  }
  return (
    <div className="lsv">
      <div className="lsh">
        <b>{o.item.name}</b>
        <span>
          <span className="ro">Read only</span>
          {sizeText(o.item.size)} · {itemFrom(o.item, x.names)} · {dateText(o.item.modifiedAt)}
        </span>
      </div>
      <div className="canvas lsb">
        {o.loading && <p className="hint">Loading…</p>}
        {o.error && <p className="hint">{o.error}</p>}
        {o.text !== undefined && <pre className="ptext">{o.text}</pre>}
        {o.url && <img src={o.url} alt={o.item.name} />}
        {!o.loading && !o.error && o.text === undefined && !o.url && (
          <div className="pother">
            <Icon name="file" size={40} />
            <b>{o.item.name}</b>
          </div>
        )}
      </div>
      <div className="lsf">
        {req ? (
          // R2-2: in a request tab, Open in <Host> replaces the editor button.
          <button type="button" className="btn primary" data-testid="open-in-host" disabled={!req.canSend} onClick={req.send}>
            {`Open in ${req.host}`}
          </button>
        ) : (
          <button type="button" className="btn primary" onClick={() => x.say(EDITOR_HOOKUP)}>
            Open in Collide to edit
          </button>
        )}
      </div>
    </div>
  );
}

// ------------------------------------------------------------------------------------------------------------- dialogs

/** A modal box: role="dialog", aria-modal, Escape = onCancel. */
export function Modal({ label, onCancel, children, className, describedBy }: { label: string; onCancel: () => void; children: ReactNode; className?: string; describedBy?: string }) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onCancel();
      }
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [onCancel]);
  return (
    <div className="modalback">
      <div className={`modal${className ? ` ${className}` : ""}`} role="dialog" aria-modal="true" aria-label={label} aria-describedby={describedBy} ref={box}>
        {children}
      </div>
    </div>
  );
}

const NAME_TITLES = { folder: "New folder", markdown: "New Markdown file", rename: "Rename" } as const;

export function NameDialog({ x }: { x: Explorer }) {
  const box = x.nameBox!;
  const [value, setValue] = useState(box.initial);
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.focus();
    const dot = box.mode !== "folder" ? box.initial.lastIndexOf(".") : -1;
    el.setSelectionRange(0, dot > 0 ? dot : box.initial.length);
  }, [box]);
  const cancel = () => x.setNameBox(null);
  return (
    <Modal label={NAME_TITLES[box.mode]} onCancel={cancel} className="small">
      <b className="mtitle">{NAME_TITLES[box.mode]}</b>
      <input
        ref={ref}
        className="field"
        aria-label="Name"
        value={value}
        onChange={(e) => setValue(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            void x.commitName(box, value);
          }
        }}
      />
      <div className="mfoot">
        <button type="button" className="btn" onClick={cancel}>
          Cancel
        </button>
        <button type="button" className="btn primary" onClick={() => void x.commitName(box, value)}>
          {box.mode === "rename" ? "Rename" : "Create"}
        </button>
      </div>
    </Modal>
  );
}

export function MoveDialog({ x }: { x: Explorer }) {
  const [value, setValue] = useState(x.moveBox!.initial);
  const move = () => void x.moveTo(value);
  return (
    <Modal label="Move to…" onCancel={() => x.setMoveBox(null)} className="small">
      <b className="mtitle">Move to…</b>
      <span className="hint">
        {x.selectedItems.length === 1 ? x.selectedItems[0]!.name : `${x.selectedItems.length} items`} to a Shared folder, such as /Projects/Jolt
      </span>
      <input
        className="field mono"
        aria-label="Destination folder"
        value={value}
        autoFocus
        onChange={(e) => setValue(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            move();
          }
        }}
      />
      <div className="mfoot">
        <button type="button" className="btn" onClick={() => x.setMoveBox(null)}>
          Cancel
        </button>
        <button type="button" className="btn primary" onClick={move}>
          Move here
        </button>
      </div>
    </Modal>
  );
}

export function TrashDialog({ x }: { x: Explorer }) {
  const close = () => x.setTrashBox(false);
  return (
    <Modal label="Trash" onCancel={close}>
      <b className="mtitle">Trash</b>
      <span className="hint">What this window moved to Trash. Restore puts an item back where it was.</span>
      {x.trashLog.length === 0 ? (
        <p className="hint">Nothing was deleted from this window yet.</p>
      ) : (
        <ul className="trash">
          {x.trashLog.map((t) => (
            <li key={t.id} data-trash-id={t.id}>
              <Icon name="file" size={15} />
              <span className="tn">{t.name}</span>
              <small className="tp">{t.path}</small>
              <button type="button" className="btn sm" disabled={x.offline} onClick={() => void x.restore(t)}>
                Restore
              </button>
            </li>
          ))}
        </ul>
      )}
      <div className="mfoot">
        <button type="button" className="btn" onClick={close}>
          Close
        </button>
      </div>
    </Modal>
  );
}

/** R2-6: a version column, headed "This PC · <pc> · <time>" (mine) or "<pc> · <time>" (theirs) as prototype v2. */
function Side({ which, side }: { which: "mine" | "theirs"; side: ConflictSide }) {
  const pc = (side.from.split(" · ")[0] ?? "").trim();
  const when = dateText(side.modifiedAt);
  return (
    <div className="cside" data-testid={`conflict-${which}`}>
      <div className="chead" data-field="head" data-pc={pc}>
        <i className="cdev" aria-hidden="true" />
        <b>{which === "mine" ? `This PC · ${pc}` : pc}</b> · {when}
      </div>
      <dl>
        <dt>Name</dt>
        <dd data-field="name">{side.name}</dd>
        <dt>Size</dt>
        <dd data-field="size" data-bytes={side.size}>
          {sizeText(side.size)}
        </dd>
        <dt>Modified</dt>
        <dd data-field="modified" data-iso={side.modifiedAt}>
          {when}
        </dd>
        <dt>From</dt>
        <dd data-field="from">{side.from}</dd>
      </dl>
    </div>
  );
}

const CONFLICT_LINE = "Both versions were saved since this PC last synced. Choose how to keep them.";
const CONFLICT_NOTE = {
  plain: "Overwrite sends the other version to Trash.",
  jolt: "Update keeps the replaced version in history. Merge combines the file lists; a file changed on both is kept twice as name (pc-2).ext.",
} as const;

/** T3 / T9b conflict window, laid out as prototype v2 (R2-6, test/R2-6-CONTRACT.md): title, line, two columns (This PC first), note and buttons. */
export function ConflictDialog({ x }: { x: Explorer }) {
  const c = x.conflict!;
  const v = c.view;
  const choose = (choice: ConflictChoice) => c.choose(choice);
  const top = (
    <>
      <b className="mtitle" data-testid="conflict-title">
        {v.mine.name} changed on two PCs
      </b>
      <p className="cline" data-testid="conflict-line">
        {CONFLICT_LINE}
      </p>
      <div className="csides">
        <Side which="mine" side={v.mine} />
        <Side which="theirs" side={v.theirs} />
      </div>
    </>
  );
  const note = (
    <span className="hint cnote" id="conflict-note" data-testid="conflict-note">
      {v.jolt ? CONFLICT_NOTE.jolt : CONFLICT_NOTE.plain}
    </span>
  );
  if (v.jolt) {
    return (
      <Modal label="Conflict" onCancel={() => choose("cancel")} className="wide" describedBy="conflict-note">
        {top}
        <div className="mfoot">
          {note}
          <button type="button" className="btn" disabled={c.busy} onClick={() => choose("cancel")}>
            Cancel
          </button>
          <button type="button" className="btn" disabled={c.busy} onClick={() => choose("merge")}>
            Merge
          </button>
          <button type="button" className="btn primary" disabled={c.busy} onClick={() => choose("update")}>
            Update
          </button>
        </div>
      </Modal>
    );
  }
  return (
    <Modal label="Conflict" onCancel={() => choose("cancel")} className="wide" describedBy="conflict-note">
      {top}
      {v.diff && (
        <pre className="cdiff" data-testid="conflict-diff">
          {v.diff.map((l, i) => (
            <span key={i} className={`d${l.op === "=" ? "same" : l.op === "-" ? "mine" : "theirs"}`}>
              {l.op === "=" ? "  " : l.op === "-" ? "- " : "+ "}
              {l.text}
              {"\n"}
            </span>
          ))}
        </pre>
      )}
      {!v.merge.ok && (
        <p className="hint" id="conflict-merge-reason" data-testid="conflict-merge-reason">
          {v.merge.reason}
        </p>
      )}
      <div className="mfoot">
        {note}
        <button type="button" className="btn" disabled={c.busy} onClick={() => choose("cancel")}>
          Cancel
        </button>
        <button type="button" className="btn" disabled={c.busy} onClick={() => choose("copy")}>
          Save as a copy
        </button>
        <button type="button" className="btn" disabled={c.busy || !v.merge.ok} aria-describedby={v.merge.ok ? undefined : "conflict-merge-reason"} title={v.merge.ok ? undefined : v.merge.reason} onClick={() => choose("merge")}>
          Merge
        </button>
        <button type="button" className="btn primary" disabled={c.busy} onClick={() => choose("overwrite")}>
          Overwrite
        </button>
      </div>
    </Modal>
  );
}

/** T4: the questions of a transfer: the key-file warning (J8), the Move question, the name clash (test/T4-CONTRACT.md section 1). */
export function AskDialog({ x }: { x: Explorer }) {
  const box = x.ask!;
  const a = box.ask;
  if (a.kind === "key") {
    return (
      <Modal label="This looks like a key or secrets file" onCancel={() => box.answer("cancel")} className="small">
        <b className="mtitle">This looks like a key or secrets file</b>
        <span className="hint">Files like these often hold passwords or keys. Everyone with access to Shared can read what you copy there.</span>
        <ul className="klist">
          {a.names.map((n) => (
            <li key={n}>{n}</li>
          ))}
        </ul>
        <div className="mfoot">
          <button type="button" className="btn" onClick={() => box.answer("cancel")}>
            Cancel
          </button>
          <button type="button" className="btn primary" onClick={() => box.answer("copy-anyway")}>
            Copy anyway
          </button>
        </div>
      </Modal>
    );
  }
  if (a.kind === "move") {
    return (
      <Modal label={a.title} onCancel={() => box.answer("cancel")} className="small">
        <b className="mtitle">{a.title}</b>
        <span className="hint">{a.text}</span>
        <div className="mfoot">
          <button type="button" className="btn" onClick={() => box.answer("cancel")}>
            Cancel
          </button>
          <button type="button" className="btn primary" onClick={() => box.answer("move")}>
            Move
          </button>
        </div>
      </Modal>
    );
  }
  return (
    <Modal label="File already exists" onCancel={() => box.answer("skip")} className="small">
      <b className="mtitle">File already exists</b>
      <span className="hint">
        “{a.name}” is already in {a.folder}. Keep both, replace the one there (it goes to the trash), or skip this one.
      </span>
      <div className="mfoot">
        <button type="button" className="btn" onClick={() => box.answer("skip")}>
          Skip
        </button>
        <button type="button" className="btn" onClick={() => box.answer("replace")}>
          Replace
        </button>
        <button type="button" className="btn primary" onClick={() => box.answer("keep-both")}>
          Keep both
        </button>
      </div>
    </Modal>
  );
}

export function Toasts({ x }: { x: Explorer }) {
  return (
    <>
      {x.status && (
        <div className="toast" role="status" key={`s${x.status.id}`}>
          {x.status.text}
        </div>
      )}
      {x.alert && (
        <div className="toast alert" role="alert" key={`a${x.alert.id}`}>
          {x.alert.text}
        </div>
      )}
    </>
  );
}

export function StatusText({ x }: { x: Explorer }) {
  const n = x.rows.length;
  const s = x.selectedItems;
  const bytes = s.reduce((a, i) => a + (i.kind === "file" ? i.size : 0), 0);
  return (
    <>
      <span>{`${n} ${n === 1 ? "item" : "items"}`}</span>
      {s.length > 0 && <span>{`${s.length} ${s.length === 1 ? "item" : "items"} selected${bytes ? `  ${sizeText(bytes)}` : ""}`}</span>}
    </>
  );
}
