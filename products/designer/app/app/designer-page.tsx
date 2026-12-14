"use client";

import { Designer } from "@iron/designer";
import { useMemo } from "react";
import { createLocalHost } from "../lib/local-host";
import type { DemoFlags } from "../lib/server-config";

/**
 * Renders the package's Designer with the shell's local DesignerHost. `modelId` (D08, from
 * `?model=`): the local store's model the versions are saved under; default the design's id.
 */
export function DesignerPage({ meshDemo, chatDemo, modelId }: DemoFlags & { modelId?: string }) {
  const host = useMemo(() => createLocalHost({ meshDemo, chatDemo }), [meshDemo, chatDemo]);
  return <Designer host={host} modelId={modelId} />;
}
