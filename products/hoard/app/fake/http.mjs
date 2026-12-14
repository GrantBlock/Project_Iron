// Small HTTP helpers for the fake Netting server (plain Node `http`, no framework).

/** @param {import("node:http").ServerResponse} res @param {number} status @param {unknown} body */
export function sendJson(res, status, body, headers = {}) {
  const text = JSON.stringify(body);
  res.writeHead(status, {
    "content-type": "application/json; charset=utf-8",
    "content-length": Buffer.byteLength(text),
    "cache-control": "no-store",
    ...headers,
  });
  res.end(text);
}

/** A JSON error body, the shape later tasks keep: { error: { code, message } }. */
export const sendError = (res, status, code, message) => sendJson(res, status, { error: { code, message } });

/** Read a request body as JSON (empty body -> undefined). Rejects with a 400-tagged error on bad JSON or > 1 MB. */
export function readJson(req, limit = 1024 * 1024) {
  return new Promise((resolve, reject) => {
    // Only application/json bodies: a browser must preflight those, and the fake sends no CORS headers, so other
    // pages cannot reach /__fake/ with simple requests.
    const hasBody = Number(req.headers["content-length"] ?? 0) > 0 || req.headers["transfer-encoding"] !== undefined;
    if (hasBody && !/^application\/json\b/i.test(req.headers["content-type"] ?? "")) {
      reject(Object.assign(new Error("content-type must be application/json"), { status: 415 }));
      return;
    }
    const chunks = [];
    let size = 0;
    req.on("data", (c) => {
      size += c.length;
      if (size > limit) {
        reject(Object.assign(new Error("body too large"), { status: 413 }));
        req.destroy();
        return;
      }
      chunks.push(c);
    });
    req.on("end", () => {
      const text = Buffer.concat(chunks).toString("utf8");
      if (!text) return resolve(undefined);
      try {
        resolve(JSON.parse(text));
      } catch {
        reject(Object.assign(new Error("invalid JSON"), { status: 400 }));
      }
    });
    req.on("error", reject);
  });
}
