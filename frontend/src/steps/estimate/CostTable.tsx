import { Estimate } from "../../api/client";
import { amount, money } from "../../lib/format";
import { Panel } from "../../ui/Panel";

export function CostTable({ result }: { result: Estimate }) {
  return (
    <Panel>
      <h2>3. Cost estimate</h2>
      <div className="table-scroll">
        <table>
          <thead>
            <tr>
              <th>Material</th>
              <th className="number">Quantity</th>
              <th className="number">Material</th>
              <th className="number">Labor</th>
              <th className="number">Total</th>
            </tr>
          </thead>
          <tbody>
            {result.lines.map((line) => (
              <tr key={`${line.material_id}-${line.option_id}`}>
                <td>
                  {line.material}, {line.option.toLowerCase()}
                  <span className="meta">
                    {amount.format(line.net)} {line.measure === "length" ? "running ft" : "sq ft"},{" "}
                    {line.wastage_percent}% wastage
                  </span>
                </td>
                <td className="number">
                  {amount.format(line.quantity)} {line.quantity === 1 ? line.unit.replace(/s$/, "") : line.unit}
                </td>
                <td className="number">{money.format(line.material_cost)}</td>
                <td className="number">{money.format(line.labor_cost)}</td>
                <td className="number">{money.format(line.total)}</td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            {result.categories.map((item) => (
              <tr key={item.category}>
                <td colSpan={2}>All {item.category.replace("_", " ")}</td>
                <td className="number">{money.format(item.material_cost)}</td>
                <td className="number">{money.format(item.labor_cost)}</td>
                <td className="number">{money.format(item.total)}</td>
              </tr>
            ))}
            <tr>
              <th colSpan={2}>Grand total</th>
              <th className="number">{money.format(result.material_total)}</th>
              <th className="number">{money.format(result.labor_total)}</th>
              <th className="number">{money.format(result.total)}</th>
            </tr>
          </tfoot>
        </table>
      </div>
      <h3>Where the money goes</h3>
      <ul className="bars">
        {result.categories.map((item) => {
          const share = result.total ? (item.total / result.total) * 100 : 0;
          return (
            <li key={item.category}>
              <span className="bar-label">
                <span className="capital">{item.category.replace("_", " ")}</span>
                <span>
                  {money.format(item.total)} · {Math.round(share)}%
                </span>
              </span>
              <span className="bar" aria-hidden="true">
                <span style={{ width: `${share}%` }} />
              </span>
            </li>
          );
        })}
      </ul>
      <p className="meta">
        Advisory only. Starting rates and coverage are sample values, not supplier quotes. GST, transport and
        scaffolding are not included.
      </p>
    </Panel>
  );
}
