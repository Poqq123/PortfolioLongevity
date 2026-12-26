import { samePlan, type OddsPlan, type PlanSettings } from "./storage";
import { spendLimitNote } from "./outlook";
import type { Way } from "./ways";

export interface Editor {
  settings: PlanSettings;
  trial: { before: PlanSettings; way: Way["key"] | null } | null;
}

type Action =
  | { type: "open"; settings: PlanSettings }
  | { type: "basis"; basis: PlanSettings["basis"] }
  | { type: "edit"; patch: Partial<Omit<PlanSettings, "values" | "basis">> & { values?: Partial<PlanSettings["values"]> } }
  | { type: "spend"; amount: number }
  | { type: "way"; way: Way["key"]; plan: OddsPlan }
  | { type: "undo" };

/** A single reversible trial. Edits invalidate it permanently, even if the user later
 * types the original value again. Multiple ways are alternatives from the same plan. */
export function editPlan(state: Editor, action: Action): Editor {
  const { settings, trial } = state;
  switch (action.type) {
    case "open":
      return { settings: action.settings, trial: null };
    case "basis": {
      // Changing the units of a balance shouldn't dismiss a trial or change units on undo.
      if (settings.basis === action.basis) return state;
      return {
        settings: { ...settings, basis: action.basis },
        trial: trial && { ...trial, before: { ...trial.before, basis: action.basis } }
      };
    }
    case "edit": {
      const { values, ...patch } = action.patch;
      const next = { ...settings, ...patch, values: values ? { ...settings.values, ...values } : settings.values };
      return samePlan(settings, next) ? state : { settings: next, trial: null };
    }
    case "spend":
      if (spendLimitNote(action.amount) || settings.values.spend === action.amount) return state;
      return {
        settings: { ...settings, values: { ...settings.values, spend: action.amount } },
        trial: { before: settings, way: null }
      };
    case "way": {
      const { values, extras, flexible, maxCut } = action.plan;
      return {
        settings: { ...settings, values, extras, flexible, maxCut },
        trial: { before: trial?.way ? trial.before : settings, way: action.way }
      };
    }
    case "undo":
      return trial ? { settings: trial.before, trial: null } : state;
  }
}
