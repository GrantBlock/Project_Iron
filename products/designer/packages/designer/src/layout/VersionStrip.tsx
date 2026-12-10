import type { DesignVersion } from "../design";

export interface VersionStripProps {
  versions: readonly DesignVersion[];
  currentId: string;
  onPick(id: string): void;
}

/** The version strip under the 3D view: one chip per version, the current one pressed. */
export function VersionStrip({ versions, currentId, onPick }: VersionStripProps) {
  return (
    <div className="p8-vers" role="group" aria-label="Versions">
      <span className="de-label">Versions</span>
      {versions.map((v) => (
        <button key={v.id} className="p8-ver" type="button" aria-pressed={v.id === currentId} onClick={() => onPick(v.id)}>
          <b>{v.name}</b> <span>{v.note}</span>
        </button>
      ))}
    </div>
  );
}
