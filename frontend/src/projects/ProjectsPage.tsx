import { useEffect, useState } from "react";
import { useNavigate } from "react-router";
import { ProjectSummary, deleteProject, getDashboard } from "../api/client";
import { useShell } from "../app/AppShell";
import { message } from "../lib/format";
import { Button } from "../ui/Button";
import { Dialog } from "../ui/Dialog";
import { Panel } from "../ui/Panel";
import { ErrorMessage, Loading } from "../ui/Status";
import { NewProjectDialog } from "./NewProjectDialog";
import { ProjectCard } from "./ProjectCard";
import "./projects.css";

function TrashIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      width="18"
      height="18"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6M10 11v5M14 11v5" />
    </svg>
  );
}

export function ProjectsPage() {
  const { addProject, removeProject } = useShell();
  const navigate = useNavigate();
  const [summaries, setSummaries] = useState<ProjectSummary[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [creating, setCreating] = useState(false);
  // The project the user is being asked about.
  const [doomed, setDoomed] = useState<ProjectSummary | null>(null);
  const [deleting, setDeleting] = useState<string | null>(null);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  async function onDelete({ id }: ProjectSummary) {
    setDoomed(null);
    setDeleting(id);
    setDeleteError(null);
    try {
      await deleteProject(id);
      removeProject(id);
      setSummaries((current) => current && current.filter((item) => item.id !== id));
    } catch (cause) {
      setDeleteError(message(cause, "Could not delete the project"));
    } finally {
      setDeleting(null);
    }
  }

  useEffect(() => {
    let cancelled = false;
    setError(null);
    getDashboard()
      .then((body) => !cancelled && setSummaries(body))
      .catch((cause) => !cancelled && setError(message(cause, "Could not load your projects")));
    return () => {
      cancelled = true;
    };
  }, [attempt]);

  return (
    <Panel aria-live="polite">
      <header className="projects-header">
        <h1>My projects</h1>
        <Button className="btn-new" onClick={() => setCreating(true)}>
          + New project
        </Button>
      </header>

      {error && <ErrorMessage onRetry={() => setAttempt((current) => current + 1)}>{error}</ErrorMessage>}
      {deleteError && <ErrorMessage>{deleteError}</ErrorMessage>}
      {!error && !summaries && <Loading>Loading projects…</Loading>}
      {summaries?.length === 0 && <p>No projects yet. Choose “+ New project” to start.</p>}
      {summaries && summaries.length > 0 && (
        <ul className="project-grid">
          {summaries.map((summary) => (
            <li key={summary.id} className="project-item">
              <ProjectCard summary={summary} />
              <Button
                variant="danger"
                className="project-delete"
                aria-label={`Delete ${summary.name}`}
                title={deleting === summary.id ? "Deleting…" : "Delete project"}
                disabled={deleting !== null}
                onClick={() => setDoomed(summary)}
              >
                <TrashIcon />
              </Button>
            </li>
          ))}
        </ul>
      )}

      {doomed && (
        <Dialog title="Delete project?" onClose={() => setDoomed(null)}>
          <p className="dialog-message">
            “{doomed.name}” and all its photos, designs and estimates will be permanently deleted.
          </p>
          <div className="actions">
            <Button onClick={() => setDoomed(null)}>Cancel</Button>
            <Button variant="danger" onClick={() => void onDelete(doomed)}>
              Delete project
            </Button>
          </div>
        </Dialog>
      )}

      {creating && (
        <NewProjectDialog
          onClose={() => setCreating(false)}
          onCreated={(created) => {
            addProject(created);
            void navigate(`/projects/${created.id}/photos`);
          }}
        />
      )}
    </Panel>
  );
}
