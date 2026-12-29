/** The guided flow. Order, unlock rules and completion live here and nowhere else. */

export type Progress = {
  hasPhoto: boolean;
  hasSurfaces: boolean;
  hasDesign: boolean;
  measured: boolean;
  hasEstimate: boolean;
};

export type StepPath = "photos" | "surfaces" | "materials" | "estimate" | "compare" | "report";

export type Step = {
  path: StepPath;
  label: string;
  hint: string;
  optional?: boolean;
  /** Shown while the step is locked. */
  requirement: string;
  isUnlocked: (progress: Progress) => boolean;
  isDone: (progress: Progress) => boolean;
};

export const STEPS: readonly Step[] = [
  {
    path: "photos",
    label: "Photos",
    hint: "Upload exterior views",
    requirement: "",
    isUnlocked: () => true,
    isDone: (p) => p.hasPhoto,
  },
  {
    path: "surfaces",
    label: "Surfaces",
    hint: "Review the detected walls and openings",
    requirement: "Needs an analyzed photo",
    isUnlocked: (p) => p.hasSurfaces,
    isDone: (p) => p.hasSurfaces,
  },
  {
    path: "materials",
    label: "Materials",
    hint: "Choose finishes",
    requirement: "Needs an analyzed photo",
    isUnlocked: (p) => p.hasSurfaces,
    isDone: (p) => p.hasDesign,
  },
  {
    path: "estimate",
    label: "Estimate",
    hint: "Quantities and cost",
    requirement: "Save a design with a material first",
    isUnlocked: (p) => p.hasDesign,
    isDone: (p) => p.hasEstimate,
  },
  {
    path: "compare",
    label: "Compare",
    hint: "Designs side by side",
    optional: true,
    requirement: "Save a design with a material first",
    isUnlocked: (p) => p.hasDesign,
    isDone: () => false,
  },
  {
    path: "report",
    label: "Report",
    hint: "Share with a contractor",
    requirement: "Finish the estimate first",
    isUnlocked: (p) => p.hasEstimate,
    isDone: () => false,
  },
];

/** The last required step that can be opened. */
export function furthestStep(progress: Progress): Step {
  return [...STEPS].reverse().find((step) => !step.optional && step.isUnlocked(progress)) ?? STEPS[0];
}

/** Where to carry on with a project: the first required step with work left. */
export function nextStepPath(progress: Progress): StepPath {
  if (!progress.hasSurfaces) {
    return "photos";
  }
  if (!progress.hasDesign) {
    return "materials";
  }
  return progress.hasEstimate ? "report" : "estimate";
}
