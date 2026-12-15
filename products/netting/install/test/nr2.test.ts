// SPDX-License-Identifier: AGPL-3.0-only
// NR2 (RUN2): the host units hand the speech service its `ai` token; core can write it. Static checks on the shipped files
// (no real systemd in the cloud; host check in TESTER-NOTES). See tickets/NR2.md.
import { describe, it, expect } from "vitest";
import { parseIni, read } from "./helpers";

const unit = (n: string) => parseIni(read("host/systemd", n));
const words = (u: ReturnType<typeof unit>, sec: string, key: string) => (u[sec]?.[key] ?? []).join(" ").split(/\s+/).filter(Boolean);

describe("NR2 units", () => {
  it("netting-speech loads the token as a credential from the secret store", () => {
    expect(unit("netting-speech.service").Service?.LoadCredential).toContain("speech-ai.token:/etc/netting/secrets/speech-ai.token");
  });
  it("netting-speech names core's loopback URL and carries no token text", () => {
    const u = unit("netting-speech.service");
    const env = (u.Service?.Environment ?? []).join("\n").replace(/"/g, "");
    expect(env).toMatch(/NETTING_CORE_URL=http:\/\/127\.0\.0\.1:\d+(\s|$)/);
    expect(read("host/systemd/netting-speech.service").replace(/speech-ai\.token/g, "")).not.toMatch(/nt_[A-Za-z0-9_-]{20,}|NETTING_CORE_TOKEN|TOKEN=/);
  });
  it("the NETTING_CORE_URL port is a port core binds on loopback", () => {
    const env = (unit("netting-speech.service").Service?.Environment ?? []).join("\n").replace(/"/g, "");
    const port = /NETTING_CORE_URL=http:\/\/127\.0\.0\.1:(\d+)/.exec(env)?.[1];
    const exec = (unit("netting-core.service").Service?.ExecStart ?? []).join(" ");
    expect(exec).toContain(`--bind 127.0.0.1:${port}`);
  });
  it("netting-core can write the token: /etc/netting/secrets is in ReadWritePaths (ProtectSystem=strict)", () => {
    const u = unit("netting-core.service");
    expect(words(u, "Service", "ReadWritePaths")).toContain("/etc/netting/secrets");
    expect(words(u, "Service", "ReadWritePaths")).toContain("/srv/netting");
  });
  it("core is told where the token goes only through the default or a non-secret path variable", () => {
    const u = read("host/systemd/netting-core.service");
    expect(u).not.toMatch(/NETTING_SPEECH_TOKEN_PATH=(?!\/etc\/netting\/secrets\/speech-ai\.token)/);
    expect(u).not.toMatch(/NETTING_SPEECH_URL=(?!http:\/\/127\.0\.0\.1)/);
  });
  it("the unit order still has core before speech", () => {
    const s = unit("netting-speech.service");
    expect(words(s, "Unit", "After")).toContain("netting-core.service");
  });
});

describe("NR2 postinst", () => {
  const post = read("host/debian/postinst");
  it("/etc/netting/secrets is owned by the netting user (core writes the token there), mode 0700", () => {
    expect(post).toMatch(/install\s+-d[^\n]*-o\s+netting[^\n]*-g\s+netting[^\n]*-m\s*0?700[^\n]*\/etc\/netting\/secrets|install\s+-d[^\n]*-m\s*0?700[^\n]*-o\s+netting[^\n]*\/etc\/netting\/secrets/);
  });
  it("postinst never creates or writes the speech token itself (core does, at setup)", () => {
    expect(post).not.toMatch(/speech-ai\.token/);
  });
});
