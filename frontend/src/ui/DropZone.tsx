import { DragEvent, useEffect, useState } from "react";
import "./dropzone.css";

type Props = {
  accept: string[];
  disabled?: boolean;
  title: string;
  hint: string;
  onFiles: (files: File[]) => void;
};

/** Takes files by drag and drop, or from the file picker by click or keyboard. */
export function DropZone({ accept, disabled, title, hint, onFiles }: Props) {
  const [over, setOver] = useState(false);

  // A file dropped beside the zone would otherwise replace the app with that file.
  useEffect(() => {
    const ignore = (event: Event) => event.preventDefault();
    window.addEventListener("dragover", ignore);
    window.addEventListener("drop", ignore);
    return () => {
      window.removeEventListener("dragover", ignore);
      window.removeEventListener("drop", ignore);
    };
  }, []);

  function give(list: FileList | null) {
    const files = Array.from(list ?? []);
    if (files.length > 0 && !disabled) {
      onFiles(files);
    }
  }

  function onDragOver(event: DragEvent) {
    event.preventDefault();
    setOver(!disabled);
  }

  return (
    <label
      className={["dropzone", over && "over", disabled && "disabled"].filter(Boolean).join(" ")}
      onDragEnter={onDragOver}
      onDragOver={onDragOver}
      onDragLeave={(event) => {
        // Moving onto a child also fires this; only leaving the zone counts.
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
          setOver(false);
        }
      }}
      onDrop={(event) => {
        event.preventDefault();
        setOver(false);
        give(event.dataTransfer.files);
      }}
    >
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <path d="M12 16V4m0 0 4.5 4.5M12 4 7.5 8.5M4 15v3a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-3" />
      </svg>
      <strong>{title}</strong>
      <span>
        or <u>browse your files</u>
      </span>
      <small>{hint}</small>
      <input
        className="sr-only"
        type="file"
        multiple
        accept={accept.join(",")}
        disabled={disabled}
        onChange={(event) => {
          give(event.target.files);
          event.target.value = ""; // lets the same file be chosen again
        }}
      />
    </label>
  );
}
