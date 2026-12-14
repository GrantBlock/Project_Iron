import { expect, test } from "@playwright/test";

// H1: the fake Netting server answers /api/v1/health with the ticket's fields.
test("fake GET /api/v1/health returns { ok, version, uptimeS, diskFreeBytes, relay, path: 'direct' }", async ({ request }) => {
  const res = await request.get("/api/v1/health");
  expect(res.status()).toBe(200);
  expect(res.headers()["content-type"]).toContain("application/json");
  const b = await res.json();
  expect(b.ok).toBe(true);
  expect(typeof b.version).toBe("string");
  expect(typeof b.uptimeS).toBe("number");
  expect(b.uptimeS).toBeGreaterThanOrEqual(0);
  expect(typeof b.diskFreeBytes).toBe("number");
  expect(b.diskFreeBytes).toBeGreaterThan(0);
  expect(b).toHaveProperty("relay");
  expect(b.path).toBe("direct");
});
