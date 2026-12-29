import { ReactNode, useEffect, useId, useRef } from "react";
import "./ui.css";

type Props = { title: string; onClose: () => void; children: ReactNode };

/** A modal window. The native element keeps focus inside and closes on Esc. */
export function Dialog({ title, onClose, children }: Props) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();

  useEffect(() => {
    if (ref.current && !ref.current.open) {
      ref.current.showModal();
    }
  }, []);

  return (
    <dialog ref={ref} className="dialog" aria-labelledby={titleId} onClose={onClose}>
      <h2 id={titleId}>{title}</h2>
      {children}
    </dialog>
  );
}
