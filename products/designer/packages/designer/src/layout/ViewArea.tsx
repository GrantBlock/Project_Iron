/**
 * The 3D view area: the view surface, the view tools (standard views, Shaded / Wire, Fit) and the
 * hint. D03 draws an empty surface; D04 puts the Three.js viewer in it.
 */
import { useLayoutEffect, useRef } from "react";
import type { DesignerDisplay, DesignerView } from "../test-hook";
import { Icon } from "./Icon";

const VIEWS: ReadonlyArray<{ id: DesignerView; label: string }> = [
  { id: "iso", label: "Iso" },
  { id: "front", label: "Front" },
  { id: "top", label: "Top" },
  { id: "right", label: "Right" },
];
const DISPLAYS: ReadonlyArray<{ id: DesignerDisplay; label: string }> = [
  { id: "shaded", label: "Shaded" },
  { id: "wire", label: "Wire" },
];

export interface ViewAreaProps {
  /** The design's name, lower case, for the view's label ("3D model of the palletizer frame"). */
  subject: string;
  view: DesignerView | null;
  display: DesignerDisplay;
  camera: { yaw: number; pitch: number };
  onView(view: DesignerView): void;
  onDisplay(display: DesignerDisplay): void;
  /** Called with the view surface's CSS pixel size whenever it changes. */
  onSize(size: { width: number; height: number }): void;
}

export function ViewArea({ subject, view, display, camera, onView, onDisplay, onSize }: ViewAreaProps) {
  const surface = useRef<HTMLCanvasElement>(null);
  const report = useRef(onSize);
  useLayoutEffect(() => {
    report.current = onSize;
  });

  useLayoutEffect(() => {
    const el = surface.current;
    if (!el) return;
    const measure = () => {
      const r = el.getBoundingClientRect();
      report.current({ width: Math.round(r.width), height: Math.round(r.height) });
    };
    measure();
    if (typeof ResizeObserver === "undefined") {
      window.addEventListener("resize", measure);
      return () => window.removeEventListener("resize", measure);
    }
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  return (
    <div className="p8-vp">
      <canvas
        ref={surface}
        tabIndex={0}
        role="img"
        aria-label={`3D model of the ${subject}. Drag to rotate, scroll to zoom, arrow keys to orbit.`}
        data-display={display}
      />
      <div className="p8-tools">
        <div className="p8-seg" role="group" aria-label="Standard views">
          {VIEWS.map((v) => (
            <button key={v.id} type="button" aria-pressed={view === v.id} onClick={() => onView(v.id)}>
              {v.label}
            </button>
          ))}
        </div>
        <div className="p8-tools-end">
          <div className="p8-seg" role="group" aria-label="Display">
            {DISPLAYS.map((d) => (
              <button key={d.id} type="button" aria-pressed={display === d.id} onClick={() => onDisplay(d.id)}>
                {d.label}
              </button>
            ))}
          </div>
          {/* D04: Fit re-frames the model and keeps the angle. */}
          <button className="p8-fit" type="button" aria-label="Fit to view">
            <Icon name="fit" size={18} />
          </button>
        </div>
      </div>
      <div className="p8-hint">Drag to rotate · Scroll to zoom · Shift-drag to pan</div>
      <div className="p8-axes">
        Yaw {camera.yaw}° Pitch {camera.pitch}°
      </div>
    </div>
  );
}
