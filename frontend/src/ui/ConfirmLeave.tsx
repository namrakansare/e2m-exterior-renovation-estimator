import { Button } from "./Button";
import "./ui.css";

export function ConfirmLeave({ message, onStay, onLeave }: { message: string; onStay: () => void; onLeave: () => void }) {
  return (
    <div className="confirm-leave" role="alertdialog" aria-label="Unsaved changes">
      <span>{message}</span>
      <Button variant="primary" autoFocus onClick={onStay}>
        Stay here
      </Button>
      <Button onClick={onLeave}>Leave without saving</Button>
    </div>
  );
}
