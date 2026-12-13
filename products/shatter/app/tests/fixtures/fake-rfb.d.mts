export type RfbEvent =
  | { type: "key"; down: boolean; key: number }
  | { type: "pointer"; mask: number; x: number; y: number }
  | { type: "update-request"; incremental: boolean }
  | { type: "set-pixel-format" }
  | { type: "set-encodings"; encodings: number[] }
  | { type: "cut-text"; length: number };
export interface FakeRfb {
  events: RfbEvent[];
  stats: { connections: number; open: number; closed: number };
  width: number;
  height: number;
  onEvent(fn: (e: RfbEvent) => void): void;
  listen(port?: number, host?: string): Promise<number>;
  close(): Promise<void>;
}
export function createFakeRfb(options?: { width?: number; height?: number }): FakeRfb;
