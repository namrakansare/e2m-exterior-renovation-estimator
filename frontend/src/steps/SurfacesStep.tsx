import { ReactNode, useState } from "react";
import { ComponentType, Photo } from "../api/client";
import { isUsable, useFlow } from "../flow/FlowProvider";
import { TYPES, area, points } from "../lib/surfaces";
import { Panel } from "../ui/Panel";
import { PhotoPicker } from "../ui/PhotoPicker";
import { PhotoStage } from "../ui/PhotoStage";
import { Split } from "../ui/Split";
import { EmptyState } from "../ui/Status";
import "./surfaces.css";

export function SurfacesStep() {
  const { photos, usablePhotos, photo, select } = useFlow();
  if (!photo || !isUsable(photo)) {
    return (
      <EmptyState step="photos" action="Go to Photos">
        This photo has no detected surfaces yet.
      </EmptyState>
    );
  }
  const picker = <PhotoPicker all={photos} photos={usablePhotos} selectedId={photo.id} onSelect={select} />;
  return <Review key={photo.id} photo={photo} picker={picker} />;
}

function Review({ photo, picker }: { photo: Photo; picker: ReactNode }) {
  const [hidden, setHidden] = useState<ComponentType[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);

  const components = photo.result?.components ?? [];
  const types = (Object.keys(TYPES) as ComponentType[]).filter((type) =>
    components.some((component) => component.type === type),
  );
  // Draw large shapes first so that windows stay on top of walls.
  const drawn = components
    .filter((component) => !hidden.includes(component.type))
    .sort((a, b) => area(b) - area(a));

  function toggle(type: ComponentType) {
    setHidden((current) =>
      current.includes(type) ? current.filter((item) => item !== type) : [...current, type],
    );
  }

  return (
    <Split narrow="right">
      <Panel>
        <PhotoStage photo={photo} fit>
          {drawn.map((component) => (
            <polygon
              key={component.id}
              points={points(component)}
              className={component.id === activeId ? "shape active" : "shape"}
              style={{ color: TYPES[component.type].color }}
              onPointerEnter={() => setActiveId(component.id)}
              onPointerLeave={() => setActiveId(null)}
            >
              <title>{component.label}</title>
            </polygon>
          ))}
        </PhotoStage>
      </Panel>
      <div className="surface-side">
        {picker}
        <Panel>
          {photo.result?.issues && <p className="notice">{photo.result.issues}</p>}
          <p className="meta">
            Check that the outlines match the house. Outlines cannot be edited yet; if they are wrong, upload a clearer
            photo.
          </p>
          {types.map((type) => {
            const items = components.filter((component) => component.type === type);
            return (
              <div key={type} className="group">
                <label>
                  <input type="checkbox" checked={!hidden.includes(type)} onChange={() => toggle(type)} />
                  <span className="swatch" style={{ background: TYPES[type].color }} />
                  {TYPES[type].label} ({items.length})
                </label>
                <ul>
                  {items.map((component) => (
                    <li
                      key={component.id}
                      tabIndex={0}
                      className={component.id === activeId ? "active" : undefined}
                      onPointerEnter={() => setActiveId(component.id)}
                      onPointerLeave={() => setActiveId(null)}
                      onFocus={() => setActiveId(component.id)}
                      onBlur={() => setActiveId(null)}
                    >
                      {component.label}
                    </li>
                  ))}
                </ul>
              </div>
            );
          })}
        </Panel>
      </div>
    </Split>
  );
}
