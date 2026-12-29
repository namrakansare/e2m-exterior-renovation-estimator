import { Link } from "react-router";
import { ProjectSummary, imageFileUrl } from "../api/client";
import { Progress, nextStepPath } from "../flow/steps";
import { money, shortDate } from "../lib/format";
import "./projects.css";

function progressOf(summary: ProjectSummary): Progress {
  return {
    hasPhoto: summary.photos > 0,
    hasSurfaces: summary.analyzed > 0,
    hasDesign: summary.designed > 0,
    measured: summary.measured > 0,
    hasEstimate: summary.latest !== null,
  };
}

/** Opens the project at the step that needs work. */
export function ProjectCard({ summary }: { summary: ProjectSummary }) {
  return (
    <Link className="project-card" to={`/projects/${summary.id}/${nextStepPath(progressOf(summary))}`}>
      {summary.cover_image_id ? (
        <img src={imageFileUrl(summary.cover_image_id)} alt="" />
      ) : (
        <span className="project-card-empty">No photo</span>
      )}
      <strong>{summary.name}</strong>
      <span className="project-card-status">
        {summary.latest
          ? `${money.format(summary.latest.total)} · ${shortDate(summary.latest.updated_at)}`
          : "Draft"}
      </span>
    </Link>
  );
}
