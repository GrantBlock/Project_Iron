// SPDX-License-Identifier: AGPL-3.0-only
// The left sidebar's view (T4, LeftNav.dc.html in the spec's structure): New note, Quick open, Search, the notice,
// Recent, Pinned, LOCAL / SHARED with each library's tree, Tags, the footer (Appearance, Trash) and the overlays
// (context menu, confirm, Trash). State lives in `Sidebar` (sidebar.ts); ids: test/T4-CONTRACT.md.
import { memo, useEffect, useLayoutEffect, useRef, useSyncExternalStore, type DragEvent, type KeyboardEvent, type MouseEvent as ReactMouseEvent, type ReactNode } from "react";
import type { LibraryView } from "../platform/types";
import { visibleRows } from "../index/tags";
import { noteStem, sidebarKey, splitSidebarKey } from "./model";
import { GROUP_LOCAL, GROUP_SHARED, type Sidebar, type TreeItem } from "./sidebar";
import { SearchPanel } from "../search/SearchPanel";
import type { SearchService } from "../search/service";
import "./sidebar.css";

const badge = (l: LibraryView) => (
  <span className={`scope-badge ${l.scope}`} data-testid="scope-badge">
    {l.scope === "shared" ? "Shared" : "Local"}
  </span>
);
const statusText = (l: LibraryView) => (l.status === "offline" ? "Netting host offline" : l.status === "unauthorized" ? "Sign in again" : "No Netting host");

function InlineInput({ initial, onCommit, onCancel, label }: { initial: string; onCommit(v: string): void; onCancel(): void; label: string }) {
  const ref = useRef<HTMLInputElement>(null);
  const done = useRef(false);
  useLayoutEffect(() => {
    ref.current?.focus();
    ref.current?.select();
  }, []);
  return (
    <input
      ref={ref}
      className="inline-input"
      data-testid="inline-input"
      aria-label={label}
      defaultValue={initial}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === "Enter") {
          e.preventDefault();
          done.current = true;
          onCommit(e.currentTarget.value);
        } else if (e.key === "Escape") {
          e.preventDefault();
          done.current = true;
          onCancel();
        }
      }}
      onBlur={() => {
        if (!done.current) onCancel();
      }}
      onClick={(e) => e.stopPropagation()}
    />
  );
}

/** The drag's own type, so a drop still knows the note if the page missed its dragstart. */
const NOTE_MIME = "application/x-distill-note";
const isNoteDrag = (sb: Sidebar, e: DragEvent) => !!sb.drag || Array.from(e.dataTransfer.types).includes(NOTE_MIME);

function dropProps(sb: Sidebar, library: string, folder: string) {
  const key = sidebarKey(library, folder);
  return {
    onDragOver: (e: DragEvent) => {
      if (!isNoteDrag(sb, e)) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = "move";
      sb.setDropTarget(key);
    },
    onDragLeave: () => {
      if (sb.dropTarget === key) sb.setDropTarget(null);
    },
    // A press on a note released here after the pointer moved, with no drag started (the browser did not start one, as
    // seen under heavy load): the same drop (A).
    onMouseUp: (e: ReactMouseEvent) => {
      if (e.button !== 0 || !sb.pressedDrop(e.clientX, e.clientY)) return;
      e.stopPropagation();
      void sb.drop(library, folder);
    },
    onDrop: (e: DragEvent) => {
      if (!isNoteDrag(sb, e)) return;
      e.preventDefault();
      if (!sb.drag) {
        const k = splitSidebarKey(e.dataTransfer.getData(NOTE_MIME));
        if (k.path) sb.startDrag(k.library, k.path);
      }
      e.stopPropagation();
      void sb.drop(library, folder);
    },
  };
}

