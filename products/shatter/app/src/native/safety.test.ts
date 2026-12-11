// @vitest-environment node
// T4 acceptance (Lydia, written before the code): the safety filter's first version (SPEC "Rules for every task":
// a clip that looks like a password, key or token is masked and is never synced or pinned). T4 runs it on every
// Collide `.md` before it is sent, and the host runs it on every markdown clip it is given; T5 extends it.
//
// What the app must provide:
//   `src/native/safety.ts` (no Node or Electron imports: the renderer may use it too)
//     classify(text: string): { flagged: boolean; reasons: string[]; masked: string }
//       flagged  true when the text holds a secret-looking value; reasons is then non-empty, each one of
//                "private-key" (a PEM "-----BEGIN ... PRIVATE KEY-----" block), "api-token" (e.g. an "sk-" key of
//                20+ characters, a GitHub "ghp_" token, an AWS "AKIA" access key id), "password" (an assignment
//                such as "password: <value>" / "password=<value>")
//       masked   the text with every secret value replaced (the secret's characters never appear in it); the rest
//                of the text is kept. For text that is not flagged, masked === text and reasons is [].
//     Ordinary Markdown (also prose that only mentions the word "password" or "key") is not flagged.
//
// Secret-looking strings are built at run time here, so the public repository never holds one.
import { describe, expect, it } from "vitest";
import { classify } from "./safety";

const rnd = (n: number, alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789") =>
  Array.from({ length: n }, (_, i) => alphabet[(i * 7 + 3) % alphabet.length]).join("");
const pem = (label: string) => {
  const body = Array.from({ length: 6 }, (_, i) => rnd(64).slice(i) + rnd(i)).join("\n");
  return { body, text: ["-----BEGIN " + label + "-----", body, "-----END " + label + "-----"].join("\n") };
};
const skToken = "sk-" + "proj-" + rnd(40);
const ghToken = "gh" + "p_" + rnd(36);
const awsId = "AK" + "IA" + rnd(16, "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567");

describe("T4 safety filter: classify(text)", () => {
  it("leaves ordinary Markdown alone", () => {
    for (const text of [
      "# Bracket review\n\n- Fillet radius: 3 mm\n- Hole spacing: 25 mm",
      "Remember to rotate the password every month; the key point is the hole spacing.",
      "Use the `sk-` prefix check from the spec. Keyboard shortcuts: Ctrl+K.",
      "",
    ]) {
      const r = classify(text);
      expect(r, text).toEqual({ flagged: false, reasons: [], masked: text });
    }
  });

  for (const label of ["PRIVATE KEY", "RSA PRIVATE KEY", "OPENSSH PRIVATE KEY", "EC PRIVATE KEY"]) {
    it(`flags and masks a PEM ${label}`, () => {
      const k = pem(label);
      const text = `# Server notes\n\nThe deploy key:\n\n${k.text}\n\nDone.`;
      const r = classify(text);
      expect(r.flagged).toBe(true);
      expect(r.reasons).toContain("private-key");
      for (const line of k.body.split("\n")) expect(r.masked).not.toContain(line);
      expect(r.masked).toContain("# Server notes");
      expect(r.masked).toContain("Done.");
    });
  }

  for (const [name, token] of [
    ["an sk- API key", skToken],
    ["a GitHub token", ghToken],
    ["an AWS access key id", awsId],
  ] as const) {
    it(`flags and masks ${name}`, () => {
      const text = `Use this one:\n\nKEY=${token}\n\nthen restart.`;
      const r = classify(text);
      expect(r.flagged).toBe(true);
      expect(r.reasons).toContain("api-token");
      expect(r.masked).not.toContain(token);
      expect(r.masked).not.toContain(token.slice(4, 16));
      expect(r.masked).toContain("then restart.");
    });
  }

  it("flags and masks a password assignment", () => {
    const value = "Tr0ub4dor&" + rnd(6);
    for (const text of [`password: ${value}`, `PASSWORD=${value}`, `db password = ${value}`]) {
      const r = classify(text);
      expect(r.flagged, text).toBe(true);
      expect(r.reasons).toContain("password");
      expect(r.masked).not.toContain(value);
    }
  });

  it("names every kind it found, once each", () => {
    const r = classify(`${pem("PRIVATE KEY").text}\n${skToken}\n${ghToken}`);
    expect(r.flagged).toBe(true);
    expect([...r.reasons].sort()).toEqual(["api-token", "private-key"]);
  });
});
