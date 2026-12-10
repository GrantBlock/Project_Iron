"use client";

import { Designer } from "@iron/designer";
import { useMemo } from "react";
import { createLocalHost } from "../lib/local-host";
import type { DemoFlags } from "../lib/server-config";

/** Renders the package's Designer with the shell's local DesignerHost. */
export function DesignerPage({ meshDemo, chatDemo }: DemoFlags) {
  const host = useMemo(() => createLocalHost({ meshDemo, chatDemo }), [meshDemo, chatDemo]);
  return <Designer host={host} />;
}
