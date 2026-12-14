// Shared list behaviour (SPEC: lists use cursors and ETag): `{ items, nextCursor }`, `limit` (1..200, default 50),
// `cursor` (opaque to clients; here "o<offset>"), an ETag over the page, and 304 for a matching If-None-Match.
import { etagOf } from "../http.mjs";

export function sendPage({ req, res, url, json }, all) {
  const limit = Math.min(200, Math.max(1, Number.parseInt(url.searchParams.get("limit") ?? "", 10) || 50));
  const cursor = url.searchParams.get("cursor");
  const offset = cursor && /^o\d+$/.test(cursor) ? Number(cursor.slice(1)) : 0;
  const items = all.slice(offset, offset + limit);
  const page = { items, nextCursor: offset + limit < all.length ? `o${offset + limit}` : null };
  const etag = etagOf(page);
  if (req.headers["if-none-match"] === etag) {
    res.writeHead(304, { etag, "cache-control": "no-store" });
    res.end();
    return;
  }
  json(200, page, { etag });
}

/** Strip fake-only fields (e.g. a file's `content`) before a record leaves the server. */
export const publicFile = (file) => {
  const entry = { ...file };
  delete entry.content;
  delete entry.bytes;
  return entry;
};
