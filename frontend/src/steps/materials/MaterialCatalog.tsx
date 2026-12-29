import { Material, Selections } from "../../api/client";
import { Button } from "../../ui/Button";
import { Panel } from "../../ui/Panel";

type Props = {
  /** Materials that suit every picked surface. */
  materials: Material[];
  picked: string[];
  selections: Selections;
  onApply: (materialId: string | null, optionId?: string) => void;
  onClear: () => void;
};

export function MaterialCatalog({ materials, picked, selections, onApply, onClear }: Props) {
  return (
    <Panel>
      <h2 className="sr-only">Apply a material</h2>
      {picked.length === 0 && <p>Click surfaces on the photo, or tick them in the Surfaces tab.</p>}
      {picked.length > 0 && (
        <>
          <div className="actions">
            <span>{picked.length} selected.</span>
            <Button onClick={() => onApply(null)}>Remove material</Button>
            <Button onClick={onClear}>Clear selection</Button>
          </div>
          {materials.length === 0 && (
            <p className="notice">No single material suits all of these. Select fewer kinds of surface.</p>
          )}
          <ul className="materials">
            {materials.map((material) => (
              <li key={material.id}>
                <strong>{material.name}</strong>
                <p>{material.description}</p>
                <p className="meta">
                  Typical life: {material.durability}. {material.maintenance}
                </p>
                <div className="options">
                  {material.options.map((option) => (
                    <Button
                      key={option.id}
                      aria-pressed={picked.every(
                        (id) =>
                          selections[id]?.material_id === material.id && selections[id]?.option_id === option.id,
                      )}
                      onClick={() => onApply(material.id, option.id)}
                    >
                      <span className="swatch" style={{ background: option.color }} />
                      {option.name}
                    </Button>
                  ))}
                </div>
              </li>
            ))}
          </ul>
        </>
      )}
    </Panel>
  );
}
