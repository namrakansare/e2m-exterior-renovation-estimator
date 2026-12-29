import { useEffect, useState } from "react";
import { Component, ComponentType, Photo, createDesign, deleteDesign, updateDesign } from "../../api/client";
import { useBlockNext } from "../../flow/FlowLayout";
import { useFlow } from "../../flow/FlowProvider";
import { useUnsavedWarning } from "../../flow/useUnsavedWarning";
import { message } from "../../lib/format";
import { TYPES, area, points } from "../../lib/surfaces";
import { Panel } from "../../ui/Panel";
import { Segmented } from "../../ui/Segmented";
import { PhotoPicker } from "../../ui/PhotoPicker";
import { PhotoStage } from "../../ui/PhotoStage";
import { DesignToolbar } from "./DesignToolbar";
import { Draft, blank, opened, unsaved } from "./draft";
import { MaterialCatalog } from "./MaterialCatalog";
import { RedesignPanel } from "./RedesignPanel";
import { SurfaceList } from "./SurfaceList";
import "../surfaces.css";
import "./materials.css";

export function DesignEditor({ photo }: { photo: Photo }) {
  const flow = useFlow();
  const { materials, designs, designId, usablePhotos, photos, select } = flow;
  const components = photo.result?.components ?? [];
  const [draft, setDraft] = useState<Draft>(() => {
    const kept = unsaved.get(photo.id);
    // Without unsaved work, open the design in use, or else the latest one.
    const saved = designs.find((item) => item.id === designId) ?? flow.design ?? designs[designs.length - 1];
    return kept ?? (saved ? opened(saved) : blank(1));
  });
  const [picked, setPicked] = useState<string[]>([]);
  const [hoverId, setHoverId] = useState<string | null>(null);
  const [preview, setPreview] = useState(true);
  const [view, setView] = useState<"surfaces" | "redesigned">("surfaces");
  const [tab, setTab] = useState<"surfaces" | "materials">("surfaces");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useBlockNext(draft.dirty ? "Save or discard your design first" : null);
  useUnsavedWarning(draft.dirty);

  useEffect(() => {
    if (draft.dirty) {
      unsaved.set(photo.id, draft);
    } else {
      unsaved.delete(photo.id);
    }
  }, [photo.id, draft]);

  // The design open here is the one the later steps cost.
  useEffect(() => {
    if (draft.id) {
      select(photo.id, draft.id);
    }
  }, [draft.id]);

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
    setView("surfaces");
  }

  async function run(action: () => Promise<void>, fallback: string) {
    setBusy(true);
    setError(null);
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
      flow.setDesigns(
        photo.id,
        designs.some((item) => item.id === saved.id)
          ? designs.map((item) => (item.id === saved.id ? saved : item))
          : [...designs, saved],
      );
      // Forget the unsaved copy now, in case the user has already left this step.
      unsaved.delete(photo.id);
      setDraft(opened(saved));
      select(photo.id, saved.id);
      setView("redesigned");
    }, "Could not save the design");
  }

  function remove() {
    void run(async () => {
      await deleteDesign(draft.id as string);
      const rest = designs.filter((item) => item.id !== draft.id);
      flow.setDesigns(photo.id, rest);
      setDraft(rest.length ? opened(rest[rest.length - 1]) : blank(1));
    }, "Could not delete the design");
  }

  function discard() {
    const saved = designs.find((item) => item.id === draft.id) ?? designs[designs.length - 1];
    setDraft(saved ? opened(saved) : blank(1));
  }

  return (
    <>
      <DesignToolbar
        designs={designs}
        draft={draft}
        busy={busy}
        error={error}
        onChange={setDraft}
        onSave={save}
        onDiscard={discard}
        onDelete={remove}
      />

      <div className="design-layout">
        <Panel className="canvas">
          <div className="canvas-bar">
            <Segmented
              label="Photo view"
              value={view}
              options={[
                { value: "surfaces", label: "Select surfaces" },
                { value: "redesigned", label: "Redesigned" },
              ]}
              onChange={setView}
            />
            <PhotoPicker
              all={photos}
              photos={usablePhotos}
              selectedId={photo.id}
              onSelect={select}
              disabled={draft.dirty || busy}
            />
          </div>

          {view === "redesigned" ? (
            <RedesignPanel
              photo={photo}
              design={designs.find((item) => item.id === draft.id) ?? null}
              dirty={draft.dirty}
            />
          ) : (
            <>
              <PhotoStage photo={photo} fit>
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
                    onClick={() => {
                      togglePick([item.id]);
                      setTab("materials");
                    }}
                    onPointerEnter={() => setHoverId(item.id)}
                    onPointerLeave={() => setHoverId(null)}
                  >
                    <title>{item.label}</title>
                  </polygon>
                ))}
              </PhotoStage>
              <div className="canvas-note">
                <p className="meta">Click surfaces to select them. Save to see the materials.</p>
                <label className="check">
                  <input type="checkbox" checked={preview} onChange={(event) => setPreview(event.target.checked)} />
                  Show material colors
                </label>
              </div>
            </>
          )}
        </Panel>

        <div className="inspector">
          <Segmented
            label="Design controls"
            value={tab}
            options={[
              { value: "surfaces", label: "1. Surfaces" },
              { value: "materials", label: picked.length ? `2. Materials (${picked.length})` : "2. Materials" },
            ]}
            onChange={setTab}
          />

          {tab === "surfaces" ? (
            <SurfaceList
              components={components}
              types={types}
              picked={picked}
              hoverId={hoverId}
              choice={choice}
              onToggle={togglePick}
              onHover={setHoverId}
            />
          ) : (
            <MaterialCatalog
              materials={suitable}
              picked={picked}
              selections={draft.selections}
              onApply={apply}
              onClear={() => setPicked([])}
            />
          )}
        </div>
      </div>
    </>
  );
}
