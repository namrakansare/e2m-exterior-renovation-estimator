import { Link } from "react-router";
import { Progress, STEPS, StepPath } from "./steps";
import "./flow.css";

type Props = { projectId: string; progress: Progress; current: StepPath; search: string };

export function StepBar({ projectId, progress, current, search }: Props) {
  const position = STEPS.findIndex((step) => step.path === current);
  return (
    <nav className="stepbar" aria-label="Planning steps">
      <ol>
        {STEPS.map((step, index) => {
          const active = step.path === current;
          const locked = !active && !step.isUnlocked(progress);
          const done = !locked && step.isDone(progress);
          const state = active ? "current" : locked ? "locked" : done ? "done" : "open";
          const body = (
            <>
              <span className="step-marker" aria-hidden="true">
                {done && !active ? "✓" : index + 1}
              </span>
              <span className="step-label">{step.label}</span>
              {step.optional && !locked && <span className="step-note">Optional</span>}
              {locked && <span className="step-note">{step.requirement}</span>}
              {done && <span className="sr-only"> (done)</span>}
            </>
          );
          return (
            <li key={step.path} className={`step step-${state}`}>
              {locked ? (
                <span className="step-body" aria-disabled="true" title={step.requirement}>
                  {body}
                </span>
              ) : (
                <Link
                  className="step-body"
                  to={{ pathname: `/projects/${projectId}/${step.path}`, search }}
                  aria-current={active ? "step" : undefined}
                >
                  {body}
                </Link>
              )}
            </li>
          );
        })}
      </ol>
      <p className="step-count">
        Step {position + 1} of {STEPS.length}: {STEPS[position].label}
      </p>
    </nav>
  );
}
