import { PointerEvent, KeyboardEvent, useEffect, useRef, useState } from "react";
import {
  ApiError,
  Design,
  Estimate,
  Material,
  Measurement,
  Photo,
  RateOverride,
  Rates,
  getEstimate,
  getRates,
  imageFileUrl,
  listDesigns,
  listImages,
  listMaterials,
  saveMeasurement,
  saveRates,
} from "../api/client";

const CORNERS = ["Top left", "Top right", "Bottom right", "Bottom left"];
const money = new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 0 });
const amount = new Intl.NumberFormat("en-IN", { maximumFractionDigits: 1 });

type Data = { materials: Material[]; photos: Photo[]; rates: Rates };

export function EstimateStep({ projectId }: { projectId: string }) {
  const [data, setData] = useState<Data | null>(null);
  const [photoId, setPhotoId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let cancelled = false;
    setError(null);
    Promise.all([listMaterials(), listImages(projectId), getRates(projectId)])
      .then(([catalog, images, saved]) => {
        if (!cancelled) {
          const photos = images.filter((photo) => photo.result?.usable && photo.result.components.length > 0);
          setData({ materials: catalog.materials, photos, rates: saved.rates });
        }
      })
      .catch((cause) => !cancelled && setError(message(cause, "Could not load the estimate")));
    return () => {
      cancelled = true;
    };
  }, [projectId, attempt]);

  if (error) {
    return (
      <p className="panel bad" role="alert">
        {error}{" "}
        <button type="button" onClick={() => setAttempt((current) => current + 1)}>
          Retry
        </button>
      </p>
    );
  }
  if (!data) {
    return <p className="panel">Loading the estimate…</p>;
  }
  const photo = data.photos.find((item) => item.id === photoId) ?? data.photos[0];
  if (!photo) {
    return <p className="panel">Upload a photo in the Photos step and wait for its surfaces to be detected.</p>;
  }
  return (
    <>
      {data.photos.length > 1 && (
        <ul className="thumbs">
          {data.photos.map((item, index) => (
            <li key={item.id}>
              <button
                type="button"
                className={item.id === photo.id ? "thumb selected" : "thumb"}
                aria-pressed={item.id === photo.id}
                onClick={() => setPhotoId(item.id)}
              >
                <img src={imageFileUrl(item.id)} alt={`Photo ${data.photos.length - index}`} />
              </button>
            </li>
          ))}
        </ul>
      )}
      <PhotoEstimate
        key={photo.id}
        projectId={projectId}
        photo={photo}
        materials={data.materials}
        rates={data.rates}
        onPhoto={(saved) =>
          setData((current) =>
            current && { ...current, photos: current.photos.map((item) => (item.id === saved.id ? saved : item)) },
          )
        }
        onRates={(rates) => setData((current) => current && { ...current, rates })}
      />
    </>
  );
}

type Props = {
  projectId: string;
  photo: Photo;
  materials: Material[];
  rates: Rates;
  onPhoto: (photo: Photo) => void;
  onRates: (rates: Rates) => void;
};

