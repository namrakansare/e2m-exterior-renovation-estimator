import { Photo, imageFileUrl } from "../api/client";
import "./ui.css";

type Props = {
  /** Every photo of the project, newest first; used to number them the same way everywhere. */
  all: Photo[];
  photos?: Photo[];
  selectedId: string;
  onSelect: (id: string) => void;
  disabled?: boolean;
  caption?: (photo: Photo) => string;
};

export function PhotoPicker({ all, photos = all, selectedId, onSelect, disabled, caption }: Props) {
  if (photos.length < 2 && !caption) {
    return null;
  }
  return (
    <ul className="thumbs">
      {photos.map((photo) => (
        <li key={photo.id}>
          <button
            type="button"
            className={photo.id === selectedId ? "thumb selected" : "thumb"}
            aria-pressed={photo.id === selectedId}
            disabled={disabled && photo.id !== selectedId}
            onClick={() => onSelect(photo.id)}
          >
            <img src={imageFileUrl(photo.id)} alt={`Photo ${all.length - all.findIndex((item) => item.id === photo.id)}`} />
            {caption && <span>{caption(photo)}</span>}
          </button>
        </li>
      ))}
    </ul>
  );
}
