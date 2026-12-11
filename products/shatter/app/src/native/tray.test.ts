// T1: the tray icon with a fake Tray and Menu.
import path from "node:path";
import { describe, expect, it, vi } from "vitest";
import { createTray, trayIconFile, WINDOW_ICON_FILE, type MenuItemTemplate, type TrayLike } from "./tray";

function fakeTray(icon: string) {
  const t = { icon, toolTip: "", menu: null as unknown, listeners: new Map<string, () => void>() };
  const tray: TrayLike & { state: typeof t } = {
    state: t,
    setToolTip: (text) => void (t.toolTip = text),
    setContextMenu: (menu) => void (t.menu = menu),
    on: (event, listener) => void t.listeners.set(event, listener),
  };
  return tray;
}

describe("tray", () => {
  it("the coloured icon: icon.ico on Windows, icon.png elsewhere; the window uses icon.png", () => {
    expect(trayIconFile("win32")).toBe("icon.ico");
    expect(trayIconFile("linux")).toBe("icon.png");
    expect(trayIconFile("darwin")).toBe("icon.png");
    expect(WINDOW_ICON_FILE).toBe("icon.png");
  });

  it("is made with the icon from electron/icons, tooltip Shatter, a menu to open or quit, and a click that shows the window", () => {
    const showWindow = vi.fn();
    const quit = vi.fn();
    let template: MenuItemTemplate[] = [];
    const made = createTray({
      createTray: fakeTray,
      buildMenu: (t) => {
        template = t;
        return { built: t.length };
      },
      iconsDir: "/app/electron/icons",
      path: path.posix,
      platform: "linux",
      showWindow,
      quit,
    });
    expect(made.icon).toBe("/app/electron/icons/icon.png");
    expect(made.toolTip).toBe("Shatter");
    expect(made.tray.state).toMatchObject({ icon: "/app/electron/icons/icon.png", toolTip: "Shatter", menu: { built: 2 } });
    expect(template.map((i) => i.label)).toEqual(["Open Shatter", "Quit Shatter"]);
    template[0].click();
    made.tray.state.listeners.get("click")!();
    expect(showWindow).toHaveBeenCalledTimes(2);
    template[1].click();
    expect(quit).toHaveBeenCalledOnce();
  });
});
