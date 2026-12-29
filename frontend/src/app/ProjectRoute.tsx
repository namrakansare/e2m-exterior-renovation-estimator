import { Navigate, Outlet, useParams } from "react-router";
import { FlowProvider } from "../flow/FlowProvider";
import { ErrorMessage, Loading } from "../ui/Status";
import { useShell } from "./AppShell";

export function ProjectRoute() {
  const shell = useShell();
  const { projectId } = useParams();
  const project = shell.projects.find((item) => item.id === projectId);

  if (project) {
    return (
      <FlowProvider key={project.id} project={project}>
        <Outlet />
      </FlowProvider>
    );
  }
  if (shell.loading) {
    return <Loading>Loading the project…</Loading>;
  }
  if (shell.error) {
    return <ErrorMessage onRetry={shell.retry}>{shell.error}</ErrorMessage>;
  }
  return <Navigate to="/" replace />;
}
