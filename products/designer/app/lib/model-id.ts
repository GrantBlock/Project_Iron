// The page's `?model=` parameter (D08): which model of the local store the Designer saves versions
// under and loads them from. The store's own id rule (lib/local-store.ts); anything else, or none,
// is ignored and the design's own id is used.
const MODEL_ID = /^[A-Za-z0-9_-]{1,64}$/;

export function modelIdParam(value: string | string[] | undefined): string | undefined {
  return typeof value === "string" && MODEL_ID.test(value) ? value : undefined;
}
