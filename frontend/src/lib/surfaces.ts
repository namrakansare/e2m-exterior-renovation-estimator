import type { Component, ComponentType } from "../api/client";

export const TYPES: Record<ComponentType, { label: string; color: string }> = {
  wall: { label: "Walls", color: "#d97706" },
  window: { label: "Windows", color: "#2563eb" },
  door: { label: "Doors", color: "#7c3aed" },
  balcony: { label: "Balconies", color: "#059669" },
  pillar: { label: "Pillars", color: "#db2777" },
  parapet: { label: "Parapets", color: "#0891b2" },
  gate: { label: "Gates", color: "#4b5563" },
  roof_edge: { label: "Roof edges", color: "#dc2626" },
  railing: { label: "Railings", color: "#65a30d" },
};

/** Shoelace formula. */
export function area({ polygon }: Component): number {
  const twice = polygon.reduce((sum, [x, y], index) => {
    const [nextX, nextY] = polygon[(index + 1) % polygon.length];
    return sum + x * nextY - nextX * y;
  }, 0);
  return Math.abs(twice) / 2;
}

/** The outline as an SVG `points` value. */
export function points(component: Component): string {
  return component.polygon.map((point) => point.join(",")).join(" ");
}
