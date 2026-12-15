// The viewer's React side with the Three.js engine mocked (jsdom has no WebGL): the canvas it
// makes, what it tells the engine, what it reports back, and that it disposes on unmount.
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { createRef } from "react";
import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from "vitest";
import { fakeHost } from "../../test/fake-host";
import { Designer } from "../Designer";
import type { Viewer, ViewerOptions } from "./engine";
import type { ViewerModel } from "./model";
import { ModelView, type ModelViewHandle, type ModelViewProps } from "./ModelView";

type MockViewer = { [K in keyof Viewer]: Mock<Viewer[K]> };

const engine = vi.hoisted(() => ({
  available: true,
  fail: false,
  viewers: [] as { viewer: MockViewer; options: ViewerOptions; canvas: HTMLCanvasElement }[],
}));

vi.mock("./engine", () => ({
  webglAvailable: () => engine.available,
  createViewer: (canvas: HTMLCanvasElement, options: ViewerOptions) => {
    if (engine.fail) throw new Error("Error creating WebGL context.");
    const viewer: MockViewer = {
      setModel: vi.fn(),
      setHidden: vi.fn(),
      setSelected: vi.fn(),
      setDisplay: vi.fn(),
      goToView: vi.fn(),
      fit: vi.fn(),
      resize: vi.fn(),
      angles: vi.fn(() => ({ yaw: -35, pitch: 24 })),
      dispose: vi.fn(),
    };
    engine.viewers.push({ viewer, options, canvas });
    return viewer;
  },
}));

