import { Estimate } from "../../api/client";
import { amount, money } from "../../lib/format";

type Props = {
  result: Estimate;
  /** Typed sizes as text, keyed by "component id.field". */
  typed: Record<string, string>;
  onType: (key: string, value: string) => void;
};

export function QuantitiesTable({ result, typed, onType }: Props) {
  return (
    <>
      <div className="table-scroll">
        <table>
          <thead>
            <tr>
              <th>Surface</th>
              <th className="number">From photo</th>
              <th className="number">Your size</th>
              <th className="number">Cost share</th>
            </tr>
          </thead>
          <tbody>
            {result.surfaces.map((item) => {
              const unit = item.measure === "length" ? "running ft" : "sq ft";
              const key = `${item.component_id}.${item.measure === "length" ? "length_ft" : "area_sqft"}`;
              return (
                <tr key={item.component_id}>
                  <td>{item.label}</td>
                  <td className="number">
                    {amount.format(item.computed)} {unit}
                  </td>
                  <td className="number">
                    <input
                      type="number"
                      min="0"
                      aria-label={`Your size for ${item.label}, in ${unit}`}
                      placeholder={unit}
                      value={typed[key] ?? ""}
                      onChange={(event) => onType(key, event.target.value)}
                    />
                  </td>
                  <td className="number">{money.format(item.cost)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <p className="meta">
        Type a size where the photo gets it wrong, such as a balcony's depth or a pillar's sides. Painted windows count
        30% of their outline and painted railings 50%, for the frame or bars. Cost share splits each material's cost
        (material and labor) over its surfaces by size.
      </p>
    </>
  );
}
