import { ReactNode, Ref } from "react";
import { Photo, imageFileUrl } from "../api/client";
import "./ui.css";

type Props = {
  photo: Photo;
  /** Cap by height so a portrait photo stays in view. */
  fit?: boolean;
  stageRef?: Ref<HTMLDivElement>;
  /** SVG shapes, in coordinates from 0 to 1 across the photo. */
  children?: ReactNode;
  /** HTML placed over the photo, such as draggable handles. */
  overlay?: ReactNode;
};

export function PhotoStage({ photo, fit, stageRef, children, overlay }: Props) {
  return (
    <div
      className={fit ? "stage fit" : "stage"}
      ref={stageRef}
      style={fit ? { maxWidth: `calc(var(--stage-height, 65vh) * ${photo.width / photo.height})` } : undefined}
    >
      <img src={imageFileUrl(photo.id)} alt="House exterior" width={photo.width} height={photo.height} />
      <svg viewBox="0 0 1 1" preserveAspectRatio="none" aria-hidden="true">
        {children}
      </svg>
      {overlay}
    </div>
  );
}
