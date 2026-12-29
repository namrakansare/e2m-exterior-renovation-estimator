import { createContext, useContext, useEffect, useState } from "react";
import { Navigate, Outlet, useLocation } from "react-router";
import { Loading } from "../ui/Status";
import { useFlow } from "./FlowProvider";
import { StepBar } from "./StepBar";
import { StepFooter } from "./StepFooter";
import { STEPS, furthestStep } from "./steps";

const BlockContext = createContext<(reason: string | null) => void>(() => {});

/** Lets a step hold back the Next button, with the reason shown beside it. */
export function useBlockNext(reason: string | null) {
  const block = useContext(BlockContext);
  useEffect(() => {
    block(reason);
    return () => block(null);
  }, [block, reason]);
}

export function FlowLayout() {
  const { project, progress, estimate } = useFlow();
  const { pathname, search } = useLocation();
  const [blocked, setBlocked] = useState<string | null>(null);
  const [admitted, setAdmitted] = useState<string | null>(null);

  const step = STEPS.find((item) => pathname.replace(/\/$/, "").endsWith(`/${item.path}`)) ?? STEPS[0];
  const unlocked = step.isUnlocked(progress);

  useEffect(() => {
    if (unlocked) {
      setAdmitted(step.path);
    }
  }, [step.path, unlocked]);

  // The lock is checked on arrival only: choosing another design on a step must not throw the user out.
  if (!unlocked && admitted !== step.path) {
    if (estimate.status === "loading") {
      return <Loading>Checking the estimate…</Loading>;
    }
    return <Navigate to={{ pathname: `/projects/${project.id}/${furthestStep(progress).path}`, search }} replace />;
  }

  return (
    <>
      <StepBar projectId={project.id} progress={progress} current={step.path} search={search} />
      <header className="step-head">
        <p className="eyebrow">{project.name}</p>
        <h1>{step.label}</h1>
        <p className="lede">{step.hint}</p>
      </header>
      <BlockContext.Provider value={setBlocked}>
        <Outlet />
      </BlockContext.Provider>
      <StepFooter current={step.path} progress={progress} blocked={blocked} />
    </>
  );
}
