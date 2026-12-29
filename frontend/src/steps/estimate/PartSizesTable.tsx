import { Fragment } from "react";
import { ComponentType, PartSize, Size } from "../../api/client";
import { amount } from "../../lib/format";
import { TYPES } from "../../lib/surfaces";

const FIELDS: { field: keyof Size; label: string }[] = [
  { field: "width_ft", label: "Width (ft)" },
  { field: "height_ft", label: "Height (ft)" },
  { field: "depth_ft", label: "Depth (ft)" },
  { field: "area_sqft", label: "Area (sq ft)" },
];
const HAS_DEPTH: ComponentType[] = ["balcony", "pillar"];

type Props = {
  parts: PartSize[];
  /** Typed sizes as text, keyed by "component id.field". */
  typed: Record<string, string>;
  onType: (key: string, value: string) => void;
  /** Goes back to the worked-out values. */
  onReset: (keys: string[]) => void;
};

export function PartSizesTable({ parts, typed, onType, onReset }: Props) {
  return (
    <>
      <div className="table-scroll">
        <table>
          <thead>
            <tr>
              <th>Part</th>
              {FIELDS.map(({ field, label }) => (
                <th key={field} className="number">
                  {label}
                </th>
              ))}
              <th>
                <span className="sr-only">Reset</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {(Object.keys(TYPES) as ComponentType[]).map((type) => {
              const group = parts.filter((part) => part.type === type);
              return (
                group.length > 0 && (
                  <Fragment key={type}>
                    <tr>
                      <th colSpan={FIELDS.length + 2}>{TYPES[type].label}</th>
                    </tr>
                    {group.map((part) => {
                      const keys = FIELDS.map(({ field }) => `${part.component_id}.${field}`);
                      const edited = keys.filter((key) => typed[key] !== undefined);
                      return (
                        <tr key={part.component_id}>
                          <td>{part.label}</td>
                          {FIELDS.map(({ field, label }, index) => {
                            const key = keys[index];
                            if (field === "depth_ft" && !HAS_DEPTH.includes(type)) {
                              return <td key={field} className="number" />;
                            }
                            return (
                              <td key={field} className="number">
                                <input
                                  type="number"
                                  min="0"
                                  step="any"
                                  className={typed[key] === undefined ? undefined : "edited"}
                                  aria-label={`${label} of ${part.label}`}
                                  title={`From photo: ${amount.format(part.computed[field])}`}
                                  value={typed[key] ?? String(Math.round(part.current[field] * 100) / 100)}
                                  onChange={(event) => onType(key, event.target.value)}
                                  // An emptied field goes back to the worked-out value.
                                  onBlur={() => typed[key] === "" && onReset([key])}
                                />
                              </td>
                            );
                          })}
                          <td>
                            {edited.length > 0 && (
                              <button
                                type="button"
                                className="btn"
                                aria-label={`Reset ${part.label}`}
                                onClick={() => onReset(edited)}
                              >
                                Reset
                              </button>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </Fragment>
                )
              );
            })}
          </tbody>
        </table>
      </div>
      <p className="meta">
        Highlighted sizes are yours; the others are worked out from the photo, and depths are suggested by AI. Enlarging
        a window or door takes that area off the wall behind it. Balconies and pillars include their two sides (depth ×
        height). Other sizes update when you save.
      </p>
    </>
  );
}
