"use client";

/**
 * Versions through the host (D08): loads the saved versions into the strip on start, saves the
 * current version (`host.saveModel`, GLB) and downloads it as GLB or STL. What is in flight and the
 * last error are kept here; which versions are saved is in the design (`DesignVersion.saved`).
 */
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type Dispatch } from "react";
import type { DesignVersion } from "../design";
import type { DesignerHost } from "../host";
import type { DesignerAction, DesignerUiState } from "../state";
import { currentVersion } from "../state";
import { downloadBytes, downloadFileName, EXPORT_TYPES, exportGlb, exportStl, type ExportFormat } from "./export";
import { latestPerLabel, savedVersion } from "./saved";

export type VersionsTask = "save" | ExportFormat;

export type VersionsStatus =
  | { kind: "idle" }
  | { kind: "busy"; task: VersionsTask; versionId: string }
  | { kind: "error"; task: VersionsTask | "load"; versionId: string | null; message: string };

export interface Versions {
  status: VersionsStatus;
  /** True while saved versions are being loaded on start. */
  loading: boolean;
  save(): void;
  download(format: ExportFormat): void;
}

const messageOf = (e: unknown) => (e instanceof Error && e.message ? e.message : "Unknown error");

/** The line the top bar shows for `status` and the current version (empty: nothing to say). */
export function versionsStatusText(status: VersionsStatus, version: DesignVersion | undefined, loading: boolean): string {
  if (status.kind === "busy") {
    if (status.task === "save") return "Saving…";
    return `Preparing ${status.task.toUpperCase()}…`;
  }
  if (status.kind === "error") {
    if (status.task === "load") return "Could not load saved versions";
    if (status.versionId === version?.id) return status.task === "save" ? `Could not save: ${status.message}` : `Could not download: ${status.message}`;
  }
  if (loading) return "Loading saved versions…";
  return version?.saved ? "Saved" : "";
}

export function useVersions(host: DesignerHost, modelId: string, ui: DesignerUiState, dispatch: Dispatch<DesignerAction>): Versions {
  const [status, setStatus] = useState<VersionsStatus>({ kind: "idle" });
  const [loading, setLoading] = useState(true);
  const latest = useRef(ui);
  // Save waits until the saved versions are in: a save before then could be replaced by an older
  // copy of the same version when the load lands.
  const loadingRef = useRef(true);
  useLayoutEffect(() => {
    latest.current = ui;
    loadingRef.current = loading;
  });
  const busy = useRef(false);

  // On start: the host's saved versions, the latest save of each label (the sample design stays
  // when nothing is saved). A version that fails to load is left out; the others still come.
  useEffect(() => {
    let live = true;
    setLoading(true);
    (async () => {
      const listed = latestPerLabel(await host.listVersions(modelId));
      const loaded = await Promise.allSettled(listed.map((v) => host.loadModel(modelId, v.id)));
      const versions: DesignVersion[] = [];
      let failed = 0;
      for (const r of loaded) {
        try {
          if (r.status === "rejected") throw r.reason;
          if (r.value) versions.push(savedVersion(r.value));
        } catch (e) {
          failed += 1;
          console.warn("[designer] a saved version could not be loaded:", e);
        }
      }
      if (!live) return;
      if (versions.length) dispatch({ type: "savedLoaded", versions });
      if (failed) setStatus({ kind: "error", task: "load", versionId: null, message: `${failed} saved version(s) could not be loaded` });
    })()
      .catch((e) => {
        console.warn("[designer] saved versions could not be listed:", e);
        if (live) setStatus({ kind: "error", task: "load", versionId: null, message: messageOf(e) });
      })
      .finally(() => {
        if (live) setLoading(false);
      });
    return () => {
      live = false;
    };
  }, [host, modelId, dispatch]);

  const run = useCallback(async (task: VersionsTask, work: (version: DesignVersion, s: DesignerUiState) => Promise<void>) => {
    const s = latest.current;
    const version = currentVersion(s);
    if (!version || busy.current) return;
    busy.current = true;
    setStatus({ kind: "busy", task, versionId: version.id });
    try {
      await work(version, s);
      setStatus({ kind: "idle" });
    } catch (e) {
      console.warn(`[designer] ${task} failed:`, e);
      setStatus({ kind: "error", task, versionId: version.id, message: messageOf(e) });
    } finally {
      busy.current = false;
    }
  }, []);

  const save = useCallback(() => {
    if (loadingRef.current) return;
    void run("save", async (version, s) => {
      // Every part is saved (the parts hidden in the view too): the saved version is the whole model.
      const glb = await exportGlb(version, { designName: s.design.name });
      const saved = await host.saveModel({ modelId, label: version.name, glb });
      dispatch({ type: "saved", versionId: version.id, saved: { id: saved.id, createdAt: saved.createdAt } });
    });
  }, [run, host, modelId, dispatch]);

  const download = useCallback(
    (format: ExportFormat) => {
      void run(format, async (version, s) => {
        // What is on view: the parts hidden with the eye are left out.
        const options = { hidden: s.hidden, designName: s.design.name };
        const bytes = format === "glb" ? await exportGlb(version, options) : await exportStl(version, options);
        downloadBytes(bytes, downloadFileName(s.design.name, version.name, format), EXPORT_TYPES[format]);
      });
    },
    [run],
  );

  return { status, loading, save, download };
}
