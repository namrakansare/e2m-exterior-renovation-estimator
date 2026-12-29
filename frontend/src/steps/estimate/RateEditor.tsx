import { useState } from "react";
import { Material, RateOverride, Rates, saveRates } from "../../api/client";
import { message } from "../../lib/format";
import { Button } from "../../ui/Button";
import { Panel } from "../../ui/Panel";
import { ErrorMessage } from "../../ui/Status";

const FIELDS = ["material_rate", "labor_rate", "wastage_percent"] as const;

type RateEditorProps = {
  projectId: string;
  materials: Material[];
  rates: Rates;
  onSaved: (rates: Rates) => void;
};

export function RateEditor({ projectId, materials, rates, onSaved }: RateEditorProps) {
  const [draft, setDraft] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function shown(material: Material, field: (typeof FIELDS)[number]): string {
    return draft[`${material.id}.${field}`] ?? String(rates[material.id]?.[field] ?? material[field]);
  }

  async function save(next: Rates) {
    setBusy(true);
    setError(null);
    try {
      onSaved((await saveRates(projectId, next)).rates);
      setDraft({});
    } catch (cause) {
      setError(message(cause, "Could not save the rates"));
    } finally {
      setBusy(false);
    }
  }

  function changed(): Rates {
    const next: Rates = { ...rates };
    for (const material of materials) {
      const own: RateOverride = {};
      for (const field of FIELDS) {
        const text = shown(material, field).trim();
        // An emptied or unchanged box means the catalog value.
        if (text !== "" && Number(text) !== material[field]) {
          own[field] = Number(text);
        }
      }
      next[material.id] = own;
    }
    return next;
  }

  /** Back to catalog values for the materials listed here; other designs' rates stay. */
  function reset() {
    const next = { ...rates };
    for (const material of materials) {
      delete next[material.id];
    }
    void save(next);
  }

  return (
    <Panel>
      <h2>4. Rates</h2>
      <p className="meta">Changes apply to every design in this project.</p>
      <div className="table-scroll">
        <table>
          <thead>
            <tr>
              <th>Material</th>
              <th>Material rate (₹)</th>
              <th>Labor rate (₹)</th>
              <th>Wastage (%)</th>
            </tr>
          </thead>
          <tbody>
            {materials.map((material) => (
              <tr key={material.id}>
                <td>
                  {material.name}
                  <span className="meta">
                    Material per {material.unit.replace(/s$/, "")}, labor per{" "}
                    {material.measure === "length" ? "running ft" : "sq ft"}
                  </span>
                </td>
                {FIELDS.map((field) => (
                  <td key={field}>
                    <input
                      type="number"
                      min="0"
                      aria-label={`${material.name} ${field.replace("_", " ")}`}
                      value={shown(material, field)}
                      onChange={(event) => setDraft({ ...draft, [`${material.id}.${field}`]: event.target.value })}
                    />
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="actions">
        <Button variant="primary" disabled={busy || Object.keys(draft).length === 0} onClick={() => void save(changed())}>
          {busy ? "Saving…" : "Save rates"}
        </Button>
        <Button disabled={busy || !materials.some((item) => rates[item.id])} onClick={reset}>
          Reset to sample rates
        </Button>
      </div>
      {error && <ErrorMessage>{error}</ErrorMessage>}
    </Panel>
  );
}
