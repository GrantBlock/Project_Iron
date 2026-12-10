"use client";

import { useEffect, useState } from "react";
import { isDemo, type DesignerHost, type DesignerUser } from "./host";
import { emptyDesignerState, useDesignerTestHook, type DesignerState } from "./test-hook";

/**
 * What `window.__designer.state()` reports (reference/HOOK.md). D02: the Designer has no
 * versions, parts, viewer or chat yet, so every field is the honest empty value; D03 (layout,
 * tabs, phone), D04 (viewer), D05 (parts, details), D07 (chat) and D08 (versions) fill them from
 * the component's state as they add it.
 */
const NOTHING_LOADED: DesignerState = emptyDesignerState();

export interface DesignerProps {
  /** Storage, user and providers from the host (the shell or the website). */
  host: DesignerHost;
}

/**
 * The 3D designer. D01: a placeholder page with the P08 title; the layout shell (D03),
 * viewer (D04), tabs (D05) and chat editor (D07) build on it.
 */
export function Designer({ host }: DesignerProps) {
  const [user, setUser] = useState<DesignerUser | null>(null);
  const demo = isDemo(host);
  useDesignerTestHook(NOTHING_LOADED);

  useEffect(() => {
    let live = true;
    host.currentUser().then(
      (person) => {
        if (live) setUser(person);
      },
      () => {
        if (live) setUser(null);
      },
    );
    return () => {
      live = false;
    };
  }, [host]);

  return (
    <div className="p8-designer" data-designer="root">
      <header className="de-topbar">
        <div className="de-label">Design / 3D designer</div>
        {demo ? (
          <span className="de-tag" data-designer="demo" title="No real key: fake mesh provider and recorded replies">
            Demo mode
          </span>
        ) : null}
      </header>
      <main className="p8-stage">
        <div className="de-eyebrow">3D design</div>
        <h1>3D designer</h1>
        <p>Describe a part and the mesh provider generates it. Then edit it in the chat; each change is a new version.</p>
        {user ? (
          <p className="de-label" data-designer="user">
            Signed in as {user.name}
          </p>
        ) : null}
      </main>
    </div>
  );
}
