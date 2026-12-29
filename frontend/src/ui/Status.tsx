import { ReactNode } from "react";
import { Link, useLocation, useParams } from "react-router";
import { Button } from "./Button";
import "./ui.css";

export function Loading({ children }: { children: ReactNode }) {
  return (
    <p className="panel" role="status">
      {children}
    </p>
  );
}

export function ErrorMessage({ children, onRetry }: { children: ReactNode; onRetry?: () => void }) {
  return (
    <div className="error bad" role="alert">
      <span>{children}</span>
      {onRetry && <Button onClick={onRetry}>Retry</Button>}
    </div>
  );
}

/** What is missing, with a link to the step that provides it. */
export function EmptyState({ children, step, action }: { children: ReactNode; step?: string; action?: string }) {
  const { search } = useLocation();
  const { projectId } = useParams();
  return (
    <section className="panel empty">
      <p>{children}</p>
      {step && (
        <Link className="btn btn-secondary" to={{ pathname: `/projects/${projectId}/${step}`, search }}>
          {action}
        </Link>
      )}
    </section>
  );
}
