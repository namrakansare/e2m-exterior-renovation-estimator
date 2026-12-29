import { FormEvent, useState } from "react";
import { Project, createProject } from "../api/client";
import { message } from "../lib/format";
import { Button } from "../ui/Button";
import { Dialog } from "../ui/Dialog";
import { ErrorMessage } from "../ui/Status";
import "./projects.css";

type Props = { onClose: () => void; onCreated: (project: Project) => void };

export function NewProjectDialog({ onClose, onCreated }: Props) {
  const [name, setName] = useState("");
  const [address, setAddress] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSaving(true);
    setError(null);
    try {
      onCreated(await createProject({ name, address: address.trim() ? address : undefined }));
    } catch (cause) {
      setError(message(cause, "Could not create the project"));
      setSaving(false);
    }
  }

  return (
    <Dialog title="New project" onClose={onClose}>
      <form className="project-form" onSubmit={onSubmit}>
        <label>
          Project name
          <input
            autoFocus
            value={name}
            onChange={(event) => setName(event.target.value)}
            maxLength={120}
            required
            placeholder="Front elevation, Oak Street"
          />
        </label>
        <label>
          Address
          <input
            value={address}
            onChange={(event) => setAddress(event.target.value)}
            maxLength={240}
            placeholder="Optional"
          />
        </label>
        {error && <ErrorMessage>{error}</ErrorMessage>}
        <div className="actions">
          <Button type="submit" variant="primary" disabled={saving || !name.trim()}>
            {saving ? "Saving…" : "Create project"}
          </Button>
          <Button onClick={onClose}>Cancel</Button>
        </div>
      </form>
    </Dialog>
  );
}
