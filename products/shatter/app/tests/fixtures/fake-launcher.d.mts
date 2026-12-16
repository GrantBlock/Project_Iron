export interface FakeLauncherApp {
  name: string;
  port: number;
  path?: string;
  web?: boolean;
  note?: string;
  version?: string;
  branch?: string;
  /** HTML the app serves on its own port while running. */
  page?: string;
  buildMs?: number;
}
export interface FakeLauncher {
  requests: { method: string; url: string }[];
  setStatus(name: string, status: string): void;
  listen(port?: number, host?: string): Promise<number>;
  close(): Promise<void>;
}
export function createFakeLauncher(options: { apps: FakeLauncherApp[] }): FakeLauncher;