function Row({ sb, lib, it, depth }: { sb: Sidebar; lib: LibraryView; it: TreeItem; depth: number }) {
  const key = sidebarKey(lib.id, it.path);
  const folder = it.kind === "folder";
  const open = folder && sb.isExpanded(key);
  const offline = sb.isOffline(lib);
  const editing = sb.editing?.kind === "rename" && sb.editing.library === lib.id && sb.editing.path === it.path;
  const canDrag = !folder && !it.unsupported && !editing;
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.target instanceof HTMLInputElement || it.unsupported) return;
    if (e.key === "F2" && !folder) {
      e.preventDefault();
      sb.startRename(lib.id, it.path);
    } else if (e.key === "Delete" && !folder) {
      e.preventDefault();
      void sb.deleteNote(lib.id, it.path);
    } else if (e.key === "Enter" && e.target === e.currentTarget) {
      e.preventDefault();
      sb.clickItem(lib.id, it);
    }
  };
  return (
    <div
      role="treeitem"
      className={`tree-item${sb.selected === key ? " selected" : ""}${offline ? " offline" : ""}${sb.dropTarget === key && folder ? " drop" : ""}`}
      data-testid="tree-item"
      data-library={lib.id}
      data-path={it.path}
      data-kind={it.kind}
      data-unsupported={it.unsupported ? "true" : undefined}
      data-offline={offline ? "true" : undefined}
      aria-expanded={folder ? open : undefined}
      aria-selected={sb.selected === key}
      aria-level={depth + 1}
      tabIndex={0}
      draggable={canDrag}
      style={{ paddingLeft: 6 + depth * 14 }}
      onClick={() => sb.clickItem(lib.id, it)}
      onKeyDown={onKeyDown}
      onContextMenu={(e) => {
        e.preventDefault();
        if (!it.unsupported) sb.openMenu(e.clientX, e.clientY, { kind: it.kind, library: lib.id, path: it.path });
      }}
      onDragStart={(e) => {
        if (!canDrag) return;
        e.dataTransfer.effectAllowed = "move";
        e.dataTransfer.setData("text/plain", key);
        e.dataTransfer.setData(NOTE_MIME, key);
        sb.startDrag(lib.id, it.path);
      }}
      onMouseDown={(e) => {
        if (canDrag && e.button === 0) sb.press(lib.id, it.path, e.clientX, e.clientY);
      }}
      onDragEnd={() => sb.endDrag()}
      {...(folder && !it.unsupported ? dropProps(sb, lib.id, it.path) : {})}
    >
      <span className="tree-arrow" aria-hidden="true">
        {folder ? (open ? "▾" : "▸") : ""}
      </span>
      {editing ? (
        <InlineInput initial={noteStem(it.path)} label="New name" onCommit={(v) => void sb.commitEdit(v)} onCancel={() => sb.cancelEdit()} />
      ) : it.unsupported ? (
        <>
          <span className="tree-label">{it.name}</span>
          <span className="flag" data-testid="unsupported-flag">
            unsupported
          </span>
        </>
      ) : (
        <button type="button" className="tree-label" data-testid={folder ? "folder-row" : "note-row"} title={it.path} tabIndex={-1} draggable={canDrag}>
          {folder ? it.name : noteStem(it.name)}
        </button>
      )}
      {offline && (
        <span className="flag" data-testid="offline-flag">
          offline
        </span>
      )}
      {badge(lib)}
    </div>
  );
}

function NewFolderRow({ sb, depth }: { sb: Sidebar; depth: number }) {
  return (
    <div className="tree-item editing" style={{ paddingLeft: 6 + depth * 14 }}>
      <span className="tree-arrow" aria-hidden="true">
        ▸
      </span>
      <InlineInput initial="" label="Folder name" onCommit={(v) => void sb.commitEdit(v)} onCancel={() => sb.cancelEdit()} />
    </div>
  );
}

function Tree({ sb, lib, folder, depth }: { sb: Sidebar; lib: LibraryView; folder: string; depth: number }) {
  const items = sb.items(lib.id, folder);
  const out: ReactNode[] = [];
  const e = sb.editing;
  if (e?.kind === "new-folder" && e.library === lib.id && e.parent === folder) out.push(<NewFolderRow key="\0new" sb={sb} depth={depth} />);
  for (const it of items ?? []) {
    out.push(<Row key={it.path} sb={sb} lib={lib} it={it} depth={depth} />);
    if (it.kind === "folder" && !it.unsupported && sb.isExpanded(sidebarKey(lib.id, it.path))) out.push(<Tree key={`${it.path}/`} sb={sb} lib={lib} folder={it.path} depth={depth + 1} />);
  }
  return <>{out}</>;
}

