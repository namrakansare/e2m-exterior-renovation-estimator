import { Estimate } from "../../api/client";
import { amount, money } from "../../lib/format";

export function QuantitiesTable({ result }: { result: Estimate }) {
  return (
    <>
      <div className="table-scroll">
        <table>
          <thead>
            <tr>
              <th>Surface</th>
              <th className="number">From photo</th>
              <th className="number">Costed size</th>
              <th className="number">Cost share</th>
            </tr>
          </thead>
          <tbody>
            {result.surfaces.map((item) => {
              const unit = item.measure === "length" ? "running ft" : "sq ft";
              return (
                <tr key={item.component_id}>
                  <td>{item.label}</td>
                  <td className="number">
                    {amount.format(item.computed)} {unit}
                  </td>
                  <td className="number">
                    {amount.format(item.value)} {unit}
                  </td>
                  <td className="number">{money.format(item.cost)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <p className="meta">
        Change sizes in the table above. Painted windows count 30% of their area and painted railings 50%, for the frame
        or bars. Cost share splits each material's cost (material and labor) over its surfaces by size.
      </p>
    </>
  );
}
