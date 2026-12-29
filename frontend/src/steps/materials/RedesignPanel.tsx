import { useState } from "react";
import "./redesign.css";
import { Design, Photo, designRenderUrl, imageFileUrl } from "../../api/client";

type Props = { photo: Photo; design: Design | null; dirty: boolean };

export function RedesignPanel({ photo, design, dirty }: Props) {
  const hasMaterials = design !== null && Object.keys(design.selections).length > 0;
  const url = design && hasMaterials ? designRenderUrl(design.id, design.updated_at) : null;

  return (
    <section className="panel redesign">
      <h2>3. See it redesigned</h2>
      <p className="meta">
        Your materials are drawn onto the outlined surfaces only; the rest of the photo is unchanged. It is a flat
        preview, not a photograph of the finished work.
      </p>
      {!url && <p className="notice">Apply a material and save the design to see it here.</p>}
      {url && dirty && <p className="notice">Showing the last saved design. Save to include your changes.</p>}
      {url && <Comparison key={url} photo={photo} after={url} />}
    </section>
  );
}

function Comparison({ photo, after }: { photo: Photo; after: string }) {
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
      <label className="check">
        <input type="checkbox" checked={sideBySide} onChange={(event) => setSideBySide(event.target.checked)} />
        Side by side
      </label>
      {state === "loading" && <p role="status">Drawing the materials…</p>}
      {sideBySide ? (
        <div className="pair">
          <figure>
            {original}
            <figcaption>Original</figcaption>
          </figure>
          <figure>
            {redesigned}
            <figcaption>Redesigned</figcaption>
          </figure>
        </div>
      ) : (
        <>
          <div className="compare" style={{ maxWidth: `calc(65vh * ${photo.width / photo.height})` }}>
            {original}
            {redesigned}
            <span className="compare-divider" style={{ left: `${split}%` }} />
            <span className="compare-tag" style={{ left: "0.5rem" }}>
              Original
            </span>
            <span className="compare-tag" style={{ right: "0.5rem" }}>
              Redesigned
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
      <a href={after} download="redesign.jpg">
        Download redesigned image
      </a>
    </>
  );
}
