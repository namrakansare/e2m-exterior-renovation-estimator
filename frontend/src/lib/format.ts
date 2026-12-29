import { ApiError } from "../api/client";

export const money = new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 0 });
export const amount = new Intl.NumberFormat("en-IN", { maximumFractionDigits: 1 });

export function message(cause: unknown, fallback: string): string {
  return cause instanceof ApiError ? cause.message : fallback;
}

/** "29 Dec", with the year only when it is not this one. */
export function shortDate(value: string): string {
  const date = new Date(value);
  const year = date.getFullYear() === new Date().getFullYear() ? undefined : "numeric";
  return date.toLocaleDateString("en-GB", { day: "numeric", month: "short", year });
}
