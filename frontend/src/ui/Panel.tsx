import { HTMLAttributes } from "react";
import "./ui.css";

export function Panel({ className, ...props }: HTMLAttributes<HTMLElement>) {
  return <section className={className ? `panel ${className}` : "panel"} {...props} />;
}
