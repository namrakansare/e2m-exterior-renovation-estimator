import { Link, useLocation, useParams } from "react-router";
import { Progress, STEPS, StepPath } from "./steps";
import "./flow.css";

type Props = { current: StepPath; progress: Progress; blocked: string | null };

export function StepFooter({ current, progress, blocked }: Props) {
  const { search } = useLocation();
  const { projectId } = useParams();
  const index = STEPS.findIndex((step) => step.path === current);
  const back = STEPS[index - 1];
  const next = STEPS[index + 1];
  const reason = blocked ?? (next && !next.isUnlocked(progress) ? next.requirement : null);
  return (
    <footer className="step-footer">
      {back ? (
        <Link className="btn btn-secondary" to={{ pathname: `/projects/${projectId}/${back.path}`, search }}>
          ← Back: {back.label}
        </Link>
      ) : (
        <Link className="btn btn-secondary" to="/">
          ← My projects
        </Link>
      )}
      <span className="step-reason" role="status">
        {next && reason}
      </span>
      {next &&
        (reason ? (
          <span className="btn btn-primary" aria-disabled="true">
            Next: {next.label} →
          </span>
        ) : (
          <Link className="btn btn-primary" to={{ pathname: `/projects/${projectId}/${next.path}`, search }}>
            Next: {next.label} →
          </Link>
        ))}
    </footer>
  );
}
