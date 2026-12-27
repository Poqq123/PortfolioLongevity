import { describe, expect, it } from "vitest";
import { backupName, backupText, describeRestore, readBackup, restoreBackup } from "./backup";
import { defaults } from "./projection";
import { defaultSettings, MAX_NAME_LENGTH, type SavedPlan } from "./storage";

const plan = (id: string, name: string, spend = 9_000): SavedPlan => ({
  id,
  name,
  savedAt: 1_765_000_000_000,
  settings: { ...defaultSettings, values: { ...defaults, spend }, ages: { you: 60, partner: 58 } }
});
const names = (plans: readonly SavedPlan[]) => plans.map(({ name }) => name);

describe("a backup file", () => {
  it("brings every plan back exactly, dates included", () => {
    const plans = [plan("a", "Retire at 60"), plan("b", "Retire at 65", 11_000)];
    expect(readBackup(backupText(plans))).toEqual({ plans, unreadable: 0 });
    expect(restoreBackup([], plans)).toEqual({ plans, added: plans, renamed: 0 });
  });

  it("is named after the day it was made", () => {
    expect(backupName(new Date(2026, 11, 7, 23, 59).getTime())).toBe("longview-plans-2026-12-07.json");
  });

  it("says why nothing came out of a file it can't use", () => {
    for (const text of ["", "not json", "null", "[]", "{}", JSON.stringify({ app: "other", format: 1, plans: [] })]) {
      expect(readBackup(text)).toEqual({ problem: expect.stringContaining("isn’t a Longview backup") });
    }
    expect(readBackup(JSON.stringify({ app: "longview", format: 2, plans: [] }))).toEqual({ problem: expect.stringContaining("newer") });
    expect(readBackup(backupText([]))).toEqual({ problem: expect.stringContaining("no plans") });
  });

  it("leaves out entries that can't be read, and counts them", () => {
    const good = plan("a", "Good");
    const text = JSON.stringify({ app: "longview", format: 1, plans: [good, { id: "b", name: "No settings" }, 7, { ...plan("c", "Odd date"), savedAt: 1e300 }] });
    const read = readBackup(text);
    expect(read).toEqual({ plans: [good, { ...plan("c", "Odd date"), savedAt: 0 }], unreadable: 2 });
  });
});

describe("restoring a backup", () => {
  it("adds nothing the second time", () => {
    const backup = [plan("a", "One"), plan("b", "Two", 10_000)];
    const once = restoreBackup([plan("x", "one", 5_000)], backup);
    expect(names(once.plans)).toEqual(["one", "One (backup)", "Two"]);
    expect(once.renamed).toBe(1);
    expect(restoreBackup(once.plans, backup)).toEqual({ plans: once.plans, added: [], renamed: 0 });
  });

  it("never changes the plans already here", () => {
    const here = [plan("a", "One", 5_000)];
    const { plans, added } = restoreBackup(here, [plan("a", "One", 6_000), plan("a2", "One", 7_000)], () => "new");
    expect(plans[0]).toBe(here[0]);
    expect(names(added)).toEqual(["One (backup)", "One (backup 2)"]);
    // Its own id is taken by the plan already here, so it gets another.
    expect(added.map(({ id }) => id)).toEqual(["new", "a2"]);
  });

  it("keeps long names within their limit, and still knows them again", () => {
    const long = "x".repeat(MAX_NAME_LENGTH);
    const backup = [plan("b", long, 6_000)];
    const once = restoreBackup([plan("a", long)], backup);
    expect(once.added[0].name).toHaveLength(MAX_NAME_LENGTH);
    expect(once.added[0].name).toMatch(/x \(backup\)$/);
    expect(restoreBackup(once.plans, backup).added).toEqual([]);
  });

  it("says what it did", () => {
    const [a, b, c] = [plan("a", "One"), plan("b", "Two"), plan("c", "Three")];
    expect(describeRestore({ added: [a], renamed: 0 }, { plans: [a], unreadable: 0 })).toBe("Restored 1 plan.");
    expect(describeRestore({ added: [], renamed: 0 }, { plans: [a, b], unreadable: 0 })).toBe("2 plans were already here.");
    expect(describeRestore({ added: [a, b], renamed: 1 }, { plans: [a, b, c], unreadable: 1 })).toBe(
      "Restored 2 plans. 1 plan was already here. One has “(backup)” in the name, since a different plan has that name. 1 plan couldn’t be read."
    );
  });
});
