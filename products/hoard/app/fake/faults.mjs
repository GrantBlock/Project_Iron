// Faults the tests arm through /__fake/fail, /__fake/drop and /__fake/respond. `match` is "METHOD /api/v1/path"
// (`*` = one path segment, no query); omitted = any /api/v1 request. Each fault answers `times` requests (default 1);
// the first armed fault that matches wins.

const compileMatch = (match) => {
  if (!match) return () => true;
  const [method, path] = String(match).trim().split(/\s+/, 2);
  const re = new RegExp(
    "^" + (path ?? "").split("/").map((s) => (s === "*" ? "[^/]+" : s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"))).join("/") + "$",
  );
  return (m, p) => m === method.toUpperCase() && re.test(p);
};

/** @param {any} state @param {{ type: "fail" | "drop" | "respond" } & Record<string, unknown>} fault */
export function armFault(state, fault) {
  const times = Number.isInteger(fault.times) && fault.times > 0 ? fault.times : 1;
  state.rt.faults.push({ ...fault, times, test: compileMatch(fault.match) });
}

/** Take (and count down) the first fault matching this request, or null. */
export function takeFault(state, method, pathname) {
  const list = state.rt.faults;
  const i = list.findIndex((f) => f.times > 0 && f.test(method, pathname));
  if (i < 0) return null;
  const f = list[i];
  f.times -= 1;
  if (f.times <= 0) list.splice(i, 1);
  return f;
}

export const failCode = (status) => (status === 401 ? "unauthorized" : status === 403 ? "forbidden" : "forced_error");
