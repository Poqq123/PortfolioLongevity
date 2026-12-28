import { sum } from "./accounts";
import { readAges, sameAges, type Ages } from "./ages";
import { noExtras, readExtras, sameExtras, type Extras } from "./extras";
import {
  buildUrlSearch,
  clampInput,
  clampMaxCut,
  defaults,
  hasUrlState,
  inputs,
  isScenarioKey,
  isSeed,
  maxCutInput,
  parseUrlState,
  type Assumptions,
  type Basis,
  type ScenarioKey
} from "./projection";
import { isHandoffQuery } from "./handoff";
import { isMarketModel, ORIGINAL_MODEL, RECOMMENDED_MODEL, type MarketModel } from "./models";
import { DEFAULT_SEED } from "./simulation";

/**
 * Everything that sets up a plan: what a link carries, plus the deepest cut, which is kept while
 * guardrails are off so switching them back on restores it.
 */
export interface PlanSettings {
  values: Assumptions;
  basis: Basis;
  scenario: ScenarioKey;
  seed: number;
  /** Whether guardrails adjust the spending. */
  flexible: boolean;
  /** The deepest cut the guardrails may make, in percent. */
  maxCut: number;
  /** Fees and the other optional parts of a plan. */
  extras: Extras;
  /** Whose lives it's for, or null while the plan counts in years. */
  ages: Ages | null;
  /** How the simulated markets are made. */
  model: MarketModel;
}

/** Everything in a plan that its odds depend on, besides which markets are drawn. */
export type OddsPlan = Omit<PlanSettings, "basis" | "seed">;

export const defaultSettings: PlanSettings = {
  values: defaults,
  basis: "real",
  scenario: "steady",
  seed: DEFAULT_SEED,
  flexible: false,
  maxCut: maxCutInput.initial,
  extras: noExtras,
  ages: null,
  model: RECOMMENDED_MODEL
};

/**
 * The plan a link opens. Anything the link leaves out takes its default, as in links made before it existed. The market
 * model is the exception: without one, a link keeps the original so its numbers don't change, unless BracketWise has
 * just made it.
 */
function reconcile(extras: Extras, portfolio: number): Extras {
  if (!extras.accounts || sum(extras.accounts.balances)===portfolio) return extras;
  return {...extras,accounts:undefined,importWarning:true};
}

export function settingsFromUrl(search: string): PlanSettings {
  const { values, basis, scenario, seed, guardrails, extras, ages, model } = parseUrlState(search);
  return {
    values,
    basis: basis ?? defaultSettings.basis,
    scenario: scenario ?? defaultSettings.scenario,
    seed: seed ?? defaultSettings.seed,
    flexible: guardrails !== undefined,
    maxCut: guardrails?.maxCut ?? defaultSettings.maxCut,
    extras: reconcile(extras, values.portfolio),
    ages,
    model: model ?? (isHandoffQuery(search) ? RECOMMENDED_MODEL : ORIGINAL_MODEL)
  };
}

/** The link that opens a plan, starting with "?": `settingsFromUrl` the other way round. */
export const settingsToUrl = ({ values, basis, scenario, seed, flexible, maxCut, extras, ages, model }: PlanSettings): string =>
  buildUrlSearch(values, basis, scenario, seed, flexible ? { maxCut } : null, extras, ages, model);

/** The same link with the plan after "#", which browsers never send to the web host. The address and Share use this one. */
export const settingsToPrivateUrl = (settings: PlanSettings): string => settingsToUrl(settings).replace("?", "#");

/** Whether two plans set up exactly the same page. */
export const samePlan = (a: PlanSettings, b: PlanSettings): boolean =>
  sameOdds(a, b) && a.basis === b.basis && a.seed === b.seed;

