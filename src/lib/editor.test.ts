import { describe, expect, it } from "vitest";
import { editPlan, type Editor } from "./editor";
import { defaultSettings } from "./storage";

const settings = {
  ...defaultSettings,
  seed: 712,
  values: { ...defaultSettings.values, spend: 5600 },
  ages: { you: 65, partner: 63 }
};
const initial: Editor = { settings, trial: null, replaced: null };

describe("reversible spending trials", () => {
  it.each([100, 4718, 5934, 50000])("tries $%i exactly and restores the entire previous plan", amount => {
    const next = editPlan(initial, { type: "spend", amount });
    expect(next.settings.values.spend).toBe(amount);
    expect(settings.values.spend).toBe(5600);
    expect(next.settings.seed).toBe(settings.seed);
    const restored = editPlan(next, { type: "undo" });
    expect(restored.settings).toBe(settings);
    expect(restored.trial).toBeNull();
  });

  it("leaves the active trial in place on a no-op or unavailable shortcut", () => {
    const trial = editPlan(initial, { type: "spend", amount: 5934 });
    for (const amount of [0, 99, 5934, 50_001]) expect(editPlan(trial, { type: "spend", amount })).toBe(trial);
    expect(editPlan(trial, { type: "edit", patch: { values: { spend: 5934 } } })).toBe(trial);
  });

  it("invalidates undo permanently on manual changes, redraws and opening a different plan", () => {
    const trial = editPlan(initial, { type: "spend", amount: 5934 });
    const manual = editPlan(trial, { type: "edit", patch: { values: { spend: 6034 } } });
    for (const state of [
      manual,
      editPlan(manual, { type: "edit", patch: { values: { spend: 5934 } } }),
      editPlan(trial, { type: "edit", patch: { seed: 713 } }),
      editPlan(trial, { type: "edit", patch: { scenario: "early_bear" } }),
      editPlan(trial, { type: "open", settings: defaultSettings })
    ]) {
      expect(state.trial).toBeNull();
      expect(editPlan(state, { type: "undo" })).toBe(state);
    }
  });

  it("keeps the selected dollar basis across a trial and undo", () => {
    const trial = editPlan(initial, { type: "spend", amount: 5934 });
    const future = editPlan(trial, { type: "basis", basis: "nominal" });
    expect(future.settings).toEqual({ ...trial.settings, basis: "nominal" });
    expect(editPlan(future, { type: "undo" }).settings).toEqual({ ...settings, basis: "nominal" });
  });

  it("compares alternative ways against the same original settings", () => {
    const cuts = editPlan(initial, { type: "way", way: "cuts", plan: { ...settings, flexible: true } });
    const savings = editPlan(cuts, {
      type: "way", way: "savings", plan: { ...settings, values: { ...settings.values, portfolio: 4_000_000 } }
    });
    expect(savings.settings.flexible).toBe(false);
    expect(editPlan(savings, { type: "undo" })).toEqual(initial);
  });
});

describe("undoing a reset", () => {
  const reset = editPlan(initial, { type: "reset" });

  it("brings the whole plan back, with a trial that was going on", () => {
    expect(reset).toEqual({ settings: defaultSettings, trial: null, replaced: { settings, trial: null } });
    expect(editPlan(reset, { type: "undoReset" })).toEqual(initial);
    const trial = editPlan(initial, { type: "spend", amount: 5934 });
    const restored = editPlan(editPlan(trial, { type: "reset" }), { type: "undoReset" });
    expect(restored).toEqual(trial);
    expect(editPlan(restored, { type: "undo" })).toEqual(initial);
  });

  it("is over once the plan is changed or another is opened", () => {
    for (const state of [
      editPlan(reset, { type: "edit", patch: { seed: 713 } }),
      editPlan(reset, { type: "spend", amount: 5934 }),
      editPlan(reset, { type: "way", way: "cuts", plan: { ...defaultSettings, flexible: true } }),
      editPlan(reset, { type: "open", settings })
    ]) {
      expect(state.replaced).toBeNull();
      expect(editPlan(state, { type: "undoReset" })).toBe(state);
    }
  });

  it("stays through changes that change nothing, and keeps the dollars chosen since", () => {
    expect(editPlan(reset, { type: "edit", patch: { seed: defaultSettings.seed } })).toBe(reset);
    expect(editPlan(reset, { type: "reset" })).toBe(reset);
    const trial = editPlan(initial, { type: "spend", amount: 5934 });
    const future = editPlan(editPlan(trial, { type: "reset" }), { type: "basis", basis: "nominal" });
    const restored = editPlan(future, { type: "undoReset" });
    expect(restored.settings).toEqual({ ...trial.settings, basis: "nominal" });
    expect(editPlan(restored, { type: "undo" }).settings).toEqual({ ...settings, basis: "nominal" });
  });

  it("isn't offered when there was nothing to reset", () => {
    const untouched: Editor = { settings: defaultSettings, trial: null, replaced: null };
    expect(editPlan(untouched, { type: "reset" })).toBe(untouched);
  });
});
