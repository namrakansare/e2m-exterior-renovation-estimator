import { useEffect, useState } from "react";
import { Link, Outlet, useLocation, useOutletContext } from "react-router";
import { Project, getReady, listProjects } from "../api/client";
import { useAuth } from "../auth/AuthGate";
import { message } from "../lib/format";
import { Button } from "../ui/Button";
import "./app.css";

const HEALTH_INTERVAL_MS = 5000;

type Connection = "checking" | "ready" | "unavailable";

export type ShellContext = {
  projects: Project[];
  loading: boolean;
  error: string | null;
  retry: () => void;
  addProject: (project: Project) => void;
  removeProject: (projectId: string) => void;
};

export const useShell = () => useOutletContext<ShellContext>();

export function AppShell() {
  const [connection, setConnection] = useState<Connection>("checking");
  const [projects, setProjects] = useState<Project[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const { pathname } = useLocation();
  const { user, signOut } = useAuth();
  const [signOutError, setSignOutError] = useState<string | null>(null);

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
    if (connection === "ready" && error) {
      setAttempt((current) => current + 1);
    }
    // Only a change in connection should trigger this, not a repeated failure.
  }, [connection]);

  useEffect(() => {
    let cancelled = false;

    async function load() {
      setLoading(true);
      try {
        const body = await listProjects();
        if (!cancelled) {
          setProjects(body);
          setError(null);
        }
      } catch (cause) {
        if (!cancelled) {
          setError(message(cause, "Could not load projects"));
        }
      } finally {
        if (!cancelled) {
          setLoading(false);
        }
      }
    }

    void load();
    return () => {
      cancelled = true;
    };
  }, [attempt]);

  const context: ShellContext = {
    projects,
    loading,
    error,
    retry: () => setAttempt((current) => current + 1),
    addProject: (created) => setProjects((current) => [created, ...current]),
    removeProject: (id) => setProjects((current) => current.filter((item) => item.id !== id)),
  };

  const wide = pathname === "/" || /\/(photos|surfaces|materials|compare)$/.test(pathname);

  return (
    <div className="shell">
      <header className="topbar">
        <Link to="/" className="brand">
          <span className="eyebrow">Exterior renovation</span>
          <strong>Planning workspace</strong>
        </Link>
        <div className="account">
          <p className={`status status-${connection}`}>
            <span className="status-dot" aria-hidden="true" />
            {connection === "checking" && "Checking API"}
            {connection === "ready" && "API connected"}
            {connection === "unavailable" && "API unavailable"}
          </p>
          <span className="account-email">{user.email}</span>
          {signOutError && <span className="bad">{signOutError}</span>}
          <Button
            onClick={() => void signOut().catch((cause) => setSignOutError(message(cause, "Could not sign out")))}
          >
            Sign out
          </Button>
        </div>
      </header>
      <main className={wide ? "wide" : undefined}>
        <Outlet context={context} />
      </main>
    </div>
  );
}
