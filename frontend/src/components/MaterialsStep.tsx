import { useEffect, useState } from "react";
import {
  ApiError,
  Component,
  ComponentType,
  Design,
  Material,
  Photo,
  Selections,
  createDesign,
  deleteDesign,
  imageFileUrl,
  listDesigns,
  listImages,
  listMaterials,
  updateDesign,
} from "../api/client";
import { RedesignPanel } from "./RedesignPanel";
import { TYPES, area } from "./surfaces";

type Draft = { id: string | null; name: string; selections: Selections; dirty: boolean };

// Unsaved work survives a move to another step (but not a page reload).
const unsaved = new Map<string, { photoId: string; draft: Draft }>();

export function MaterialsStep({ projectId }: { projectId: string }) {
  const [materials, setMaterials] = useState<Material[]>([]);
  const [photos, setPhotos] = useState<Photo[] | null>(null);
  const [photoId, setPhotoId] = useState<string | null>(unsaved.get(projectId)?.photoId ?? null);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let cancelled = false;
    setError(null);
    Promise.all([listMaterials(), listImages(projectId)])
      .then(([catalog, images]) => {
        if (!cancelled) {
          setMaterials(catalog.materials);
          setPhotos(images.filter((photo) => photo.result?.usable && photo.result.components.length > 0));
        }
      })
      .catch((cause) => !cancelled && setError(message(cause, "Could not load the materials")));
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
  if (!photos) {
    return <p className="panel">Loading materials…</p>;
  }
  const photo = photos.find((item) => item.id === photoId) ?? photos[0];
  if (!photo) {
    return <p className="panel">Upload a photo in the Photos step and wait for its surfaces to be detected.</p>;
  }
  return (
    <DesignEditor
      key={photo.id}
      projectId={projectId}
      photo={photo}
      photos={photos}
      materials={materials}
      onPhoto={setPhotoId}
    />
  );
}

type EditorProps = {
  projectId: string;
  photo: Photo;
  photos: Photo[];
  materials: Material[];
  onPhoto: (id: string) => void;
};

