// SPDX-License-Identifier: AGPL-3.0-only
import { createServer, type Server } from "node:http";
import { REF_CONTROL_PORT } from "./targets-t4";

// T4 (Lydia): control server of the reference harness (started by reference/global-setup.ts for the app project):
//   POST /core/online {deviceId, online}  -> the fake core's setOnline(deviceId, online); {ok:true}
// Test-only, 127.0.0.1.
export async function startRefControl(core: { setOnline(deviceId: string, online: boolean): void | Promise<void> }): Promise<() => Promise<void>> {
  const server: Server = createServer((req, res) => {
    const answer = (code: number, body: unknown) => {
      res.writeHead(code, { "content-type": "application/json" });
      res.end(JSON.stringify(body));
    };
    const run = async () => {
      if (req.method === "POST" && req.url === "/core/online") {
        const chunks: Buffer[] = [];
        for await (const chunk of req) chunks.push(chunk as Buffer);
        const body = JSON.parse(Buffer.concat(chunks).toString("utf8")) as { deviceId: string; online: boolean };
        await core.setOnline(body.deviceId, body.online);
        return answer(200, { ok: true });
      }
      answer(404, { ok: false });
    };
    run().catch((e) => answer(500, { ok: false, error: e instanceof Error ? e.message : String(e) }));
  });
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(REF_CONTROL_PORT, "127.0.0.1", resolve);
  });
  return () => new Promise<void>((r) => server.close(() => r()));
}
