# R2-4 contract: demo flavour gets its own user-data folder (T12, ISSUES 26, Grant 2026-12-14)

Written by Lydia (Tester, Team A). Tests: `src/native/demo-folder.test.ts` (fail until Hrongar builds). Existing T10 tests in `src/native/demo.test.ts` stay green.

## Config
- `electron-builder.demo.cjs`: `productName: "Jolt Demo"` and its own `appId` (proposed `com.blockconcepts.jolt.demo`; the test only needs: different from the real one, valid characters, contains "demo"). Everything else as T10 (`extraMetadata: { joltDemo: true }` exactly, fakes kept, `...-offline-demo.exe`).
- `package.json` `build` unchanged: `appId com.blockconcepts.jolt`, `productName Jolt`.

## Pure function (src/native/demo.ts, re-exported from src/native/index.ts)
```ts
export function userDataName(o: {
  packaged: boolean;
  joltDemo: unknown;
  argv: readonly string[];
  env: Record<string, string | undefined>;
}): "Jolt Demo" | "Jolt";
```
- "Jolt Demo" iff `packaged === true` AND `joltDemo === true` (exactly). Otherwise "Jolt".
- `argv` and `env` are accepted for symmetry with `demoEnabled` but do NOT change the answer: the installed demo flavour uses its own folder even when launched without `--jolt-demo`, so it can never touch the real app's settings, cache or tokens.
- Unpackaged: always "Jolt".
- Plain name: non-empty, no `/` or `\`.

## Wiring (electron/main.cjs)
- `const name = native.userDataName({ packaged: app.isPackaged, joltDemo: readJoltDemo(), argv: process.argv, env: process.env });` (readJoltDemo() already exists, returns undefined unpackaged).
- `app.setPath("userData", path.join(app.getPath("appData"), name));` at module top level, after `demo`/`readJoltDemo` exist and BEFORE `app.whenReady`, `native.createSettings`, `native.createExplorerStore`, any `app.getPath("userData")`, single-instance lock or session use.
- Result: demo `%APPDATA%\Jolt Demo`, real `%APPDATA%\Jolt`.
- Linux check (RUN2 R2-4, once, output deleted): unpacked demo build writes settings.json under a `Jolt Demo` folder.
