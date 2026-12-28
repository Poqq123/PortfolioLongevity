import { dayStamp } from "./reminder";
import { SETTINGS_VERSION,cleanName, findByName, MAX_NAME_LENGTH, newId, readPlans, samePlan, type SavedPlan } from "./storage";

/** Says whose file it is, so another app's file isn't taken for a backup. */
const APP = "longview";
/** Written into every backup, so a later format can tell an older one apart. */
const FORMAT = 1;
/** Far more than any list of plans takes up, and small enough to read at once. */
export const MAX_BACKUP_BYTES = 2_000_000;

/** Every saved plan as the text of a backup file, with the dates the yearly checks count from. */
export const backupText = (plans: readonly SavedPlan[]): string => JSON.stringify({ app: APP, format: FORMAT, settingsVersion: SETTINGS_VERSION, plans }, null, 2);

export const backupName = (now: number): string => `longview-plans-${dayStamp(now)}.json`;

export type Backup = { plans: SavedPlan[]; unreadable: number } | { problem: string };

/** The plans in a backup file, checked as strictly as the browser's own, or why there are none. */
export function readBackup(text: string): Backup {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    raw = null;
  }
  const file = typeof raw === "object" && raw !== null ? (raw as Record<string, unknown>) : {};
  if (file.app !== APP || !Array.isArray(file.plans)) return { problem: "That file isn’t a Longview backup. Nothing was changed." };
  if (file.format !== FORMAT || ![undefined,1,SETTINGS_VERSION].includes(file.settingsVersion as number)) return { problem: "That backup is from a newer Longview. Reload this page and try again." };
  const read = readPlans(file.plans);
  return read.plans.length > 0 ? read : { problem: "There are no plans to restore in that file." };
}

/** What a plan is called when another one has its name: "Retire at 60 (backup)", then "(backup 2)", … */
function copyName(plans: readonly SavedPlan[], name: string): string {
  for (let n = 1; ; n++) {
    const suffix = n === 1 ? " (backup)" : ` (backup ${n})`;
    const copy = cleanName(name.slice(0, MAX_NAME_LENGTH - suffix.length)) + suffix;
    if (!findByName(plans, copy)) return copy;
  }
}

const isCopyOf = (copy: string, name: string): boolean => {
  const suffix = / \(backup(?: \d+)?\)$/.exec(copy)?.[0];
  return suffix !== undefined && copy === cleanName(name.slice(0, MAX_NAME_LENGTH - suffix.length)) + suffix;
};

/**
 * Adds a backup's plans to the saved ones, which are never changed: a plan that differs from the one with its name goes
 * beside it under a name of its own. Plans already here are skipped, so restoring the same file again adds nothing.
 */
export function restoreBackup(
  plans: readonly SavedPlan[],
  backup: readonly SavedPlan[],
  makeId: () => string = newId
): { plans: SavedPlan[]; added: SavedPlan[]; renamed: number } {
  const all = [...plans];
  const added: SavedPlan[] = [];
  let renamed = 0;
  for (const plan of backup) {
    const named = findByName(all, plan.name);
    if (all.some(item => (item === named || isCopyOf(item.name, plan.name)) && samePlan(item.settings, plan.settings))) continue;
    if (named) renamed++;
    const restored = {
      ...plan,
      id: all.some(item => item.id === plan.id) ? makeId() : plan.id,
      name: named ? copyName(all, plan.name) : plan.name
    };
    all.push(restored);
    added.push(restored);
  }
  return { plans: all, added, renamed };
}

const count = (n: number) => `${n} ${n === 1 ? "plan" : "plans"}`;

/** What restoring did: "Restored 2 plans. 1 plan was already here." */
export function describeRestore({ added, renamed }: { added: readonly SavedPlan[]; renamed: number }, { plans, unreadable }: { plans: readonly SavedPlan[]; unreadable: number }): string {
  const here = plans.length - added.length;
  const were = (n: number) => (n === 1 ? "was" : "were");
  return [
    added.length > 0 ? `Restored ${count(added.length)}.` : null,
    here > 0 ? `${count(here)} ${were(here)} already here.` : null,
    renamed > 0 ? `${renamed === 1 ? "One has" : `${renamed} have`} “(backup)” in the name, since a different plan has that name.` : null,
    unreadable > 0 ? `${count(unreadable)} couldn’t be read.` : null
  ].filter(part => part !== null).join(" ");
}
