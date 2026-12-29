import { ReactNode, createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import { useSearchParams } from "react-router";
import {
  Design,
  Estimate,
  Material,
  Photo,
  Project,
  Rates,
  getEstimate,
  getRates,
  listDesigns,
  listImages,
  listMaterials,
} from "../api/client";
import { message } from "../lib/format";
import { ErrorMessage, Loading } from "../ui/Status";
import { Progress } from "./steps";

const POLL_MS = 2000;

export type EstimateState =
  | { status: "none" }
  | { status: "loading" }
  | { status: "ready"; value: Estimate }
  | { status: "failed"; message: string };

type Data = { materials: Material[]; photos: Photo[]; designs: Record<string, Design[]>; rates: Rates };

export type Flow = {
  project: Project;
  materials: Material[];
  /** Newest first. */
  photos: Photo[];
  /** Photos with detected surfaces. */
  usablePhotos: Photo[];
  designsByPhoto: Record<string, Design[]>;
  /** The photo every step works on. */
  photo: Photo | null;
  /** All saved designs of that photo, oldest first. */
  designs: Design[];
  /** Those with at least one material, which is what can be costed. */
  costedDesigns: Design[];
  /** The design being costed and reported. */
  design: Design | null;
  /** The design named in the URL, if any. */
  designId: string | null;
  rates: Rates;
  estimate: EstimateState;
  progress: Progress;
  select: (photoId: string, designId?: string | null) => void;
  /** Adds an uploaded photo, and shows it unless told not to. */
  addPhoto: (photo: Photo, show?: boolean) => void;
  setPhoto: (photo: Photo) => void;
  /** Forgets a deleted photo and its designs. */
  removePhoto: (photoId: string) => void;
  setDesigns: (photoId: string, designs: Design[]) => void;
  setRates: (rates: Rates) => void;
  reloadPhotos: () => void;
  retryEstimate: () => void;
};

const FlowContext = createContext<Flow | null>(null);

export function useFlow(): Flow {
  const flow = useContext(FlowContext);
  if (!flow) {
    throw new Error("useFlow must be used inside FlowProvider");
  }
  return flow;
}

export function isUsable(photo: Photo): boolean {
  return Boolean(photo.result?.usable && photo.result.components.length > 0);
}

export function isWorking(photo: Photo): boolean {
  return photo.status === "pending" || photo.status === "processing";
}

const hasMaterials = (design: Design) => Object.keys(design.selections).length > 0;

function newest(designs: Design[]): Design | undefined {
  return [...designs].sort((a, b) => b.updated_at.localeCompare(a.updated_at))[0];
}

/** Loads a project's data once and shares it between the steps. */
export function FlowProvider({ project, children }: { project: Project; children: ReactNode }) {
  const [params, setParams] = useSearchParams();
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [poll, setPoll] = useState(0);
  const [version, setVersion] = useState(0);
  const [fetched, setFetched] = useState<{ key: string; state: EstimateState } | null>(null);
  // A list requested before a deletion can arrive after it.
  const removed = useRef(new Set<string>());

  useEffect(() => {
    let cancelled = false;
    setError(null);
    async function load() {
      const [catalog, photos, saved] = await Promise.all([
        listMaterials(),
        listImages(project.id),
        getRates(project.id),
      ]);
      const lists = await Promise.all(photos.map((photo) => listDesigns(photo.id)));
      const designs = Object.fromEntries(photos.map((photo, index) => [photo.id, lists[index]]));
      return { materials: catalog.materials, photos, designs, rates: saved.rates };
    }
    load()
      .then((body) => !cancelled && setData(body))
      .catch((cause) => !cancelled && setError(message(cause, "Could not load the project")));
    return () => {
      cancelled = true;
    };
  }, [project.id, attempt]);

  // Follow the analysis until no photo is waiting.
  const working = data?.photos.some(isWorking) ?? false;
  useEffect(() => {
    if (!working) {
      return;
    }
    let cancelled = false;
    const timer = window.setTimeout(async () => {
      try {
        const photos = (await listImages(project.id)).filter((item) => !removed.current.has(item.id));
        if (!cancelled) {
          // A photo uploaded while this request was on its way is not in the reply; keep it.
          setData(
            (current) =>
              current && {
                ...current,
                photos: [...current.photos.filter((old) => !photos.some((item) => item.id === old.id)), ...photos],
              },
          );
        }
      } catch {
        // The next round tries again; the header shows when the API is down.
      }
      if (!cancelled) {
        setPoll((current) => current + 1);
      }
    }, POLL_MS);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [project.id, working, poll]);

  const photos = data?.photos ?? [];
  const usablePhotos = photos.filter(isUsable);
  const lastCosted = newest(Object.values(data?.designs ?? {}).flat().filter(hasMaterials));
  const photo =
    photos.find((item) => item.id === params.get("photo")) ??
    photos.find((item) => item.id === lastCosted?.image_id) ??
    usablePhotos[0] ??
    photos[0] ??
    null;
  const designs = (photo && data?.designs[photo.id]) || [];
  const costedDesigns = designs.filter(hasMaterials);
  const designId = params.get("design");
  const design = costedDesigns.find((item) => item.id === designId) ?? newest(costedDesigns) ?? null;
  const rates = data?.rates ?? {};

  const select = useCallback(
    (photoId: string, nextDesignId?: string | null) => {
      // Read the address bar, so that two updates in a row do not undo each other.
      const next = new URLSearchParams(window.location.search);
      const before = next.toString();
      if (next.get("photo") !== photoId) {
        next.delete("design");
      }
      next.set("photo", photoId);
      if (nextDesignId) {
        next.set("design", nextDesignId);
      }
      if (next.toString() !== before) {
        setParams(next, { replace: true });
      }
    },
    [setParams],
  );

  // Keep the chosen photo in the URL, so a refresh or a new design does not switch it.
  useEffect(() => {
    if (photo && params.get("photo") !== photo.id) {
      select(photo.id);
    }
  }, [photo?.id, params, select]);

  const estimateKey =
    design && photo?.measurement
      ? JSON.stringify([design.id, design.updated_at, photo.measurement, rates, version])
      : null;

  useEffect(() => {
    if (!estimateKey || !design) {
      return;
    }
    let cancelled = false;
    getEstimate(design.id)
      .then((value): EstimateState => ({ status: "ready", value }))
      .catch((cause): EstimateState => ({ status: "failed", message: message(cause, "Could not calculate the estimate") }))
      .then((state) => !cancelled && setFetched({ key: estimateKey, state }));
    return () => {
      cancelled = true;
    };
  }, [estimateKey]);

  if (error) {
    return <ErrorMessage onRetry={() => setAttempt((current) => current + 1)}>{error}</ErrorMessage>;
  }
  if (!data) {
    return <Loading>Loading the project…</Loading>;
  }

  const estimate: EstimateState = !estimateKey
    ? { status: "none" }
    : fetched?.key === estimateKey
      ? fetched.state
      : { status: "loading" };

  const flow: Flow = {
    project,
    materials: data.materials,
    photos,
    usablePhotos,
    designsByPhoto: data.designs,
    photo,
    designs,
    costedDesigns,
    design,
    designId,
    rates,
    estimate,
    progress: {
      hasPhoto: photos.length > 0,
      hasSurfaces: photo !== null && isUsable(photo),
      hasDesign: costedDesigns.length > 0,
      measured: Boolean(photo?.measurement),
      hasEstimate: estimate.status === "ready",
    },
    select,
    addPhoto: (added, show = true) => {
      setData((current) => current && { ...current, photos: [added, ...current.photos] });
      if (show) {
        select(added.id);
      }
    },
    setPhoto: (saved) =>
      setData(
        (current) =>
          current && { ...current, photos: current.photos.map((item) => (item.id === saved.id ? saved : item)) },
      ),
    removePhoto: (photoId) => {
      removed.current.add(photoId);
      setData((current) => {
        if (!current) {
          return current;
        }
        const { [photoId]: _, ...designs } = current.designs;
        return { ...current, designs, photos: current.photos.filter((item) => item.id !== photoId) };
      });
    },
    setDesigns: (photoId, next) =>
      setData((current) => current && { ...current, designs: { ...current.designs, [photoId]: next } }),
    setRates: (next) => setData((current) => current && { ...current, rates: next }),
    reloadPhotos: () => {
      listImages(project.id)
        .then((next) => setData((current) => current && { ...current, photos: next }))
        .catch(() => setAttempt((current) => current + 1));
    },
    retryEstimate: () => setVersion((current) => current + 1),
  };

  return <FlowContext.Provider value={flow}>{children}</FlowContext.Provider>;
}
