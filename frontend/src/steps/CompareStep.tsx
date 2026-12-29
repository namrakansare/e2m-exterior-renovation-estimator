import { useEffect, useState } from "react";
import { Design, Estimate, Photo, designRenderUrl, getEstimate, imageFileUrl } from "../api/client";
import { useFlow } from "../flow/FlowProvider";
import { message, money } from "../lib/format";
import { Panel } from "../ui/Panel";
import { PhotoPicker } from "../ui/PhotoPicker";
import { EmptyState } from "../ui/Status";
import "./compare.css";

const MAX = 3;

export function CompareStep() {
  const { photos, usablePhotos, photo, costedDesigns, select } = useFlow();
  return (
    <>
      {photo && <PhotoPicker all={photos} photos={usablePhotos} selectedId={photo.id} onSelect={select} />}
      {photo && costedDesigns.length > 0 ? (
        <Comparison key={photo.id} photo={photo} designs={costedDesigns} />
      ) : (
        <EmptyState step="materials" action="Go to Materials">
          Save a design with at least one material for this photo.
        </EmptyState>
      )}
    </>
  );
}

/** Either the estimate or the reason there is none. */
type Outcome = Estimate | string;

function Comparison({ photo, designs }: { photo: Photo; designs: Design[] }) {
  const { materials } = useFlow();
  const [chosen, setChosen] = useState<string[]>(() => designs.slice(-MAX).map((item) => item.id));
  const [outcomes, setOutcomes] = useState<Record<string, Outcome>>({});

  useEffect(() => {
    let cancelled = false;
    for (const design of designs) {
      getEstimate(design.id)
        .catch((cause) => message(cause, "Could not calculate the cost"))
        .then((outcome) => !cancelled && setOutcomes((current) => ({ ...current, [design.id]: outcome })));
    }
    return () => {
      cancelled = true;
    };
  }, [photo.id]);

  const shown = designs.filter((item) => chosen.includes(item.id));
  const totals = shown.flatMap((item) => {
    const outcome = outcomes[item.id];
    return typeof outcome === "object" ? [outcome.total] : [];
  });
  const cheapest = Math.min(...totals);

  function toggle(id: string) {
    setChosen((current) => (current.includes(id) ? current.filter((item) => item !== id) : [...current, id]));
  }

  /** Each material and color once. */
  function used(design: Design): string[] {
    const names = Object.values(design.selections).map((selection) => {
      const material = materials.find((item) => item.id === selection.material_id);
      const option = material?.options.find((item) => item.id === selection.option_id);
      return material && option ? `${material.name}, ${option.name.toLowerCase()}` : "Unknown material";
    });
    return [...new Set(names)];
  }

  return (
    <>
      <Panel>
        <h2>Designs to compare</h2>
        <div className="choices">
          {designs.map((design) => (
            <label key={design.id} className="check">
              <input
                type="checkbox"
                checked={chosen.includes(design.id)}
                disabled={!chosen.includes(design.id) && chosen.length >= MAX}
                onChange={() => toggle(design.id)}
              />
              {design.name}
            </label>
          ))}
        </div>
        <p className="meta">
          Choose up to {MAX}.{designs.length < 2 && " Save another design to compare two."}
        </p>
      </Panel>

      <div className="compare-grid">
        <Panel>
          <h2>Original</h2>
          <img src={imageFileUrl(photo.id)} alt="Original house" width={photo.width} height={photo.height} />
        </Panel>
        {shown.map((design) => {
          const outcome = outcomes[design.id];
          return (
            <Panel key={design.id}>
              <h2>{design.name}</h2>
              <img
                src={designRenderUrl(design.id, design.updated_at)}
                alt={`House with design ${design.name}`}
                width={photo.width}
                height={photo.height}
              />
              <ul className="used">
                {used(design).map((name) => (
                  <li key={name}>{name}</li>
                ))}
              </ul>
              {outcome === undefined && <p role="status">Calculating…</p>}
              {typeof outcome === "string" && <p className="notice">No cost: {outcome}</p>}
              {typeof outcome === "object" && (
                <dl className="costs">
                  <dt>Material</dt>
                  <dd>{money.format(outcome.material_total)}</dd>
                  <dt>Labor</dt>
                  <dd>{money.format(outcome.labor_total)}</dd>
                  <dt>Total</dt>
                  <dd className="strong">{money.format(outcome.total)}</dd>
                  {totals.length > 1 && (
                    <>
                      <dt>Difference</dt>
                      <dd>{outcome.total === cheapest ? "Lowest" : `+${money.format(outcome.total - cheapest)}`}</dd>
                    </>
                  )}
                </dl>
              )}
            </Panel>
          );
        })}
      </div>
      <p className="meta">Designs may cover different surfaces, so compare what each includes as well as its price.</p>
    </>
  );
}