function Library({ sb, lib }: { sb: Sidebar; lib: LibraryView }) {
  const root = sidebarKey(lib.id, "");
  const open = sb.isExpanded(root);
  return (
    <section className="library" data-testid={`library-${lib.id}`}>
      <button
        type="button"
        className={`library-header${sb.dropTarget === root ? " drop" : ""}${sb.selected === root ? " selected" : ""}`}
        data-testid="library-header"
        data-scope={lib.scope}
        aria-expanded={open}
        onClick={() => sb.clickLibrary(lib.id)}
        onContextMenu={(e) => {
          e.preventDefault();
          sb.openMenu(e.clientX, e.clientY, { kind: "library", library: lib.id, path: "" });
        }}
        {...dropProps(sb, lib.id, "")}
      >
        <span className="tree-arrow" aria-hidden="true">
          {open ? "▾" : "▸"}
        </span>
        <span className="library-label">{lib.name}</span>
        {badge(lib)}
      </button>
      {lib.scope === "shared" && lib.status !== "online" && (
        <p className="empty-line lib-status" data-testid={`library-${lib.id}-status`}>
          {statusText(lib)}
        </p>
      )}
      {sb.listError(lib.id) && (
        <p className="empty-line lib-status" data-testid="library-list-error" data-library={lib.id} role="status">
          Could not list {lib.name}. Trying again.
        </p>
      )}
      {open && (
        <div role="tree" aria-label={lib.name} className="tree">
          <Tree sb={sb} lib={lib} folder="" depth={0} />
        </div>
      )}
    </section>
  );
}

function Group({ sb, scope, libs }: { sb: Sidebar; scope: "local" | "shared"; libs: LibraryView[] }) {
  const key = scope === "local" ? GROUP_LOCAL : GROUP_SHARED;
  const open = sb.isExpanded(key);
  return (
    <>
      <h2 className="label group-heading">
        <button type="button" className="group-toggle" data-testid={`group-toggle-${scope}`} aria-expanded={open} onClick={() => sb.toggle(key)}>
          {scope === "local" ? "LOCAL" : "SHARED"}
        </button>
      </h2>
      {libs.length === 0 ? (
        <p className="empty-line" data-testid={`empty-${scope}`}>
          {scope === "local" ? "No local library yet" : "No shared libraries"}
        </p>
      ) : (
        open && libs.map((l) => <Library key={l.id} sb={sb} lib={l} />)
      )}
    </>
  );
}

function KeyRow({ sb, k, testid }: { sb: Sidebar; k: string; testid: string }) {
  const { library, path } = splitSidebarKey(k);
  const l = sb.library(library);
  const label = /\.md$/i.test(path) ? noteStem(path) : path ? path.slice(path.lastIndexOf("/") + 1) : (l?.name ?? library);
  return (
    <button type="button" className={`key-row ${l?.scope ?? "local"}`} data-testid={testid} data-scope={l?.scope} title={`${l?.name ?? library} · ${path}`} onClick={() => sb.openKey(k)}>
      {label}
    </button>
  );
}

function Menu({ sb }: { sb: Sidebar }) {
  const ref = useRef<HTMLDivElement>(null);
  const m = sb.menu;
  useEffect(() => {
    if (!m) return;
    ref.current?.querySelector<HTMLButtonElement>("[role=menuitem]")?.focus();
    const down = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) sb.closeMenu();
    };
    document.addEventListener("mousedown", down, true);
    return () => document.removeEventListener("mousedown", down, true);
  }, [m, sb]);
  if (!m) return null;
  const items = sb.menuItems(m.target);
  return (
    <div ref={ref} className="ctx-menu" role="menu" aria-label="Actions" style={{ left: Math.min(m.x, window.innerWidth - 200), top: Math.min(m.y, window.innerHeight - 40 - items.length * 28) }}>
      {items.map((name) => (
        <button key={name} type="button" role="menuitem" className="ctx-item" onClick={() => sb.runMenu(name)}>
          {name}
        </button>
      ))}
    </div>
  );
}

