import { resizeAccounts } from "./accounts";
import { defaultSettings, samePlan, type OddsPlan, type PlanSettings } from "./storage";
import { spendLimitNote } from "./outlook";
import type { Way } from "./ways";

export interface Editor {
  settings: PlanSettings;
  trial: { before: PlanSettings; way: Way["key"] | null } | null;
  /** What a reset replaced, until the plan is changed again. */
  replaced: Pick<Editor, "settings" | "trial"> | null;
}

type Action =
  | { type: "open"; settings: PlanSettings }
  | { type: "basis"; basis: PlanSettings["basis"] }
  | { type: "edit"; patch: Partial<Omit<PlanSettings, "values" | "basis">> & { values?: Partial<PlanSettings["values"]> } }
  | { type:"combine"; plan:PlanSettings }
  | { type: "spend"; amount: number }
  | { type: "way"; way: Way["key"]; plan: OddsPlan }
  | { type: "undo" }
  | { type: "reset" }
  | { type: "undoReset" };

const inBasis = <T extends Pick<Editor, "settings" | "trial">>({ settings, trial }: T, basis: PlanSettings["basis"]) => ({
  settings: { ...settings, basis },
  trial: trial && { ...trial, before: { ...trial.before, basis } }
});

/** A single reversible trial, or a reset. Edits invalidate either permanently, even if the user later
 * types the original value again. Multiple ways are alternatives from the same plan. */
export function editPlan(state: Editor, action: Action): Editor {
  const { settings, trial, replaced } = state;
  switch (action.type) {
    case "open":
      return { settings: action.settings, trial: null, replaced: null };
    case "basis": {
      // Changing the units of a balance shouldn't dismiss a trial or change units on undo.
      if (settings.basis === action.basis) return state;
      return { ...inBasis(state, action.basis), replaced: replaced && inBasis(replaced, action.basis) };
    }
    case "edit": {
      const { values, ...patch } = action.patch;
      const next = { ...settings, ...patch, values: values ? { ...settings.values, ...values } : settings.values };
      if (next.extras.accounts && next.values.portfolio !== settings.values.portfolio) {
        next.extras = {...next.extras,accounts:resizeAccounts(next.extras.accounts,next.values.portfolio)};
      }
      return samePlan(settings, next) ? state : { settings: next, trial: null, replaced: null };
    }
    case "combine":
      return {settings:action.plan,trial:{before:settings,way:null},replaced:null};
    case "spend":
      if (spendLimitNote(action.amount) || settings.values.spend === action.amount) return state;
      return {
        settings: { ...settings, values: { ...settings.values, spend: action.amount } },
        trial: { before: settings, way: null },
        replaced: null
      };
    case "way": {
      const { values, extras, flexible, maxCut } = action.plan;
      return {
        settings: { ...settings, values, extras, flexible, maxCut },
        trial: { before: trial?.way ? trial.before : settings, way: action.way },
        replaced: null
      };
    }
    case "undo":
      return trial ? { settings: trial.before, trial: null, replaced: null } : state;
    case "reset":
      return samePlan(settings, defaultSettings) ? state : { settings: defaultSettings, trial: null, replaced: { settings, trial } };
    case "undoReset":
      return replaced ? { ...replaced, replaced: null } : state;
  }
}
