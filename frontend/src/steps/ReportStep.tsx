import { reportUrl } from "../api/client";
import { useFlow } from "../flow/FlowProvider";
import { money } from "../lib/format";
import { Panel } from "../ui/Panel";
import { EmptyState } from "../ui/Status";
import "./report.css";

export function ReportStep() {
  const { photos, designsByPhoto, design, estimate, select } = useFlow();
  // Every costed design of the project, so another photo's report is one choice away.
  const choices = photos.flatMap((photo, index) =>
    (designsByPhoto[photo.id] ?? [])
      .filter((item) => Object.keys(item.selections).length > 0)
      .map((item) => ({
        design: item,
        label: photos.length > 1 ? `${item.name} (photo ${photos.length - index})` : item.name,
      })),
  );

  if (choices.length === 0) {
    return (
      <EmptyState step="materials" action="Go to Materials">
        Save a design with at least one material first.
      </EmptyState>
    );
  }
  return (
    <Panel className="report" aria-live="polite">
      <div className="toolbar">
        <label>
          Design
          <select
            value={design?.id ?? ""}
            onChange={(event) => {
              const next = choices.find((item) => item.design.id === event.target.value);
              if (next) {
                select(next.design.image_id, next.design.id);
              }
            }}
          >
            {!design && <option value="">Choose a design</option>}
            {choices.map((item) => (
              <option key={item.design.id} value={item.design.id}>
                {item.label}
              </option>
            ))}
          </select>
        </label>
      </div>
      {estimate.status === "loading" && <p role="status">Checking the estimate…</p>}
      {(estimate.status === "none" || estimate.status === "failed") && (
        <EmptyState step="estimate" action="Go to Estimate">
          The report needs a complete estimate.{" "}
          {estimate.status === "failed" ? estimate.message : "Enter the facade size for this photo first."}
        </EmptyState>
      )}
      {estimate.status === "ready" && design && (
        <>
          <p>
            <span className="big-total">{money.format(estimate.value.total)}</span>
            <span className="meta">
              Material {money.format(estimate.value.material_total)}, labor {money.format(estimate.value.labor_total)}
            </span>
          </p>
          <p>
            The PDF has the original and redesigned photos, materials, quantities, the cost breakdown and the
            assumptions behind it.
          </p>
          <a className="btn btn-primary" href={reportUrl(design.id)} download>
            Download PDF report
          </a>
        </>
      )}
    </Panel>
  );
}