function ConfirmDialog({ sb }: { sb: Sidebar }) {
  const c = sb.confirm;
  const ok = useRef<HTMLButtonElement>(null);
  useEffect(() => ok.current?.focus(), [c]);
  if (!c) return null;
  return (
    <div className="scrim top" onMouseDown={(e) => e.target === e.currentTarget && sb.cancelConfirm()}>
      <div className="modal confirm" role="dialog" aria-modal="true" aria-labelledby="confirm-title" aria-describedby="confirm-text" data-testid="confirm-dialog">
        <strong id="confirm-title">{c.title}</strong>
        <p id="confirm-text" className="hint">
          {c.text}
        </p>
        <div className="row end">
          <button type="button" className="ctl" onClick={() => sb.cancelConfirm()}>
            Cancel
          </button>
          <button ref={ok} type="button" className="ctl primary" onClick={() => void sb.acceptConfirm()}>
            {c.ok}
          </button>
        </div>
      </div>
    </div>
  );
}

function TrashDialog({ sb }: { sb: Sidebar }) {
  const t = sb.trash;
  if (!t) return null;
  return (
    <div className="scrim" onMouseDown={(e) => e.target === e.currentTarget && !sb.confirm && sb.closeTrash()}>
      <div className="modal trash" role="dialog" aria-modal="true" aria-label="Trash">
        <strong>Trash</strong>
        {t.status && (
          <p className="trash-status" role="status">
            {t.status}
          </p>
        )}
        {t.rows.length === 0 ? (
          <p className="empty-line">The trash is empty.</p>
        ) : (
          <ul className="trash-list">
            {t.rows.map((r) => (
              <li key={`${r.library}\n${r.trashPath}`} className="trash-item" data-testid="trash-item" data-library={r.library} data-trash-path={r.trashPath}>
                <span className="trash-name" title={r.originalPath}>
                  {noteStem(r.originalPath)}
                  <span className="hint">
                    {" "}
                    · {r.libraryName}
                    {r.originalPath.includes("/") ? ` › ${r.originalPath.slice(0, r.originalPath.lastIndexOf("/"))}` : ""} · {r.deletedAt.slice(0, 10)}
                  </span>
                </span>
                <button type="button" className="ctl" onClick={() => void sb.restore(r)}>
                  Restore
                </button>
                {r.canPurge && (
                  <button type="button" className="ctl" onClick={() => sb.askPurge(r)}>
                    Delete forever
                  </button>
                )}
              </li>
            ))}
          </ul>
        )}
        <div className="row end">
          <button type="button" className="ctl" onClick={() => sb.closeTrash()}>
            Close
          </button>
        </div>
      </div>
    </div>
  );
}

/** T6: every tag of the reachable libraries as a tree with note counts; a click opens the Search panel with that tag (T7). */
/**
 * Round 2 (review r1 should-fix 1): the library tree and the Tags list are drawn again only when what they show can have
 * changed: the sidebar's own state (`sv`, its version), the libraries list (`libs`, kept by identity) and, for the Tags, the
 * link index (`iv`). A key press in Quick open or a note read by the index no longer redraws a 5,000-row tree.
 */
const LibraryList = memo(function LibraryList({ sb, libs }: { sb: Sidebar; libs: LibraryView[]; sv: number }) {
  return (
    <div data-testid="library-list" className="library-list">
      <Group sb={sb} scope="local" libs={libs.filter((l) => l.scope === "local")} />
      <Group sb={sb} scope="shared" libs={libs.filter((l) => l.scope === "shared")} />
    </div>
  );
});
const TagsListMemo = memo(function TagsListMemo({ sb }: { sb: Sidebar; sv: number; iv: number }) {
  return <TagsList sb={sb} />;
});

