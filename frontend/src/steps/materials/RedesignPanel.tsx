import { ReactNode, useEffect, useState } from "react";
import "./redesign.css";
import { Design, Photo, designRenderUrl, enhanceDesign, imageFileUrl } from "../../api/client";
import { message } from "../../lib/format";

type Props = { photo: Photo; design: Design | null; dirty: boolean };

export function RedesignPanel({ photo, design, dirty }: Props) {
  const hasMaterials = design !== null && Object.keys(design.selections).length > 0;
  const url = design && hasMaterials ? designRenderUrl(design.id, design.updated_at) : null;

  return (
    <div className="redesign">
      {!url && <p className="notice">Apply a material and save the design to see it here.</p>}
      {url && dirty && <p className="notice">Showing the last saved design. Save to include your changes.</p>}
      {design && url && <Preview key={url} photo={photo} designId={design.id} flat={url} dirty={dirty} />}
    </div>
  );
}

function Preview({ photo, designId, flat, dirty }: { photo: Photo; designId: string; flat: string; dirty: boolean }) {
  const [picture, setPicture] = useState<Blob | null>(null);
  const [enhanced, setEnhanced] = useState<string | null>(null);
  const [showEnhanced, setShowEnhanced] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!picture) return;
    const address = URL.createObjectURL(picture);
    setEnhanced(address);
    return () => URL.revokeObjectURL(address);
  }, [picture]);

  async function enhance() {
    setBusy(true);
    setError(null);
    try {
      setPicture(await enhanceDesign(designId));
      setShowEnhanced(true);
    } catch (reason) {
      setError(message(reason, "Could not create the AI image."));
    } finally {
      setBusy(false);
    }
  }

  const ai = showEnhanced && enhanced !== null;
  return (
    <>
      <p className="meta">
        {ai
          ? "An AI illustration. Shapes, textures and colors may differ from the real materials."
          : "A flat preview drawn on the outlined surfaces only, not a photograph of the finished work."}
      </p>
      {busy && <p role="status">Enhancing with AI. This can take a minute…</p>}
      {error && (
        <p className="bad" role="alert">
          {error}
        </p>
      )}
      <Comparison
        photo={photo}
        after={ai ? enhanced : flat}
        label={ai ? "AI illustration" : "Redesigned"}
        action={
          enhanced ? (
            <button type="button" onClick={() => setShowEnhanced(!showEnhanced)}>
              {showEnhanced ? "Show flat preview" : "Show AI image"}
            </button>
          ) : (
            <button type="button" onClick={enhance} disabled={busy || dirty}>
              AI Enhance
            </button>
          )
        }
      />
    </>
  );
}

type ComparisonProps = { photo: Photo; after: string; label: string; action: ReactNode };

function Comparison({ photo, after, label, action }: ComparisonProps) {
  const [split, setSplit] = useState(50);
  const [sideBySide, setSideBySide] = useState(false);
  const [state, setState] = useState<"loading" | "ready" | "failed">("loading");
  const original = <img src={imageFileUrl(photo.id)} alt="Original house" width={photo.width} height={photo.height} />;
  const redesigned = (
    <img
      className="after"
      src={after}
      alt="Redesigned house"
      onLoad={() => setState("ready")}
      onError={() => setState("failed")}
      style={sideBySide ? { position: "static" } : { clipPath: `inset(0 0 0 ${split}%)` }}
    />
  );

  if (state === "failed") {
    return (
      <p className="bad" role="alert">
        Could not create the redesigned image.{" "}
        <button type="button" onClick={() => setState("loading")}>
          Retry
        </button>
      </p>
    );
  }
  return (
    <>
      <div className="redesign-bar">
        <label className="check">
          <input type="checkbox" checked={sideBySide} onChange={(event) => setSideBySide(event.target.checked)} />
          Side by side
        </label>
        {action}
        <a href={after} download={label === "Redesigned" ? "redesign.jpg" : "redesign-ai.jpg"}>
          Download image
        </a>
      </div>
      {state === "loading" && <p role="status">Drawing the materials…</p>}
      {sideBySide ? (
        <div className="pair">
          <figure>
            {original}
            <figcaption>Original</figcaption>
          </figure>
          <figure>
            {redesigned}
            <figcaption>{label}</figcaption>
          </figure>
        </div>
      ) : (
        <>
          <div className="compare" style={{ maxWidth: `calc((var(--stage-height, 65vh) - 2rem) * ${photo.width / photo.height})` }}>
            {original}
            {redesigned}
            <span className="compare-divider" style={{ left: `${split}%` }} />
            <span className="compare-tag" style={{ left: "0.5rem" }}>
              Original
            </span>
            <span className="compare-tag" style={{ right: "0.5rem" }}>
              {label}
            </span>
          </div>
          <input
            className="slider"
            type="range"
            min={0}
            max={100}
            value={split}
            aria-label="Compare original and redesigned"
            onChange={(event) => setSplit(Number(event.target.value))}
          />
        </>
      )}
    </>
  );
}