function PhotoEstimate({ projectId, photo, materials, rates, onPhoto, onRates }: Props) {
  const saved = photo.measurement;
  const [corners, setCorners] = useState(() => saved?.corners ?? surfaceBounds(photo));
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
  const [designs, setDesigns] = useState<Design[] | null>(null);
  const [designId, setDesignId] = useState<string | null>(null);
  const [result, setResult] = useState<Estimate | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [version, setVersion] = useState(0);
  const stage = useRef<HTMLDivElement>(null);

  const usable = designs?.filter((item) => Object.keys(item.selections).length > 0) ?? [];
  const design = usable.find((item) => item.id === designId) ?? usable[usable.length - 1] ?? null;

  useEffect(() => {
    let cancelled = false;
    listDesigns(photo.id)
      .then((body) => !cancelled && setDesigns(body))
      .catch((cause) => !cancelled && setError(message(cause, "Could not load saved designs")));
    return () => {
      cancelled = true;
    };
  }, [photo.id, version]);

  useEffect(() => {
    let cancelled = false;
    setResult(null);
    setNotice(null);
    if (design && saved) {
      getEstimate(design.id)
        .then((body) => !cancelled && setResult(body))
        .catch((cause) => !cancelled && setNotice(message(cause, "Could not calculate the estimate")));
    }
    return () => {
      cancelled = true;
    };
  }, [design?.id, saved, rates, version]);

  function move(index: number, x: number, y: number) {
    const clamp = (value: number) => Math.min(1, Math.max(0, value));
    setCorners((current) => current.map((point, i) => (i === index ? [clamp(x), clamp(y)] : point)));
    setDirty(true);
  }

  function drag(index: number, event: PointerEvent<HTMLButtonElement>) {
    const box = stage.current?.getBoundingClientRect();
    if (box && event.currentTarget.hasPointerCapture(event.pointerId)) {
      move(index, (event.clientX - box.left) / box.width, (event.clientY - box.top) / box.height);
    }
  }

  function nudge(index: number, event: KeyboardEvent) {
    const steps: Record<string, [number, number]> = {
      ArrowLeft: [-1, 0],
      ArrowRight: [1, 0],
      ArrowUp: [0, -1],
      ArrowDown: [0, 1],
    };
    const step = steps[event.key];
    if (step) {
      event.preventDefault();
      const size = event.shiftKey ? 0.02 : 0.002;
      move(index, corners[index][0] + step[0] * size, corners[index][1] + step[1] * size);
    }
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
      onPhoto(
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
      <button type="button" className="primary" disabled={!canSave} onClick={() => void save()}>
        {busy ? "Saving…" : "Save measurements"}
      </button>
      {dirty && <span className="notice">Unsaved changes. The estimate uses the last saved sizes.</span>}
    </div>
  );

  return (
    <>
      <section className="panel">
        <h2>1. Measure the facade</h2>
        <p className="notice">
          Drag the four points to the corners of the front wall, then enter its real width and height. Arrow keys move a
          selected point.
        </p>
        <div className="stage fit" ref={stage} style={{ maxWidth: `calc(65vh * ${photo.width / photo.height})` }}>
          <img src={imageFileUrl(photo.id)} alt="House exterior" width={photo.width} height={photo.height} />
          <svg viewBox="0 0 1 1" preserveAspectRatio="none" aria-hidden="true">
            <polygon className="facade" points={corners.map((point) => point.join(",")).join(" ")} />
          </svg>
          {corners.map(([x, y], index) => (
            <button
              key={index}
              type="button"
              className="corner"
              style={{ left: `${x * 100}%`, top: `${y * 100}%` }}
              aria-label={`${CORNERS[index]} corner`}
              title={CORNERS[index]}
              onPointerDown={(event) => event.currentTarget.setPointerCapture(event.pointerId)}
              onPointerMove={(event) => drag(index, event)}
              onKeyDown={(event) => nudge(index, event)}
            >
              {index + 1}
            </button>
          ))}
        </div>
        <div className="toolbar">
          <label>
            Width (ft)
            <input
              type="number"
              min="1"
              max="500"
              value={width}
              onChange={(event) => {
                setWidth(event.target.value);
                setDirty(true);
              }}
            />
          </label>
          <label>
            Height (ft)
            <input
              type="number"
              min="1"
              max="500"
              value={height}
              onChange={(event) => {
                setHeight(event.target.value);
                setDirty(true);
              }}
            />
          </label>
          {saveButton}
        </div>
        {error && (
          <p className="bad" role="alert">
            {error}
          </p>
        )}
      </section>

      <section className="panel" aria-live="polite">
        <h2>2. Surfaces and quantities</h2>
        {usable.length > 0 && (
          <div className="toolbar">
            <label>
              Design
              <select value={design?.id} onChange={(event) => setDesignId(event.target.value)}>
                {usable.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.name}
                  </option>
                ))}
              </select>
            </label>
          </div>
        )}
        {!designs && !error && <p>Loading designs…</p>}
        {designs && usable.length === 0 && (
          <p className="notice">Save a design with at least one material in the Materials step.</p>
        )}
        {design && !saved && <p className="notice">Enter the facade width and height, then save.</p>}
        {design && saved && !result && !notice && <p role="status">Calculating…</p>}
        {notice && (
          <p className="bad" role="alert">
            {notice}{" "}
            <button type="button" onClick={() => setVersion((current) => current + 1)}>
              Retry
            </button>
          </p>
        )}
        {result && (
          <>
            <div className="table-scroll">
              <table>
                <thead>
                  <tr>
                    <th>Surface</th>
                    <th className="number">From photo</th>
                    <th className="number">Your size</th>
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
                            onChange={(event) => {
                              setTyped({ ...typed, [key]: event.target.value });
                              setDirty(true);
                            }}
                          />
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <p className="project-meta">
              Type a size where the photo gets it wrong, such as a balcony's depth or a pillar's sides. Painted windows
              count 30% of their outline and painted railings 50%, for the frame or bars.
            </p>
            {saveButton}
          </>
        )}
      </section>

      {result && <CostTable result={result} />}
      {result && (
        <RateEditor
          key={JSON.stringify(rates)}
          projectId={projectId}
          materials={materials.filter((material) => result.lines.some((line) => line.material_id === material.id))}
          rates={rates}
          onSaved={onRates}
        />
      )}
    </>
  );
}

function CostTable({ result }: { result: Estimate }) {
  return (
    <section className="panel">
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
                  <span className="project-meta">
                    {amount.format(line.net)} {line.measure === "length" ? "running ft" : "sq ft"},{" "}
                    {line.wastage_percent}% wastage
                  </span>
                </td>
                <td className="number">
                  {amount.format(line.quantity)} {line.unit}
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
      <p className="project-meta">
        Advisory only. Starting rates and coverage are sample values, not supplier quotes. GST, transport and
        scaffolding are not included.
      </p>
    </section>
  );
}

const FIELDS = ["material_rate", "labor_rate", "wastage_percent"] as const;

type RateEditorProps = {
  projectId: string;
  materials: Material[];
  rates: Rates;
  onSaved: (rates: Rates) => void;
};

function RateEditor({ projectId, materials, rates, onSaved }: RateEditorProps) {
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
    <section className="panel">
      <h2>4. Rates</h2>
      <p className="project-meta">Changes apply to every design in this project.</p>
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
                  <span className="project-meta">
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
        <button
          type="button"
          className="primary"
          disabled={busy || Object.keys(draft).length === 0}
          onClick={() => void save(changed())}
        >
          {busy ? "Saving…" : "Save rates"}
        </button>
        <button type="button" disabled={busy || !materials.some((item) => rates[item.id])} onClick={reset}>
          Reset to sample rates
        </button>
      </div>
      {error && (
        <p className="bad" role="alert">
          {error}
        </p>
      )}
    </section>
  );
}

/** A first guess for the corners: the box around everything detected. */
function surfaceBounds(photo: Photo): [number, number][] {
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

function message(cause: unknown, fallback: string): string {
  return cause instanceof ApiError ? cause.message : fallback;
}