/** Whether two plans come out the same in the same markets, whichever dollars they're shown in. */
export function sameOdds(a: OddsPlan, b: OddsPlan): boolean {
  return (
    inputs.every(({ key }) => a.values[key] === b.values[key]) &&
    a.scenario === b.scenario &&
    a.flexible === b.flexible &&
    a.maxCut === b.maxCut &&
    a.model === b.model &&
    sameExtras(a.extras, b.extras) &&
    sameAges(a.ages, b.ages)
  );
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * A plan read back from storage, checked as strictly as a link: each input is kept on its slider, and
 * anything missing or malformed takes its default. Null when it isn't a plan at all.
 */
export function readSettings(raw: unknown): PlanSettings | null {
  if (!isRecord(raw) || !isRecord(raw.values)) return null;
  const stored = raw.values;
  const values = { ...defaults };
  for (const { key } of inputs) {
    const value = stored[key];
    if (typeof value === "number") values[key] = clampInput(key, value);
  }
  return {
    values,
    basis: raw.basis === "real" || raw.basis === "nominal" ? raw.basis : defaultSettings.basis,
    scenario: isScenarioKey(raw.scenario) ? raw.scenario : defaultSettings.scenario,
    seed: isSeed(raw.seed) ? raw.seed : defaultSettings.seed,
    flexible: raw.flexible === true,
    maxCut: typeof raw.maxCut === "number" ? clampMaxCut(raw.maxCut) : defaultSettings.maxCut,
    extras: reconcile(readExtras(raw.extras), values.portfolio),
    ages: readAges(raw.ages),
    // Plans saved before there was a choice go on with the original.
    model: isMarketModel(raw.model) ? raw.model : ORIGINAL_MODEL
  };
}

/* ------------------------------------------------------------------
   Reading and writing the browser's storage
   ------------------------------------------------------------------ */

/** The Storage methods used here, so tests can stand in for localStorage. */
export type StorageLike = Pick<Storage, "getItem" | "setItem" | "removeItem">;

export const STORAGE_KEYS = {
  /** The plan as it was last changed, brought back when the page opens without a link. */
  latest: "longview:latest-plan",
  /** The plans saved by name. */
  saved: "longview:saved-plans",
  /** "off" once the user asks not to keep their latest changes. */
  remember: "longview:remember"
} as const;

/** Written into every stored value, so a later format can tell an older one apart. */
const FORMAT = 1;
export const SETTINGS_VERSION = 2;
const compatible=(raw:unknown)=>!isRecord(raw)||raw.settingsVersion===undefined||raw.settingsVersion===1||raw.settingsVersion===SETTINGS_VERSION;

/** This browser's localStorage, or null when the browser won't let the page keep anything. */
export function browserStorage(): StorageLike | null {
  try {
    const storage = window.localStorage;
    const probe = "longview:probe";
    storage.setItem(probe, "1");
    storage.removeItem(probe);
    return storage;
  } catch {
    return null;
  }
}

function readJson(storage: StorageLike, key: string): unknown {
  try {
    const text = storage.getItem(key);
    return text === null ? null : JSON.parse(text);
  } catch {
    return null;
  }
}

/** False when the browser refuses the write: storage is full, or blocked since the page opened. */
function write(storage: StorageLike, key: string, text: string): boolean {
  try {
    storage.setItem(key, text);
    return true;
  } catch {
    return false;
  }
}

function remove(storage: StorageLike, key: string): boolean {
  try {
    storage.removeItem(key);
    return true;
  } catch {
    return false;
  }
}

/** Whether to keep the latest changes: yes unless the user has turned it off. */
export function remembersLatest(storage: StorageLike): boolean {
  try {
    return storage.getItem(STORAGE_KEYS.remember) !== "off";
  } catch {
    return false;
  }
}

export function loadLatestPlan(storage: StorageLike): PlanSettings | null {
  const stored = readJson(storage, STORAGE_KEYS.latest);
  return isRecord(stored) && compatible(stored) && stored.format === FORMAT ? readSettings(stored.settings) : null;
}

export function saveLatestPlan(storage: StorageLike, settings: PlanSettings): boolean {
  return compatible(readJson(storage,STORAGE_KEYS.latest)) && write(storage, STORAGE_KEYS.latest, JSON.stringify({ format: FORMAT, settingsVersion: SETTINGS_VERSION, settings }));
}

/**
 * Turns keeping the latest changes on, keeping `settings` straight away, or off, forgetting the plan
 * kept so far. False if the browser refused.
 */
export function setRemembersLatest(storage: StorageLike, on: boolean, settings: PlanSettings): boolean {
  if (on) return remove(storage, STORAGE_KEYS.remember) && saveLatestPlan(storage, settings);
  return remove(storage, STORAGE_KEYS.latest) && write(storage, STORAGE_KEYS.remember, "off");
}

/** What the page opens with: a link's plan, else the latest plan kept in this browser, else the defaults. */
export function openingSettings(search: string, storage: StorageLike | null): PlanSettings {
  if (hasUrlState(search)) return settingsFromUrl(search);
  if (storage && remembersLatest(storage)) return loadLatestPlan(storage) ?? defaultSettings;
  return defaultSettings;
}

/* ------------------------------------------------------------------
   Plans saved by name
   ------------------------------------------------------------------ */

export interface SavedPlan {
  id: string;
  name: string;
  /** When it was last saved, in milliseconds since 1970. */
  savedAt: number;
  settings: PlanSettings;
}

/** Room for a short description, still short enough for one line of the list. */
export const MAX_NAME_LENGTH = 60;

/** A name as it's saved: trimmed, with runs of spaces closed up, and cut to the length limit. */
export function cleanName(name: string): string {
  return name.trim().replace(/\s+/g, " ").slice(0, MAX_NAME_LENGTH).trim();
}

/** The saved plan with this name, if there is one. Names match whatever their case. */
export function findByName(plans: readonly SavedPlan[], name: string): SavedPlan | undefined {
  const wanted = cleanName(name).toLocaleLowerCase();
  return wanted === "" ? undefined : plans.find(plan => plan.name.toLocaleLowerCase() === wanted);
}

/** A name no saved plan has yet: "Plan 1", "Plan 2", … */
export function suggestName(plans: readonly SavedPlan[]): string {
  for (let n = 1; ; n++) {
    if (!findByName(plans, `Plan ${n}`)) return `Plan ${n}`;
  }
}

/** The latest moment a date can hold. Anything later can't be shown as one. */
const LAST_MOMENT = 8.64e15;

/**
 * A list of saved plans, read back from the browser or a backup file. Entries that can't be read are counted and left
 * out, never fixed up into a different plan.
 */
export function readPlans(items: readonly unknown[]): { plans: SavedPlan[]; unreadable: number } {
  const plans: SavedPlan[] = [];
  const ids = new Set<string>();
  for (const item of items) {
    if (!isRecord(item) || typeof item.id !== "string" || item.id === "" || ids.has(item.id)) continue;
    const name = typeof item.name === "string" ? cleanName(item.name) : "";
    const settings = readSettings(item.settings);
    if (name === "" || !settings) continue;
    ids.add(item.id);
    const savedAt = typeof item.savedAt === "number" && Math.abs(item.savedAt) <= LAST_MOMENT ? item.savedAt : 0;
    plans.push({ id: item.id, name, savedAt, settings });
  }
  return { plans, unreadable: items.length - plans.length };
}

/** The saved plans, newest first. */
export function loadSavedPlans(storage: StorageLike): SavedPlan[] {
  const stored = readJson(storage, STORAGE_KEYS.saved);
  return isRecord(stored) && compatible(stored) && stored.format === FORMAT && Array.isArray(stored.plans) ? readPlans(stored.plans).plans : [];
}

export function writeSavedPlans(storage: StorageLike, plans: readonly SavedPlan[]): boolean {
  return compatible(readJson(storage,STORAGE_KEYS.saved)) && write(storage, STORAGE_KEYS.saved, JSON.stringify({ format: FORMAT, settingsVersion: SETTINGS_VERSION, plans }));
}

export function newId(): string {
  // randomUUID needs a secure context (https or localhost); a plain-http address falls back.
  return typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
    ? crypto.randomUUID()
    : Date.now().toString(36) + Math.random().toString(36).slice(2);
}

/**
 * Saves `settings` under `name`. A new name goes first in the list; a name already saved keeps its place
 * and takes the new settings, and `replaced` is that plan as it was. An empty name gets a suggested one.
 */
export function upsertPlan(
  plans: readonly SavedPlan[],
  name: string,
  settings: PlanSettings,
  now: number,
  makeId: () => string = newId
): { plans: SavedPlan[]; plan: SavedPlan; index: number; replaced?: SavedPlan } {
  const cleaned = cleanName(name) || suggestName(plans);
  const replaced = findByName(plans, cleaned);
  if (replaced) {
    const index = plans.indexOf(replaced);
    const plan = { ...replaced, name: cleaned, savedAt: now, settings };
    return { plans: plans.map(item => (item === replaced ? plan : item)), plan, index, replaced };
  }
  const plan = { id: makeId(), name: cleaned, savedAt: now, settings };
  return { plans: [plan, ...plans], plan, index: 0 };
}

/** Takes a plan out of the list, returning it and where it was so it can be put back. */
export function removePlan(
  plans: readonly SavedPlan[],
  id: string
): { plans: SavedPlan[]; removed?: SavedPlan; index: number } {
  const index = plans.findIndex(plan => plan.id === id);
  if (index < 0) return { plans: [...plans], index };
  return { plans: plans.filter(plan => plan.id !== id), removed: plans[index], index };
}

/** Puts a plan back at its old place, undoing a delete or a replace (any newer copy with its id goes). */
export function restorePlan(plans: readonly SavedPlan[], plan: SavedPlan, index: number): SavedPlan[] {
  const rest = plans.filter(item => item.id !== plan.id);
  const at = Math.min(Math.max(index, 0), rest.length);
  return [...rest.slice(0, at), plan, ...rest.slice(at)];
}
