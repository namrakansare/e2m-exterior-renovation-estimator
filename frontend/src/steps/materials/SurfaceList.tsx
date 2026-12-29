import { Component, ComponentType, Material } from "../../api/client";
import { TYPES } from "../../lib/surfaces";
import { Panel } from "../../ui/Panel";

type Props = {
  components: Component[];
  types: ComponentType[];
  picked: string[];
  hoverId: string | null;
  choice: (component: Component) => { material: Material; option: Material["options"][number] } | null;
  onToggle: (ids: string[]) => void;
  onHover: (id: string | null) => void;
};

export function SurfaceList({ components, types, picked, hoverId, choice, onToggle, onHover }: Props) {
  return (
    <Panel>
      <h2 className="sr-only">Choose surfaces</h2>
      {types.map((type) => {
        const items = components.filter((item) => item.type === type);
        const ids = items.map((item) => item.id);
        return (
          <div key={type} className="group">
            <label>
              <input type="checkbox" checked={ids.every((id) => picked.includes(id))} onChange={() => onToggle(ids)} />
              All {TYPES[type].label.toLowerCase()} ({items.length})
            </label>
            <ul>
              {items.map((item) => {
                const applied = choice(item);
                return (
                  <li
                    key={item.id}
                    className={item.id === hoverId ? "active" : undefined}
                    onPointerEnter={() => onHover(item.id)}
                    onPointerLeave={() => onHover(null)}
                  >
                    <label className="surface">
                      <input type="checkbox" checked={picked.includes(item.id)} onChange={() => onToggle([item.id])} />
                      <span>{item.label}</span>
                      <span className="applied">
                        {applied ? (
                          <>
                            <span className="swatch" style={{ background: applied.option.color }} />
                            {applied.material.name}, {applied.option.name.toLowerCase()}
                          </>
                        ) : (
                          "No material"
                        )}
                      </span>
                    </label>
                  </li>
                );
              })}
            </ul>
          </div>
        );
      })}
    </Panel>
  );
}
