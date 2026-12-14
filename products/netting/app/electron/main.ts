// SPDX-License-Identifier: AGPL-3.0-only
// Electron main process. (A) Electron is not a dependency yet and is not launched in the cloud;
// the import lives inside startElectron() so tests load this module without Electron installed.

export interface MainWindowOptions {
  title: string;
  width: number;
  height: number;
  minWidth: number;
  minHeight: number;
  show: boolean;
  backgroundColor: string;
  webPreferences: { contextIsolation: boolean; nodeIntegration: boolean; sandbox: boolean };
}

export function createMainWindowOptions(): MainWindowOptions {
  return {
    title: "Netting",
    width: 1280,
    height: 800,
    minWidth: 960,
    minHeight: 600,
    show: false,
    backgroundColor: "#000000",
    webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true },
  };
}

export async function startElectron(indexHtml: string): Promise<void> {
  const moduleName = "electron";
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const electron: any = await import(/* @vite-ignore */ moduleName);
  await electron.app.whenReady();
  const win = new electron.BrowserWindow(createMainWindowOptions());
  win.once("ready-to-show", () => win.show());
  await win.loadFile(indexHtml);
}
