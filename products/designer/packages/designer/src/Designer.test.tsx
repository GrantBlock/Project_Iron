import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { Designer } from "./Designer";
import { isDemo, type DesignerHost, type MeshProvider } from "./host";

/** A mesh provider stub: only name and demo matter here (D06 tests the real ones). */
const meshStub = (demo: boolean): MeshProvider => ({
  name: demo ? "fake" : "meshy",
  demo,
  generate: async () => "task",
  refine: async () => "task",
  status: async (id) => ({ id, state: "pending", progress: 0 }),
  downloadGlb: async () => new Uint8Array(),
});

function fakeHost(options: { demo?: boolean; user?: string | null } = {}): DesignerHost {
  const demo = options.demo ?? true;
  const user = options.user === undefined ? "Test user" : options.user;
  return {
    saveModel: async (input) => ({ id: "v1", modelId: input.modelId, label: input.label, createdAt: "2026-12-10T00:00:00.000Z" }),
    loadModel: async () => null,
    listVersions: async () => [],
    currentUser: async () => (user === null ? null : { id: "u1", name: user }),
    getMeshProvider: () => meshStub(demo),
    getChatClient: () => ({ name: demo ? "recorded" : "claude", demo }),
  };
}

afterEach(cleanup);

describe("Designer", () => {
  it("renders the P08 placeholder page with its title", () => {
    render(<Designer host={fakeHost()} />);
    expect(screen.getByRole("heading", { level: 1, name: "3D designer" })).toBeTruthy();
    expect(screen.getByText("Design / 3D designer")).toBeTruthy();
  });

  it("shows the Demo mode note when a provider is the demo one", () => {
    render(<Designer host={fakeHost({ demo: true })} />);
    expect(screen.getByText("Demo mode")).toBeTruthy();
  });

  it("hides the Demo mode note when both providers are real", () => {
    render(<Designer host={fakeHost({ demo: false })} />);
    expect(screen.queryByText("Demo mode")).toBeNull();
  });

  it("shows the host's current user", async () => {
    render(<Designer host={fakeHost({ user: "Local user" })} />);
    expect(await screen.findByText("Signed in as Local user")).toBeTruthy();
  });

  it("shows no user line when nobody is signed in", async () => {
    const host = fakeHost({ user: null });
    let asked = false;
    const currentUser = host.currentUser;
    host.currentUser = async () => {
      asked = true;
      return currentUser();
    };
    render(<Designer host={host} />);
    await waitFor(() => expect(asked).toBe(true));
    expect(screen.queryByText(/Signed in as/)).toBeNull();
  });
});

describe("isDemo", () => {
  it("is true when either provider is the demo one", () => {
    const host = fakeHost({ demo: false });
    expect(isDemo(host)).toBe(false);
    expect(isDemo({ ...host, getChatClient: () => ({ name: "recorded", demo: true }) })).toBe(true);
    expect(isDemo({ ...host, getMeshProvider: () => meshStub(true) })).toBe(true);
  });
});