function DesignEditor({ projectId, photo, photos, materials, onPhoto }: EditorProps) {
  const components = photo.result?.components ?? [];
  const [designs, setDesigns] = useState<Design[] | null>(null);
  const [draft, setDraft] = useState<Draft>(() => {
    const kept = unsaved.get(projectId);
    return kept?.photoId === photo.id ? kept.draft : blank(1);
  });
  const [picked, setPicked] = useState<string[]>([]);
  const [hoverId, setHoverId] = useState<string | null>(null);
  const [preview, setPreview] = useState(true);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let cancelled = false;
    listDesigns(photo.id)
      .then((body) => {
        if (cancelled) {
          return;
        }
        setDesigns(body);
        setError(null);
        // Open the latest saved design unless there is unsaved work.
        setDraft((current) => {
          if (current.dirty) {
            return current;
          }
          const latest = body[body.length - 1];
          return latest ? opened(latest) : current;
        });
      })
      .catch((cause) => !cancelled && setError(message(cause, "Could not load saved designs")));
    return () => {
      cancelled = true;
    };
  }, [photo.id, attempt]);

  useEffect(() => {
    if (draft.dirty) {
      unsaved.set(projectId, { photoId: photo.id, draft });
    } else if (unsaved.get(projectId)?.photoId === photo.id) {
      unsaved.delete(projectId);
    }
  }, [projectId, photo.id, draft]);

  const materialsById = new Map(materials.map((material) => [material.id, material]));
  const pickedTypes = components.filter((item) => picked.includes(item.id)).map((item) => item.type);
  const suitable = materials.filter(
    (material) => pickedTypes.length > 0 && pickedTypes.every((type) => material.surfaces.includes(type)),
  );
  const types = (Object.keys(TYPES) as ComponentType[]).filter((type) =>
    components.some((item) => item.type === type),
  );
  // Draw large shapes first so that windows stay on top of walls.
  const drawn = [...components].sort((a, b) => area(b) - area(a));
  const openings = components.filter((item) => item.type === "window" || item.type === "door");
  const locked = draft.dirty || busy;

  function choice(component: Component) {
    const selection = draft.selections[component.id];
    const material = selection && materialsById.get(selection.material_id);
    const option = material?.options.find((item) => item.id === selection.option_id);
    return material && option ? { material, option } : null;
  }

  function togglePick(ids: string[]) {
    setPicked((current) =>
      ids.every((id) => current.includes(id))
        ? current.filter((id) => !ids.includes(id))
        : [...new Set([...current, ...ids])],
    );
  }

  function apply(materialId: string | null, optionId = "") {
    setDraft((current) => {
      const selections = { ...current.selections };
      for (const id of picked) {
        if (materialId) {
          selections[id] = { material_id: materialId, option_id: optionId };
        } else {
          delete selections[id];
        }
      }
      return { ...current, selections, dirty: true };
    });
    setPreview(true);
  }

  async function run(action: () => Promise<void>, fallback: string) {
    setBusy(true);
    setError(null);
    setConfirmDelete(false);
    try {
      await action();
    } catch (cause) {
      setError(message(cause, fallback));
    } finally {
      setBusy(false);
    }
  }

  function save(asCopy: boolean) {
    void run(async () => {
      const name = asCopy ? `${draft.name.trim().slice(0, 73)} (copy)` : draft.name;
      const input = { name, selections: draft.selections };
      const saved =
        draft.id && !asCopy ? await updateDesign(draft.id, input) : await createDesign(photo.id, input);
      setDesigns((current) =>
        current?.some((item) => item.id === saved.id)
          ? current.map((item) => (item.id === saved.id ? saved : item))
          : [...(current ?? []), saved],
      );
      setDraft(opened(saved));
    }, "Could not save the design");
  }

  function remove() {
    void run(async () => {
      await deleteDesign(draft.id as string);
      const rest = (designs ?? []).filter((item) => item.id !== draft.id);
      setDesigns(rest);
      setDraft(rest.length ? opened(rest[rest.length - 1]) : blank(1));
    }, "Could not delete the design");
  }

  function discard() {
    const saved = designs?.find((item) => item.id === draft.id) ?? designs?.[designs.length - 1];
    setDraft(saved ? opened(saved) : blank(1));
  }

  return (
    <>
      {photos.length > 1 && (
        <ul className="thumbs">
          {photos.map((item, index) => (
            <li key={item.id}>
              <button
                type="button"
                className={item.id === photo.id ? "thumb selected" : "thumb"}
                aria-pressed={item.id === photo.id}
                disabled={locked && item.id !== photo.id}
                onClick={() => onPhoto(item.id)}
              >
                <img src={imageFileUrl(item.id)} alt={`Photo ${photos.length - index}`} />
              </button>
            </li>
          ))}
        </ul>
      )}

      <section className="panel toolbar">
        <label>
          Design
          <select
            value={draft.id ?? ""}
            disabled={locked || !designs}
            onChange={(event) => {
              const next = designs?.find((item) => item.id === event.target.value);
              setConfirmDelete(false);
              setDraft(next ? opened(next) : blank((designs?.length ?? 0) + 1));
            }}
          >
            {designs?.map((item) => (
              <option key={item.id} value={item.id}>
                {item.name}
              </option>
            ))}
            <option value="">New design</option>
          </select>
        </label>
        <label>
          Name
          <input
            value={draft.name}
            maxLength={80}
            onChange={(event) => setDraft({ ...draft, name: event.target.value, dirty: true })}
          />
        </label>
        <div className="actions">
          <button
            type="button"
            className="primary"
            disabled={busy || !designs || !draft.name.trim() || (!draft.dirty && draft.id !== null)}
            onClick={() => save(false)}
          >
            {busy ? "Working…" : "Save design"}
          </button>
          {draft.id && (
            <button type="button" disabled={busy || !draft.name.trim()} onClick={() => save(true)}>
              Save as copy
            </button>
          )}
          {draft.dirty && (
            <button type="button" disabled={busy} onClick={discard}>
              Discard changes
            </button>
          )}
          {draft.id && (
            <button type="button" disabled={busy} onClick={confirmDelete ? remove : () => setConfirmDelete(true)}>
              {confirmDelete ? "Confirm delete" : "Delete"}
            </button>
          )}
        </div>
        <p className="project-meta" role="status">
          {draft.dirty ? "Unsaved changes. Save or discard them to switch designs." : draft.id ? "Saved." : "Not saved yet."}
        </p>
        {error && (
          <p className="bad" role="alert">
            {error}{" "}
            {!designs && (
              <button type="button" onClick={() => setAttempt((current) => current + 1)}>
                Retry
              </button>
            )}
          </p>
        )}
      </section>

      <section className="panel">
        {/* Capped by height so a portrait photo stays in view while choosing colors. */}
        <div className="stage fit" style={{ maxWidth: `calc(65vh * ${photo.width / photo.height})` }}>
          <img src={imageFileUrl(photo.id)} alt="House exterior" width={photo.width} height={photo.height} />
          <svg viewBox="0 0 1 1" preserveAspectRatio="none" aria-hidden="true">
            {/* Keeps wall paint off the windows and doors in front of it. */}
            <mask id="openings" maskUnits="userSpaceOnUse" x="0" y="0" width="1" height="1">
              <rect width="1" height="1" fill="white" />
              {openings.map((item) => (
                <polygon key={item.id} points={points(item)} fill="black" />
              ))}
            </mask>
            {preview &&
              drawn.map((item) => {
                const applied = choice(item);
                return (
                  applied && (
                    <polygon
                      key={item.id}
                      points={points(item)}
                      fill={applied.option.color}
                      className="tint"
                      mask={openings.includes(item) ? undefined : "url(#openings)"}
                    />
                  )
                );
              })}
            {drawn.map((item) => (
              <polygon
                key={item.id}
                points={points(item)}
                className={
                  picked.includes(item.id) ? "outline picked" : item.id === hoverId ? "outline hover" : "outline"
                }
                onClick={() => togglePick([item.id])}
                onPointerEnter={() => setHoverId(item.id)}
                onPointerLeave={() => setHoverId(null)}
              >
                <title>{item.label}</title>
              </polygon>
            ))}
          </svg>
        </div>
        <label className="check">
          <input type="checkbox" checked={preview} onChange={(event) => setPreview(event.target.checked)} />
          Show material colors
        </label>
        <p className="project-meta">Quick color guide while choosing. Save the design to see the materials drawn on the photo below.</p>
      </section>

      <section className="panel">
        <h2>1. Choose surfaces</h2>
        {types.map((type) => {
          const items = components.filter((item) => item.type === type);
          const ids = items.map((item) => item.id);
          return (
            <div key={type} className="group">
              <label>
                <input
                  type="checkbox"
                  checked={ids.every((id) => picked.includes(id))}
                  onChange={() => togglePick(ids)}
                />
                All {TYPES[type].label.toLowerCase()} ({items.length})
              </label>
              <ul>
                {items.map((item) => {
                  const applied = choice(item);
                  return (
                    <li
                      key={item.id}
                      className={item.id === hoverId ? "active" : undefined}
                      onPointerEnter={() => setHoverId(item.id)}
                      onPointerLeave={() => setHoverId(null)}
                    >
                      <label className="surface">
                        <input type="checkbox" checked={picked.includes(item.id)} onChange={() => togglePick([item.id])} />
                        <span>{item.label}</span>
                        <span className="applied">
                          {applied ? (
                            <>
                              <span className="swatch" style={{ background: applied.option.color }} />
                              {applied.material.name}, {applied.option.name.toLowerCase()}
                            </>
                          ) : (
                            "No material"
                          )}
                        </span>
                      </label>
                    </li>
                  );
                })}
              </ul>
            </div>
          );
        })}
      </section>

      <section className="panel">
        <h2>2. Apply a material</h2>
        {picked.length === 0 && <p>Select one or more surfaces above, or click them on the photo.</p>}
        {picked.length > 0 && (
          <>
            <div className="actions">
              <span>{picked.length} selected.</span>
              <button type="button" onClick={() => apply(null)}>
                Remove material
              </button>
              <button type="button" onClick={() => setPicked([])}>
                Clear selection
              </button>
            </div>
            {suitable.length === 0 && (
              <p className="notice">No single material suits all of these. Select fewer kinds of surface.</p>
            )}
            <ul className="materials">
              {suitable.map((material) => (
                <li key={material.id}>
                  <strong>{material.name}</strong>
                  <p>{material.description}</p>
                  <p className="project-meta">
                    Typical life: {material.durability}. {material.maintenance}
                  </p>
                  <div className="options">
                    {material.options.map((option) => (
                      <button
                        key={option.id}
                        type="button"
                        aria-pressed={picked.every(
                          (id) =>
                            draft.selections[id]?.material_id === material.id &&
                            draft.selections[id]?.option_id === option.id,
                        )}
                        onClick={() => apply(material.id, option.id)}
                      >
                        <span className="swatch" style={{ background: option.color }} />
                        {option.name}
                      </button>
                    ))}
                  </div>
                </li>
              ))}
            </ul>
          </>
        )}
      </section>

      <RedesignPanel
        photo={photo}
        design={designs?.find((item) => item.id === draft.id) ?? null}
        dirty={draft.dirty}
      />
    </>
  );
}

function blank(number: number): Draft {
  return { id: null, name: `Design ${number}`, selections: {}, dirty: false };
}

function opened(design: Design): Draft {
  return { id: design.id, name: design.name, selections: design.selections, dirty: false };
}

function points(component: Component): string {
  return component.polygon.map((point) => point.join(",")).join(" ");
}

function message(cause: unknown, fallback: string): string {
  return cause instanceof ApiError ? cause.message : fallback;
}