beforeEach(() => {
  engine.available = true;
  engine.fail = false;
  engine.viewers = [];
  vi.spyOn(console, "warn").mockImplementation(() => {});
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const props = (over: Partial<ModelViewProps> = {}): ModelViewProps => ({
  label: "3D model of the palletizer frame. Drag to rotate, scroll to zoom, arrow keys to orbit.",
  modelKey: "original",
  model: { kind: "frame", length: 2400, width: 800, rollers: 14 },
  hidden: [],
  selected: null,
  display: "shaded",
  onCamera: vi.fn(),
  onPick: vi.fn(),
  onSize: vi.fn(),
  ...over,
});

describe("ModelView", () => {
  it("makes a focusable, labelled canvas and a viewer with the model on it", () => {
    render(<ModelView {...props()} />);
    const canvas = screen.getByRole("img", { name: /^3D model of the palletizer frame/ });
    expect(canvas.tagName).toBe("CANVAS");
    expect(canvas.getAttribute("tabindex")).toBe("0");
    expect(canvas.parentElement?.dataset.state).toBe("ready");
    expect(engine.viewers).toHaveLength(1);
    const { viewer } = engine.viewers[0];
    expect(engine.viewers[0].canvas).toBe(canvas);
    const model = viewer.setModel.mock.calls[0][0] as ViewerModel;
    expect([...model.parts.keys()]).toEqual(["Frame", "Roller bed", "Guard rails", "Gearbox", "Drive motor", "Control box"]);
    expect(viewer.setDisplay).toHaveBeenCalledWith("shaded");
    expect(viewer.setHidden).toHaveBeenCalledWith([]);
    expect(viewer.setSelected).toHaveBeenCalledWith(null);
    expect(viewer.resize).toHaveBeenCalled();
  });

  it("passes selection, hidden parts, display and a new version on to the viewer", () => {
    const { rerender } = render(<ModelView {...props()} />);
    const { viewer } = engine.viewers[0];
    rerender(<ModelView {...props({ selected: "Gearbox", hidden: ["Guard rails", "Frame"], display: "wire" })} />);
    expect(viewer.setSelected).toHaveBeenLastCalledWith("Gearbox");
    expect(viewer.setHidden).toHaveBeenLastCalledWith(["Guard rails", "Frame"]);
    expect(viewer.setDisplay).toHaveBeenLastCalledWith("wire");
    expect(viewer.setModel).toHaveBeenCalledTimes(1);
    rerender(<ModelView {...props({ modelKey: "alternative-b", model: { kind: "frame", length: 3000, width: 800, rollers: 18 } })} />);
    expect(viewer.setModel).toHaveBeenCalledTimes(2);
    expect((viewer.setModel.mock.calls[1][0] as ViewerModel).partList[1]).toEqual({ name: "Roller bed", bodies: 18 });
    rerender(<ModelView {...props({ modelKey: "none", model: undefined })} />);
    expect(viewer.setModel).toHaveBeenLastCalledWith(null);
  });

  it("a GLB that fails to load clears the view (the old version's model is not left on show)", async () => {
    const onModelError = vi.fn();
    const { rerender } = render(<ModelView {...props()} />);
    const { viewer } = engine.viewers[0];
    expect(viewer.setModel).toHaveBeenCalledTimes(1);
    rerender(<ModelView {...props({ modelKey: "broken", model: { kind: "glb", glb: new Uint8Array([1, 2, 3]) }, onModelError })} />);
    await vi.waitFor(() => expect(onModelError).toHaveBeenCalledTimes(1));
    expect(viewer.setModel).toHaveBeenLastCalledWith(null);
    expect(viewer.setModel.mock.invocationCallOrder.at(-1)!).toBeLessThan(onModelError.mock.invocationCallOrder[0]);
  });

  it("turns the camera and fits through its handle", () => {
    const ref = createRef<ModelViewHandle>();
    render(<ModelView ref={ref} {...props()} />);
    ref.current!.goToView("top");
    ref.current!.fit();
    expect(engine.viewers[0].viewer.goToView).toHaveBeenCalledWith("top");
    expect(engine.viewers[0].viewer.fit).toHaveBeenCalled();
  });

  it("reports the viewer's camera and picks to the latest callbacks", () => {
    const first = props();
    const { rerender } = render(<ModelView {...first} />);
    const onCamera = vi.fn();
    const onPick = vi.fn();
    rerender(<ModelView {...props({ onCamera, onPick })} />);
    engine.viewers[0].options.onCamera({ yaw: 10, pitch: 20 }, true);
    engine.viewers[0].options.onPick("Frame");
    expect(onCamera).toHaveBeenCalledWith({ yaw: 10, pitch: 20 }, true);
    expect(onPick).toHaveBeenCalledWith("Frame");
    expect(first.onCamera).not.toHaveBeenCalled();
  });

  it("disposes the viewer and removes its canvas on unmount", () => {
    const { unmount, container } = render(<ModelView {...props()} />);
    const { viewer } = engine.viewers[0];
    unmount();
    expect(viewer.dispose).toHaveBeenCalledTimes(1);
    expect(container.querySelector("canvas")).toBeNull();
  });

  it("makes a fresh canvas for each mount (a disposed context is never reused)", () => {
    const { unmount } = render(<ModelView {...props()} />);
    unmount();
    render(<ModelView {...props()} />);
    expect(engine.viewers).toHaveLength(2);
    expect(engine.viewers[1].canvas).not.toBe(engine.viewers[0].canvas);
  });

  it("without WebGL keeps the labelled canvas, draws nothing and does not throw", () => {
    engine.fail = true;
    render(<ModelView {...props({ selected: "Frame", display: "wire" })} />);
    const canvas = screen.getByRole("img", { name: /^3D model/ });
    expect(canvas.parentElement?.dataset.state).toBe("unavailable");
    expect(canvas.title).toMatch(/not available/);
    engine.available = false;
    cleanup();
    render(<ModelView {...props()} />);
    expect(screen.getByRole("img", { name: /^3D model/ }).parentElement?.dataset.state).toBe("unavailable");
  });
});

describe("Designer with the viewer", () => {
  const state = () => window.__designer!.state();

  it("a click on a part selects it, again clears it; empty space clears it", () => {
    render(<Designer host={fakeHost()} />);
    const { options } = engine.viewers[0];
    act(() => options.onPick("Gearbox"));
    expect(state().selected).toBe("Gearbox");
    expect(state().details.title).toBe("Gearbox");
    act(() => options.onPick("Gearbox"));
    expect(state().selected).toBeNull();
    act(() => options.onPick("Frame"));
    act(() => options.onPick(null));
    expect(state().selected).toBeNull();
  });

  it("reports the viewer's camera; orbiting un-presses the view button", () => {
    render(<Designer host={fakeHost()} />);
    const { options } = engine.viewers[0];
    act(() => options.onCamera({ yaw: -30, pitch: 24 }, false));
    expect(state()).toMatchObject({ view: "iso", camera: { yaw: -30, pitch: 24 } });
    expect(screen.getByText(/Yaw -30° Pitch 24°/)).toBeTruthy();
    act(() => options.onCamera({ yaw: -20, pitch: 30 }, true));
    expect(state()).toMatchObject({ view: null, camera: { yaw: -20, pitch: 30 } });
    const views = within(screen.getByRole("group", { name: "Standard views" }));
    for (const n of ["Iso", "Front", "Top", "Right"]) expect(views.getByRole("button", { name: n }).getAttribute("aria-pressed")).toBe("false");
  });

  it("view buttons and Fit drive the viewer's camera", () => {
    render(<Designer host={fakeHost()} />);
    const { viewer } = engine.viewers[0];
    fireEvent.click(within(screen.getByRole("group", { name: "Standard views" })).getByRole("button", { name: "Right" }));
    expect(viewer.goToView).toHaveBeenCalledWith("right");
    expect(state().view).toBe("right");
    fireEvent.click(screen.getByRole("button", { name: "Fit to view" }));
    expect(viewer.fit).toHaveBeenCalled();
  });

  it("hidden parts and the selection reach the viewer; a version switch shows its model", () => {
    render(<Designer host={fakeHost()} />);
    const { viewer } = engine.viewers[0];
    fireEvent.click(within(screen.getByRole("group", { name: "Panel" })).getByRole("button", { name: "Parts" }));
    fireEvent.click(screen.getByRole("button", { name: "Hide Guard rails" }));
    expect(viewer.setHidden).toHaveBeenLastCalledWith(["Guard rails"]);
    fireEvent.click(within(screen.getByRole("group", { name: "Versions" })).getByRole("button", { name: /^Alternative B/ }));
    expect((viewer.setModel.mock.calls.at(-1)![0] as ViewerModel).partList[1]).toEqual({ name: "Roller bed", bodies: 18 });
  });
});
