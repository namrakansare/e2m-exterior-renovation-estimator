import { FormEvent, useEffect, useState } from "react";
import { ApiError, Project, createProject, getReady, listProjects } from "./api/client";
import { EstimateStep } from "./components/EstimateStep";
import { MaterialsStep } from "./components/MaterialsStep";
import { PhotosStep } from "./components/PhotosStep";

const STEPS = [
  { id: "projects", label: "Projects", hint: "Start a renovation plan" },
  { id: "photos", label: "Photos", hint: "Upload exterior views" },
  { id: "surfaces", label: "Surfaces", hint: "Review walls and openings" },
  { id: "materials", label: "Materials", hint: "Choose finishes" },
  { id: "estimate", label: "Estimate", hint: "Quantities and cost" },
  { id: "report", label: "Report", hint: "Share with a contractor" },
] as const;

type StepId = (typeof STEPS)[number]["id"];

const HEALTH_INTERVAL_MS = 5000;

type Connection = "checking" | "ready" | "unavailable";

export function App() {
  const [connection, setConnection] = useState<Connection>("checking");
  const [step, setStep] = useState<StepId>("projects");
  const [projects, setProjects] = useState<Project[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [loadingProjects, setLoadingProjects] = useState(true);
  const [projectsError, setProjectsError] = useState<string | null>(null);
  const [loadAttempt, setLoadAttempt] = useState(0);
  const [name, setName] = useState("");
  const [address, setAddress] = useState("");
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const selected = projects.find((project) => project.id === selectedId) ?? null;
  const activeStep = STEPS.find((item) => item.id === step) ?? STEPS[0];

  useEffect(() => {
    let cancelled = false;
    let timer: number | undefined;

    async function checkReady() {
      let next: Connection = "ready";
      try {
        await getReady();
      } catch {
        next = "unavailable";
      }
      if (!cancelled) {
        setConnection(next);
        timer = window.setTimeout(checkReady, HEALTH_INTERVAL_MS);
      }
    }

    void checkReady();
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, []);

  // Reload the project list once the API comes back after a failed load.
  useEffect(() => {
    if (connection === "ready" && projectsError) {
      setLoadAttempt((current) => current + 1);
    }
    // Only a change in connection should trigger this, not a repeated failure.
  }, [connection]);

  useEffect(() => {
    let cancelled = false;

    async function load() {
      setLoadingProjects(true);
      try {
        const body = await listProjects();
        if (!cancelled) {
          setProjects(body);
          setProjectsError(null);
          setSelectedId((current) => current ?? body[0]?.id ?? null);
        }
      } catch (error) {
        if (!cancelled) {
          setProjectsError(error instanceof ApiError ? error.message : "Could not load projects");
        }
      } finally {
        if (!cancelled) {
          setLoadingProjects(false);
        }
      }
    }

    void load();
    return () => {
      cancelled = true;
    };
  }, [loadAttempt]);

  async function onCreate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSaving(true);
    setFormError(null);
    try {
      const created = await createProject({
        name,
        address: address.trim() ? address : undefined,
      });
      setProjects((current) => [created, ...current]);
      setSelectedId(created.id);
      setName("");
      setAddress("");
      setStep("photos");
    } catch (error) {
      setFormError(error instanceof ApiError ? error.message : "Could not create the project");
    } finally {
      setSaving(false);
    }
  }

  function openStep(next: StepId) {
    if (next !== "projects" && !selected) {
      setStep("projects");
      return;
    }
    setStep(next);
  }

  return (
    <div className="shell">
      <header className="topbar">
        <div>
          <p className="eyebrow">Exterior renovation</p>
          <strong>Planning workspace</strong>
        </div>
        <p className={`status status-${connection}`}>
          <span className="status-dot" aria-hidden="true" />
          {connection === "checking" && "Checking API"}
          {connection === "ready" && "API connected"}
          {connection === "unavailable" && "API unavailable"}
        </p>
      </header>

      <div className="workspace">
        <nav className="sidenav" aria-label="Planning steps">
          {STEPS.map((item, index) => {
            const locked = item.id !== "projects" && !selected;
            return (
              <button
                key={item.id}
                type="button"
                className={item.id === step ? "nav-item active" : "nav-item"}
                aria-current={item.id === step ? "page" : undefined}
                disabled={locked}
                onClick={() => openStep(item.id)}
              >
                <span className="nav-index">{index + 1}</span>
                <span>
                  <span className="nav-label">{item.label}</span>
                  <span className="nav-hint">{locked ? "Select a project first" : item.hint}</span>
                </span>
              </button>
            );
          })}
        </nav>

        <main>
          {step === "projects" ? (
            <section>
              <h1>Projects</h1>
              <p className="lede">Create a house project, then walk through photos, materials, and cost.</p>

              <form className="panel form" onSubmit={onCreate}>
                <label>
                  Project name
                  <input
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
                {formError && <p className="bad">{formError}</p>}
                <button type="submit" disabled={saving || !name.trim()}>
                  {saving ? "Saving…" : "Create project"}
                </button>
              </form>

              <section className="panel" aria-live="polite">
                {loadingProjects && <p>Loading projects…</p>}
                {!loadingProjects && projectsError && (
                  <p className="bad">
                    {projectsError}{" "}
                    <button type="button" onClick={() => setLoadAttempt((current) => current + 1)}>
                      Retry
                    </button>
                  </p>
                )}
                {!loadingProjects && !projectsError && projects.length === 0 && (
                  <p>No projects yet. The first one you create will show up here.</p>
                )}
                {!loadingProjects && projects.length > 0 && (
                  <ul className="project-list">
                    {projects.map((project) => (
                      <li key={project.id}>
                        <button
                          type="button"
                          className={project.id === selectedId ? "project selected" : "project"}
                          onClick={() => setSelectedId(project.id)}
                        >
                          <span className="project-name">{project.name}</span>
                          <span className="project-meta">
                            {project.address || "No address"} · {formatDate(project.created_at)}
                          </span>
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </section>
            </section>
          ) : (
            <section>
              <p className="eyebrow">{selected?.name}</p>
              <h1>{activeStep.label}</h1>
              <p className="lede">{activeStep.hint}</p>
              {step === "photos" && selected ? (
                <PhotosStep key={selected.id} projectId={selected.id} />
              ) : step === "materials" && selected ? (
                <MaterialsStep key={selected.id} projectId={selected.id} />
              ) : step === "estimate" && selected ? (
                <EstimateStep key={selected.id} projectId={selected.id} />
              ) : (
                <section className="panel">
                  <p>This step is not built yet. The selected project stays available while you move between steps.</p>
                  {selected?.address && <p className="project-meta">{selected.address}</p>}
                </section>
              )}
            </section>
          )}
        </main>
      </div>
    </div>
  );
}

function formatDate(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    return value;
  }
  return date.toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
}
