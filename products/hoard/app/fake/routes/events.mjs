// GET /api/v1/events — server-sent events with Last-Event-ID (SPEC "Netting core APIs Hoard needs", Events).
// Frames: `id: N`, `event: <type>`, `data: <json>`, blank line. Ids are "1", "2", ... per fake state. A first connect
// gets live events only; a resume replays every event after Last-Event-ID (minus `overlap`, see /__fake/events/config).

const frame = (e) => `id: ${e.id}\nevent: ${e.type}\ndata: ${JSON.stringify(e.data)}\n\n`;

/** Append an event to the log and send it to every open stream. Returns its id. */
export function appendEvent(state, type, data) {
  const rt = state.rt;
  // Ids keep counting even when the log was forgotten (/__fake/events/forget, H6 r1).
  rt.eventSeq = (rt.eventSeq ?? 0) + 1;
  const e = { id: String(rt.eventSeq), type, data };
  rt.events.push(e);
  for (const res of rt.streams) res.write(frame(e));
  return e.id;
}

/** Close every open stream (the client sees the connection end). */
export function closeStreams(state) {
  for (const res of state.rt.streams) res.end();
  state.rt.streams.clear();
}

/** @type {import("../router.mjs").Route[]} */
export const eventRoutes = [
  {
    method: "GET",
    path: "/api/v1/events",
    handle: ({ req, res, state }) => {
      const rt = state.rt;
      res.writeHead(200, { "content-type": "text/event-stream; charset=utf-8", "cache-control": "no-store", connection: "keep-alive" });
      res.write(": connected\n\n"); // flushes the headers
      const last = req.headers["last-event-id"];
      if (last !== undefined && /^\d+$/.test(String(last))) {
        const from = Math.max(0, Number(last) - rt.eventOverlap);
        for (const e of rt.events) if (Number(e.id) > from) res.write(frame(e));
      }
      rt.streams.add(res);
      res.on("close", () => rt.streams.delete(res));
    },
  },
];
