import { useEffect, useState } from "react";
import { Design } from "../../api/client";
import { Button } from "../../ui/Button";
import { Dialog } from "../../ui/Dialog";
import { Panel } from "../../ui/Panel";
import { ErrorMessage } from "../../ui/Status";
import { Draft, blank, opened } from "./draft";

type Props = {
  designs: Design[];
  draft: Draft;
  busy: boolean;
  error: string | null;
  onChange: (draft: Draft) => void;
  onSave: (asCopy: boolean) => void;
  onDiscard: () => void;
  onDelete: () => void;
};

export function DesignToolbar({ designs, draft, busy, error, onChange, onSave, onDiscard, onDelete }: Props) {
  const [confirmDelete, setConfirmDelete] = useState(false);
  useEffect(() => setConfirmDelete(false), [draft, busy]);

  return (
    <Panel className="toolbar">
      <label>
        Design
        <select
          value={draft.id ?? ""}
          disabled={draft.dirty || busy}
          onChange={(event) => {
            const next = designs.find((item) => item.id === event.target.value);
            onChange(next ? opened(next) : blank(designs.length + 1));
          }}
        >
          {designs.map((item) => (
            <option key={item.id} value={item.id}>
              {item.name}
            </option>
          ))}
          <option value="">New design</option>
        </select>
      </label>
      <label>
        Name
        <input
          value={draft.name}
          maxLength={80}
          onChange={(event) => onChange({ ...draft, name: event.target.value, dirty: true })}
        />
      </label>
      <div className="actions">
        <Button
          variant="primary"
          disabled={busy || !draft.name.trim() || (!draft.dirty && draft.id !== null)}
          onClick={() => onSave(false)}
        >
          {busy ? "Working…" : "Save design"}
        </Button>
        {draft.id && (
          <Button disabled={busy || !draft.name.trim()} onClick={() => onSave(true)}>
            Save as copy
          </Button>
        )}
        {draft.dirty && (
          <Button disabled={busy} onClick={onDiscard}>
            Discard changes
          </Button>
        )}
        {draft.id && (
          <Button disabled={busy} onClick={() => setConfirmDelete(true)}>
            Delete
          </Button>
        )}
      </div>
      <p className="meta" role="status">
        {draft.dirty ? "Unsaved changes. Save or discard them to switch designs." : draft.id ? "Saved." : "Not saved yet."}
      </p>
      {error && <ErrorMessage>{error}</ErrorMessage>}
      {confirmDelete && (
        <Dialog title="Delete design?" onClose={() => setConfirmDelete(false)}>
          <p className="dialog-message">“{designs.find((item) => item.id === draft.id)?.name}” will be permanently deleted.</p>
          <div className="actions">
            <Button onClick={() => setConfirmDelete(false)}>Cancel</Button>
            <Button variant="primary" onClick={onDelete}>
              Delete design
            </Button>
          </div>
        </Dialog>
      )}
    </Panel>
  );
}
