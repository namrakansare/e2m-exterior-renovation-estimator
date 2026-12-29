import type { Design, Selections } from "../../api/client";

export type Draft = { id: string | null; name: string; selections: Selections; dirty: boolean };

/** Unsaved work per photo. It survives a move to another step, but not a page reload. */
export const unsaved = new Map<string, Draft>();

export function blank(number: number): Draft {
  return { id: null, name: `Design ${number}`, selections: {}, dirty: false };
}

export function opened(design: Design): Draft {
  return { id: design.id, name: design.name, selections: design.selections, dirty: false };
}
