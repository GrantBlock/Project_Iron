import type { IconName } from "../components/Icon";

export const TABS = ["home", "jolt", "frag", "ports"] as const;
export type Tab = (typeof TABS)[number];

export const TAB_INFO: Record<Tab, { label: string; icon: IconName }> = {
  home: { label: "Home", icon: "home" },
  jolt: { label: "Jolt", icon: "folder" },
  frag: { label: "Frag", icon: "chat" },
  ports: { label: "Ports", icon: "port" },
};
