import { CircleAlert, CircleCheck, TriangleAlert, type LucideIcon } from "lucide-react";
import type { Tone } from "../lib/format";

/** The icon that goes with each status tone, so a status never relies on colour alone. */
export const toneIcon: Record<Tone, LucideIcon> = {
  good: CircleCheck,
  warn: TriangleAlert,
  crit: CircleAlert
};
