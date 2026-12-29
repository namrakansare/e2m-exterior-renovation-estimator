import { ReactNode } from "react";
import "./split.css";

/** Two columns that fit in the window: a wide one for the photo and a narrow one beside it. */
export function Split({ narrow, children }: { narrow: "left" | "right"; children: ReactNode }) {
  return <div className={`split split-narrow-${narrow}`}>{children}</div>;
}