function TagsList({ sb }: { sb: Sidebar }) {
  const tree = sb.index.tagTree();
  const rows = visibleRows(tree, (t) => sb.isTagOpen(t));
  return (
    <div className={`side-tags${sb.tagsOpen ? " open" : ""}`}>
      <h2 className="label" data-testid="tags-heading">
        <button type="button" className="group-toggle" data-testid="tags-toggle" aria-expanded={sb.tagsOpen} onClick={() => sb.toggleTags()}>
          Tags
        </button>
      </h2>
      {!sb.tagsOpen ? null : tree.length === 0 ? (
        <p className="empty-line" data-testid="empty-tags">
          No tags yet
        </p>
      ) : (
        <div className="tag-tree" data-testid="tag-tree" role="tree" aria-label="Tags">
          {rows.map(({ node, depth }) => (
            <div key={node.tag} className="tag-row" data-testid="tag-row" data-tag={node.tag} data-depth={depth} role="treeitem" aria-selected={false} style={{ paddingLeft: `calc(var(--space-3) * ${depth})` }}>
              {node.children.length > 0 ? (
                <button type="button" className="tag-toggle" data-testid="tag-toggle" aria-expanded={sb.isTagOpen(node.tag)} aria-label={`${sb.isTagOpen(node.tag) ? "Collapse" : "Expand"} ${node.tag}`} onClick={() => sb.toggleTagOpen(node.tag)} />
              ) : (
                <span className="tag-toggle-space" aria-hidden="true" />
              )}
              <button type="button" className="tag-label" data-testid="tag-label" title={`#${node.tag}`} onClick={() => sb.clickTag(node.tag)}>
                {node.name}
              </button>
              <span className="tag-count" data-testid="tag-count">
                {node.count}
              </span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

/** The part of the left column under the top row; the footer buttons come from the shell (`footer`). */
export function SidebarView({ sb, footer, search }: { sb: Sidebar; footer: ReactNode; search: SearchService }) {
  useSyncExternalStore(sb.subscribe, sb.getVersion);
  useSyncExternalStore(search.subscribe, search.getVersion);
  useEffect(() => {
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.key === "Escape" && sb.escape()) {
        e.preventDefault();
        e.stopPropagation();
      }
    };
    // A press ends on any mouseup (a drop target's own handler runs first, in React's bubbling).
    const onUp = () => sb.release();
    window.addEventListener("keydown", onKey, true);
    window.addEventListener("mouseup", onUp);
    return () => {
      window.removeEventListener("keydown", onKey, true);
      window.removeEventListener("mouseup", onUp);
    };
  }, [sb]);
  const libs = sb.libraries;
  return (
    <>
      <div className="side-actions">
        <button type="button" className="new-note" data-testid="new-note" disabled={!sb.canCreate} onClick={() => sb.newNote()}>
          <span aria-hidden="true">+</span>New note
        </button>
        <button type="button" className="quick-open" data-testid="quick-open" onClick={() => sb.quickOpen()}>
          <span className="grow">Quick open</span>
          <kbd>Ctrl K</kbd>
        </button>
        <button type="button" className="side-link" aria-pressed={search.panelOpen} onClick={() => sb.toggleSearch()}>
          Search
        </button>
      </div>
      {sb.notice && (
        <p className="sidebar-notice" data-testid="sidebar-notice" role="status" title={sb.notice}>
          <span className="sidebar-notice-text">{sb.notice}</span>
          {sb.noticeUndo && (
            <button type="button" className="notice-undo" data-testid="links-undo" onClick={() => void sb.undoLinks()}>
              Undo
            </button>
          )}
        </p>
      )}
      {search.panelOpen ? (
        <SearchPanel search={search} />
      ) : (
        <>
      <div className="side-scroll">
        <section className="side-section" data-testid="sidebar-recent">
          <h2 className="label">Recent</h2>
          {sb.recent.length === 0 ? (
            <p className="empty-line" data-testid="empty-recent">
              Notes you open show here
            </p>
          ) : (
            sb.recent.map((k) => <KeyRow key={k} sb={sb} k={k} testid="recent-item" />)
          )}
        </section>
        <section className="side-section" data-testid="sidebar-pinned">
          <h2 className="label">Pinned</h2>
          {sb.pinned.length === 0 ? (
            <p className="empty-line" data-testid="empty-pinned">
              Pin notes and folders from their menu
            </p>
          ) : (
            sb.pinned.map((k) => <KeyRow key={k} sb={sb} k={k} testid="pinned-item" />)
          )}
        </section>
        <LibraryList sb={sb} libs={libs} sv={sb.getVersion()} />
      </div>
      <TagsListMemo sb={sb} sv={sb.getVersion()} iv={sb.index.getVersion()} />
        </>
      )}
      <div className="col-foot">
        {footer}
        <button type="button" className="side-link" aria-haspopup="dialog" onClick={() => void sb.openTrash()}>
          Trash
        </button>
      </div>
      <Menu sb={sb} />
      <TrashDialog sb={sb} />
      <ConfirmDialog sb={sb} />
    </>
  );
}
