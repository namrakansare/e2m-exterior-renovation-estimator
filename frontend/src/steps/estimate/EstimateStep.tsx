import { useEffect, useState } from "react";
import { useBlocker } from "react-router";
import { Measurement, PartSize, Photo, getSizes, saveMeasurement } from "../../api/client";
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
import { PartSizesTable } from "./PartSizesTable";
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
  // Saved values first, then the AI's suggestion.
  const start = saved ?? photo.result?.suggestion;
  const [corners, setCorners] = useState<Corners>(() => start?.corners ?? surfaceBounds(photo));
  const [width, setWidth] = useState(start ? String(start.width_ft) : "");
  const [height, setHeight] = useState(start ? String(start.height_ft) : "");
  // Typed sizes as text, keyed by "component id.field".
  const [typed, setTyped] = useState<Record<string, string>>(() =>
    Object.fromEntries(
      Object.entries(saved?.overrides ?? {}).flatMap(([id, sizes]) =>
        Object.entries(sizes).map(([field, value]) => [
          `${id}.${field === "length_ft" ? "width_ft" : field}`,
          String(value),
        ]),
      ),
    ),
  );
  const [dirty, setDirty] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const result = estimate.status === "ready" ? estimate.value : null;
  const [parts, setParts] = useState<PartSize[] | null>(null);
  const [partsError, setPartsError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const measured = JSON.stringify(saved);

  useEffect(() => {
    if (!saved) {
      return;
    }
    let cancelled = false;
    setPartsError(null);
    getSizes(photo.id)
      .then((value) => !cancelled && setParts(value))
      .catch((cause) => !cancelled && setPartsError(message(cause, "Could not work out the sizes")));
    return () => {
      cancelled = true;
    };
  }, [photo.id, measured, attempt]);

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
      // A depth of 0 is a real answer: the part does not stick out.
      if (Number(text) > 0 || (field === "depth_ft" && text !== "" && Number(text) === 0)) {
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
        {!saved && photo.result?.suggestion && (
          <span className="notice">Size and corners suggested by AI. Check them before saving.</span>
        )}
        {error && <ErrorMessage>{error}</ErrorMessage>}
      </FacadeMeasure>

      <Panel>
        <h2>2. Sizes of detected parts</h2>
        {!saved && <p className="notice">Check the facade width and height, then save to see every part's size.</p>}
        {saved && !parts && !partsError && <p role="status">Measuring…</p>}
        {partsError && <ErrorMessage onRetry={() => setAttempt((current) => current + 1)}>{partsError}</ErrorMessage>}
        {parts && (
          <>
            <PartSizesTable
              parts={parts}
              typed={typed}
              onType={(key, value) => edited(setTyped)({ ...typed, [key]: value })}
              onReset={(keys) =>
                edited(setTyped)(Object.fromEntries(Object.entries(typed).filter(([key]) => !keys.includes(key))))
              }
            />
            {saveButton}
          </>
        )}
      </Panel>

      <Panel aria-live="polite">
        <h2>3. Surfaces and quantities</h2>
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
        {result && <QuantitiesTable result={result} />}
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
