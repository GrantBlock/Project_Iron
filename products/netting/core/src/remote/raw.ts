// SPDX-License-Identifier: AGPL-3.0-only
// Raw HTTP helpers for upgrades handled outside Fastify (NT11 ticketed ws and the ports proxy).
import { STATUS_CODES } from "node:http";
import type { Duplex } from "node:stream";

export function refuseUpgrade(socket: Duplex, status: number): void {
  const body = JSON.stringify({ code: status === 401 ? "unauthorized" : status === 404 ? "not_found" : "error", message: STATUS_CODES[status] ?? "" });
  try {
    socket.end(`HTTP/1.1 ${status} ${STATUS_CODES[status] ?? ""}\r\nContent-Type: application/json\r\nContent-Length: ${Buffer.byteLength(body)}\r\nConnection: close\r\n\r\n${body}`);
  } catch { /* */ }
  setTimeout(() => socket.destroy(), 50).unref();
}
