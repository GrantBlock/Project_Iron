/**
 * The 3D view area: the view surface, the view tools (standard views, Shaded / Wire, Fit) and the
 * hint. The view surface is the Three.js viewer (D04, `../viewer/`).
 */
import { useRef } from "react";
import type { VersionModel } from "../design";
import type { DesignerDisplay, DesignerView } from "../test-hook";
import { ModelView, type ModelViewHandle } from "../viewer/ModelView";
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
  /** The current version's id: a new one re-frames the view. */
  modelKey: string;
  model: VersionModel | undefined;
  hidden: readonly string[];
  selected: string | null;
  view: DesignerView | null;
  display: DesignerDisplay;
  camera: { yaw: number; pitch: number };
  onView(view: DesignerView): void;
  onDisplay(display: DesignerDisplay): void;
  /** The viewer's camera moved (rounded degrees); `orbited` after a drag or an arrow key. */
  onCamera(angles: { yaw: number; pitch: number }, orbited: boolean): void;
  /** A click in the view picked a part, or empty space (null). */
  onPick(part: string | null): void;
  /** Called with the view surface's CSS pixel size whenever it changes. */
  onSize(size: { width: number; height: number }): void;
}

export function ViewArea(props: ViewAreaProps) {
  const { subject, view, display, camera, onView, onDisplay } = props;
  const viewer = useRef<ModelViewHandle>(null);

  return (
    <div className="p8-vp">
      <ModelView
        ref={viewer}
        label={`3D model of the ${subject}. Drag to rotate, scroll to zoom, arrow keys to orbit.`}
        modelKey={props.modelKey}
        model={props.model}
        hidden={props.hidden}
        selected={props.selected}
        display={display}
        onCamera={props.onCamera}
        onPick={props.onPick}
        onSize={props.onSize}
      />
      <div className="p8-tools">
        <div className="p8-seg" role="group" aria-label="Standard views">
          {VIEWS.map((v) => (
            <button
              key={v.id}
              type="button"
              aria-pressed={view === v.id}
              onClick={() => {
                // The view first (it sets the target angles, what is reported without WebGL);
                // then the viewer turns the camera and reports its angles as it goes.
                onView(v.id);
                viewer.current?.goToView(v.id);
              }}
            >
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
          {/* Fit re-frames the model (zoom and pan) and keeps the angle. */}
          <button className="p8-fit" type="button" aria-label="Fit to view" onClick={() => viewer.current?.fit()}>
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
