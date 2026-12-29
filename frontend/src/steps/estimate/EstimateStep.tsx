import { useState } from "react";
import { useBlocker } from "react-router";
import { Measurement, Photo, saveMeasurement } from "../../api/client";
import { useBlockNext } from "../../flow/FlowLayout";
import { isUsable, useFlow } from "../../flow/FlowProvider";
import { useUnsavedWarning } from "../../flow/useUnsavedWarning";
import { message } from "../../lib/format";
import { Button } from "../../ui/Button";
import { ConfirmLeave } from "../../ui/ConfirmLeave";
import { Panel } from "../../ui/Panel";
import { PhotoPicker } from "../../ui/PhotoPicker";
import { EmptyState, ErrorMessage } from "../../ui/Status";
import { CostTable } from "./CostTable";
import { Corners, FacadeMeasure } from "./FacadeMeasure";
import { QuantitiesTable } from "./QuantitiesTable";
import { RateEditor } from "./RateEditor";
import "./estimate.css";

export function EstimateStep() {
  const { photos, usablePhotos, photo, select } = useFlow();
  if (!photo || !isUsable(photo)) {
    return (
      <EmptyState step="photos" action="Go to Photos">
        Upload a photo and wait for its surfaces to be detected.
      </EmptyState>
    );
  }
  return (
    <>
      <PhotoPicker all={photos} photos={usablePhotos} selectedId={photo.id} onSelect={select} />
      <PhotoEstimate key={photo.id} photo={photo} />
    </>
  );
}

function PhotoEstimate({ photo }: { photo: Photo }) {
  const { project, materials, rates, costedDesigns, design, estimate, select, setPhoto, setRates, retryEstimate } =
    useFlow();
  const saved = photo.measurement;
  const [corners, setCorners] = useState<Corners>(() => saved?.corners ?? surfaceBounds(photo));
  const [width, setWidth] = useState(saved ? String(saved.width_ft) : "");
  const [height, setHeight] = useState(saved ? String(saved.height_ft) : "");
  // Typed sizes as text, keyed by "component id.field", since a surface can be costed by area or by length.
  const [typed, setTyped] = useState<Record<string, string>>(() =>
    Object.fromEntries(
      Object.entries(saved?.overrides ?? {}).flatMap(([id, sizes]) =>
        Object.entries(sizes).map(([field, value]) => [`${id}.${field}`, String(value)]),
      ),
    ),
  );
  const [dirty, setDirty] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const result = estimate.status === "ready" ? estimate.value : null;

  useBlockNext(dirty ? "Save your measurements first" : null);
  useUnsavedWarning(dirty);
  // Another step or another photo would drop the edits; another design keeps them.
  const blocker = useBlocker(
    ({ currentLocation, nextLocation }) =>
      dirty &&
      (currentLocation.pathname !== nextLocation.pathname ||
        new URLSearchParams(currentLocation.search).get("photo") !==
          new URLSearchParams(nextLocation.search).get("photo")),
  );

  function edited<T>(set: (value: T) => void) {
    return (value: T) => {
      set(value);
      setDirty(true);
    };
  }

  async function save() {
    const overrides: Measurement["overrides"] = {};
    for (const [key, text] of Object.entries(typed)) {
      const [id, field] = key.split(".");
      if (Number(text) > 0) {
        overrides[id] = { ...overrides[id], [field]: Number(text) };
      }
    }
    setBusy(true);
    setError(null);
    try {
      setPhoto(
        await saveMeasurement(photo.id, { corners, width_ft: Number(width), height_ft: Number(height), overrides }),
      );
      setDirty(false);
    } catch (cause) {
      setError(message(cause, "Could not save the measurements"));
    } finally {
      setBusy(false);
    }
  }

  const canSave = !busy && Number(width) > 0 && Number(height) > 0 && (dirty || !saved);
  const saveButton = (
    <div className="actions">
      <Button variant="primary" disabled={!canSave} onClick={() => void save()}>
        {busy ? "Saving…" : "Save measurements"}
      </Button>
      {dirty && <span className="notice">Unsaved changes. The estimate uses the last saved sizes.</span>}
    </div>
  );

  return (
    <>
      {blocker.state === "blocked" && (
        <ConfirmLeave
          message="Your measurements are not saved."
          onStay={() => blocker.reset()}
          onLeave={() => blocker.proceed()}
        />
      )}

      <FacadeMeasure
        photo={photo}
        corners={corners}
        width={width}
        height={height}
        onCorners={edited(setCorners)}
        onWidth={edited(setWidth)}
        onHeight={edited(setHeight)}
      >
        {saveButton}
        {error && <ErrorMessage>{error}</ErrorMessage>}
      </FacadeMeasure>

      <Panel aria-live="polite">
        <h2>2. Surfaces and quantities</h2>
        {costedDesigns.length > 0 && (
          <div className="toolbar">
            <label>
              Design
              <select value={design?.id} onChange={(event) => select(photo.id, event.target.value)}>
                {costedDesigns.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.name}
                  </option>
                ))}
              </select>
            </label>
          </div>
        )}
        {!design && <p className="notice">Save a design with at least one material in the Materials step.</p>}
        {design && !saved && <p className="notice">Enter the facade width and height, then save.</p>}
        {estimate.status === "loading" && <p role="status">Calculating…</p>}
        {estimate.status === "failed" && <ErrorMessage onRetry={retryEstimate}>{estimate.message}</ErrorMessage>}
        {result && (
          <>
            <QuantitiesTable
              result={result}
              typed={typed}
              onType={(key, value) => edited(setTyped)({ ...typed, [key]: value })}
            />
            {saveButton}
          </>
        )}
      </Panel>

      {result && <CostTable result={result} />}
      {result && (
        <RateEditor
          key={JSON.stringify(rates)}
          projectId={project.id}
          materials={materials.filter((material) => result.lines.some((line) => line.material_id === material.id))}
          rates={rates}
          onSaved={setRates}
        />
      )}
    </>
  );
}

/** A first guess for the corners: the box around everything detected. */
function surfaceBounds(photo: Photo): Corners {
  const points = photo.result?.components.flatMap((item) => item.polygon) ?? [];
  const xs = points.map((point) => point[0]);
  const ys = points.map((point) => point[1]);
  const [left, right, top, bottom] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  return [
    [left, top],
    [right, top],
    [right, bottom],
    [left, bottom],
  ];
}
