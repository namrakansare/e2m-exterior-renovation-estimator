import { useEffect, useState } from "react";
import { useNavigate } from "react-router";
import { ProjectSummary, getDashboard } from "../api/client";
import { useShell } from "../app/AppShell";
import { message } from "../lib/format";
import { Button } from "../ui/Button";
import { Panel } from "../ui/Panel";
import { ErrorMessage, Loading } from "../ui/Status";
import { NewProjectDialog } from "./NewProjectDialog";
import { ProjectCard } from "./ProjectCard";
import "./projects.css";

export function ProjectsPage() {
  const { addProject } = useShell();
  const navigate = useNavigate();
  const [summaries, setSummaries] = useState<ProjectSummary[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [creating, setCreating] = useState(false);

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
      {!error && !summaries && <Loading>Loading projects…</Loading>}
      {summaries?.length === 0 && <p>No projects yet. Choose “+ New project” to start.</p>}
      {summaries && summaries.length > 0 && (
        <ul className="project-grid">
          {summaries.map((summary) => (
            <li key={summary.id}>
              <ProjectCard summary={summary} />
            </li>
          ))}
        </ul>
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
