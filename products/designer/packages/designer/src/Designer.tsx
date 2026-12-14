"use client";

import { useCallback, useEffect, useReducer, useState } from "react";
import { RECORDED_REPLY_MS } from "./chat/recorded";
import { useChatEditor } from "./chat/useChatEditor";
import { DEMO_RECENTS, demoDesign } from "./demo/frame";
import type { Design } from "./design";
import { isDemo, type DesignerHost, type DesignerUser } from "./host";
import { Sidebar, MobileHeader, TabBar, TopBar } from "./layout/Chrome";
import { DockComposer } from "./layout/Composer";
import { DesignerPanel } from "./layout/DesignerPanel";
import { usePhoneLayout } from "./layout/usePhoneLayout";
import { VersionActions } from "./layout/VersionActions";
import { VersionStrip } from "./layout/VersionStrip";
import { ViewArea } from "./layout/ViewArea";
import { canSend, currentVersion, designerReducer, hookState, initialUiState } from "./state";
import { useDesignerTestHook } from "./test-hook";
import { useVersions, versionsStatusText } from "./versions/useVersions";

/** How long a recorded Demo mode reply takes (the prototype's 700 ms; `RecordedChatClient`). */
export const DEMO_REPLY_MS = RECORDED_REPLY_MS;

export interface DesignerProps {
  /** Storage, user and providers from the host (the shell or the website). */
  host: DesignerHost;
  /**
   * The design to open. Default: the sample palletizer frame (Demo mode), which the Designer shows
   * while the host has no saved model (A). A version's `model` is what the 3D view draws: the
   * sample frame built in code, or a GLB (D08 loads the host's saved versions).
   */
  design?: Design;
  /**
   * The host's model id the versions are saved under and loaded from (D08). Default: the design's
   * id ("palletizer-frame" for the sample).
   */
  modelId?: string;
}

/**
 * The 3D designer (P08): sidebar and top bar, the 3D view with its version strip, and the
 * designer panel with the Chat / Parts / Details tabs. Under 760 px the phone layout: a back bar,
 * the view on top, then the strip and the panel, and the composer in a bottom dock.
 */
export function Designer({ host, design, modelId }: DesignerProps) {
  const [ui, dispatch] = useReducer(designerReducer, design, (d) => initialUiState(d ?? demoDesign()));
  // undefined until the host answers, so the sidebar does not flash "Not signed in".
  const [user, setUser] = useState<DesignerUser | null | undefined>(undefined);
  const [canvas, setCanvas] = useState<{ width: number; height: number } | null>(null);
  const phone = usePhoneLayout();
  const demo = isDemo(host);
  useDesignerTestHook(hookState(ui, { phone, canvas }));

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

  // D07: the host's chat client answers each message; mesh jobs add versions when done.
  const chat = useChatEditor(host, ui, dispatch);
  // D08: saved versions back into the strip on start; Save and Download.
  const versions = useVersions(host, modelId ?? ui.design.id, ui, dispatch);

  const onSize = useCallback((size: { width: number; height: number }) => {
    setCanvas((old) => (old && old.width === size.width && old.height === size.height ? old : size));
  }, []);

  const onCamera = useCallback((angles: { yaw: number; pitch: number }, orbited: boolean) => {
    dispatch({ type: "camera", yaw: angles.yaw, pitch: angles.pitch, orbited });
  }, []);
  const onPick = useCallback((part: string | null) => dispatch({ type: "pick", name: part }), []);

  const send = (text: string): boolean => {
    if (!canSend(ui, text)) return false;
    dispatch({ type: "send", text });
    return true;
  };

  const version = currentVersion(ui);
  const name = ui.design.name;
  const partName = ui.selected ? ui.selected.toLowerCase() : null;

  return (
    <div className="p8-designer de-shell" data-designer="root">
      <Sidebar user={user} recents={DEMO_RECENTS} />
      <main className="de-shell-main">
        <TopBar
          trail={`Design / 3D designer / ${name}`}
          demo={demo}
          actions={
            <VersionActions
              busy={versions.status.kind === "busy"}
              disabled={!version?.model}
              saveDisabled={versions.loading}
              status={versionsStatusText(versions.status, version, versions.loading)}
              error={versions.status.kind === "error" && (versions.status.task === "load" || versions.status.versionId === version?.id)}
              onSave={versions.save}
              onDownload={versions.download}
            />
          }
        />
        <MobileHeader project={ui.design.project} demo={demo} />
        <div className="p8">
          <div className="p8-stage">
            <ViewArea
              subject={name.toLowerCase()}
              modelKey={version?.id ?? ""}
              model={version?.model}
              hidden={ui.hidden}
              selected={ui.selected}
              view={ui.view}
              display={ui.display}
              camera={ui.camera}
              onView={(view) => dispatch({ type: "view", view })}
              onDisplay={(display) => dispatch({ type: "display", display })}
              onCamera={onCamera}
              onPick={onPick}
              onSize={onSize}
            />
            <VersionStrip versions={ui.design.versions} currentId={version?.id ?? ""} onPick={(id) => dispatch({ type: "version", id })} />
          </div>
          {version ? (
            <DesignerPanel
              design={ui.design}
              version={version}
              tab={ui.tab}
              selected={ui.selected}
              hidden={ui.hidden}
              onTab={(tab) => dispatch({ type: "tab", tab })}
              onSelect={(part) => dispatch({ type: "select", name: part })}
              onToggleHidden={(part) => dispatch({ type: "toggleHidden", name: part })}
              onSend={send}
              chat={{
                busy: ui.busy,
                error: ui.failed?.error ?? null,
                jobs: ui.jobs,
                meshProvider: host.getMeshProvider(),
                onJobSettled: chat.onJobSettled,
                onRetry: () => dispatch({ type: "retry" }),
                onDismiss: () => dispatch({ type: "dismissError" }),
              }}
            />
          ) : null}
        </div>
      </main>
      <div className="p8-dock">
        <DockComposer partName={partName} onSend={send} />
        <TabBar />
      </div>
    </div>
  );
}
