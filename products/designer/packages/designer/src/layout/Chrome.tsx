/**
 * The app chrome around the Designer, from the P08 prototype's shared shell: the sidebar, the top
 * bar, the phone header and the phone dock's tab bar. Navigation is the host's job; until the
 * website hosts the Designer these controls are drawn but lead nowhere (A).
 */
import type { ReactNode } from "react";
import type { DesignerUser } from "../host";
import { Icon, type IconName } from "./Icon";

const NAV: ReadonlyArray<{ label: string; icon: IconName; active?: boolean }> = [
  { label: "New", icon: "plus" },
  { label: "Search", icon: "search" },
  { label: "Dashboard", icon: "dashboard" },
  { label: "Design", icon: "cube", active: true },
  { label: "Vault", icon: "vault" },
  { label: "Uploads", icon: "upload" },
  { label: "Builder", icon: "box" },
  { label: "More", icon: "more" },
];

/** `user`: undefined while the host is still answering, null when nobody is signed in. */
export function Sidebar({ user, recents }: { user: DesignerUser | null | undefined; recents: readonly string[] }) {
  return (
    <aside className="de-sidebar sb" aria-label="Sidebar">
      <div className="sbtool">
        <button className="sbicon" type="button" aria-label="Menu">
          <Icon name="menu" size={18} />
        </button>
        <button className="sbicon" type="button" aria-label="Collapse sidebar">
          <Icon name="panel" size={18} />
        </button>
        <button className="sbicon" type="button" aria-label="Back">
          <Icon name="back" size={18} />
        </button>
        <button className="sbicon" type="button" aria-label="Forward">
          <Icon name="forward" size={18} />
        </button>
        <span className="sbspacer" />
        <div className="sbseg" role="group" aria-label="Sidebar list">
          <button className="sbsegb is-on" type="button" aria-pressed="true" aria-label="General chats" title="General">
            <Icon name="chat" />
          </button>
          <button className="sbsegb" type="button" aria-pressed="false" aria-label="Projects" title="Projects">
            <Icon name="folder" />
          </button>
        </div>
      </div>
      <nav className="sbnav" aria-label="Main">
        {NAV.map((n) => (
          <button
            key={n.label}
            className={`sbrow${n.active ? " is-active" : ""}`}
            type="button"
            aria-current={n.active ? "page" : undefined}
          >
            <Icon name={n.icon} />
            <span className="sblab">{n.label}</span>
          </button>
        ))}
      </nav>
      <div className="sbpane">
        <div className="sbhead" id="designer-recents">
          Recents
        </div>
        <div className="sbrecs de-scroll" role="group" aria-labelledby="designer-recents">
          {recents.map((r) => (
            <button key={r} className="sbrec" type="button" title={r}>
              <span className="sbfade">{r}</span>
            </button>
          ))}
        </div>
      </div>
      <div className="sbfoot">
        <button className="sbacct" type="button" aria-label={user ? `Account: ${user.name}` : "Account"}>
          <span className="sbavatar" aria-hidden="true">
            {user ? user.name.slice(0, 1).toUpperCase() : ""}
          </span>
          <span className="sblab" data-designer="user">
            {user ? user.name : user === null ? "Not signed in" : ""}
          </span>
          <Icon name="down" size={12} stroke={2} />
        </button>
        <button className="sbicon" type="button" aria-label="Settings">
          <Icon name="gear" size={18} />
        </button>
      </div>
    </aside>
  );
}

/** "Demo mode": a provider runs without a real key (fake meshes, recorded replies). */
export function DemoNote() {
  return (
    <span className="de-tag" data-designer="demo" title="No real key: fake mesh provider and recorded replies">
      Demo mode
    </span>
  );
}

/** `actions`: Save and Download (D08), before the page tools, where the prototype's design has them. */
export function TopBar({ trail, demo, actions }: { trail: string; demo: boolean; actions?: ReactNode }) {
  return (
    <header className="de-topbar">
      <div className="de-label">{trail}</div>
      <div className="dx-top" role="toolbar" aria-label="Page">
        {demo ? <DemoNote /> : null}
        {actions}
        <button className="de-iconbtn" type="button" aria-label="Help" title="Help">
          <Icon name="help" size={18} />
        </button>
        <button className="de-iconbtn" type="button" aria-label="Session panel" aria-pressed="false" title="Show or hide the session panel">
          <Icon name="rail" size={18} />
        </button>
        <button className="de-iconbtn" type="button" aria-label="More options" title="More options">
          <Icon name="more" size={18} stroke={2.4} />
        </button>
        <button className="dx-share" type="button">
          <Icon name="share" />
          Share
        </button>
      </div>
    </header>
  );
}

/** Phone only: a back button, the project and the page title. */
export function MobileHeader({ project, demo }: { project: string; demo: boolean }) {
  return (
    <div className="p8-mhead">
      <button className="de-iconbtn" type="button" aria-label="Back">
        <Icon name="back" size={22} />
      </button>
      <div className="p8-mhead-t">
        <span className="de-label">{project}</span>
        <b>3D designer</b>
      </div>
      {demo ? <DemoNote /> : null}
    </div>
  );
}

const TABS: ReadonlyArray<{ label: string; icon: IconName; active?: boolean }> = [
  { label: "New chat", icon: "plus" },
  { label: "Recents", icon: "clock" },
  { label: "Dashboard", icon: "dashboard" },
  { label: "More", icon: "more", active: true },
];

/** Phone only: the app's tab bar under the dock composer. */
export function TabBar() {
  return (
    <nav className="de-tabbar" aria-label="Main">
      {TABS.map((t) => (
        <button key={t.label} className={`de-tab${t.active ? " is-active" : ""}`} type="button" aria-current={t.active ? "page" : undefined}>
          <Icon name={t.icon} size={22} />
          <span>{t.label}</span>
        </button>
      ))}
    </nav>
  );
}
