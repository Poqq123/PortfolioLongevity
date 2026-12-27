import { describe, expect, it } from "vitest";
import { noExtras } from "./extras";
import { MODELS, RECOMMENDED_MODEL, type MarketModel } from "./models";
import { readPlanLink } from "./handoff";
import { buildUrlSearch, defaults } from "./projection";
import { DEFAULT_SEED } from "./simulation";
import {
  cleanName,
  defaultSettings,
  findByName,
  loadLatestPlan,
  loadSavedPlans,
  MAX_NAME_LENGTH,
  openingSettings,
  readSettings,
  remembersLatest,
  removePlan,
  restorePlan,
  sameOdds,
  samePlan,
  saveLatestPlan,
  setRemembersLatest,
  settingsFromUrl,
  settingsToPrivateUrl,
  settingsToUrl,
  STORAGE_KEYS,
  suggestName,
  upsertPlan,
  writeSavedPlans,
  type PlanSettings,
  type SavedPlan,
  type StorageLike
} from "./storage";

/** An in-memory stand-in for localStorage. */
class MemoryStorage implements StorageLike {
  items = new Map<string, string>();
  getItem(key: string) {
    return this.items.get(key) ?? null;
  }
  setItem(key: string, value: string) {
    this.items.set(key, String(value));
  }
  removeItem(key: string) {
    this.items.delete(key);
  }
}

/** Storage that's full: reads work, writes throw as browsers do. */
class FullStorage extends MemoryStorage {
  setItem(): void {
    throw new DOMException("The quota has been exceeded.", "QuotaExceededError");
  }
}

/** Storage the browser has blocked since the page opened: every call throws. */
const blocked: StorageLike = {
  getItem() {
    throw new DOMException("The operation is insecure.", "SecurityError");
  },
  setItem() {
    throw new DOMException("The operation is insecure.", "SecurityError");
  },
  removeItem() {
    throw new DOMException("The operation is insecure.", "SecurityError");
  }
};

const plan: PlanSettings = {
  values: { portfolio: 2_500_000, spend: 10_500, rate: 7.5, volatility: 14.5, inflation: 2.8, years: 45 },
  basis: "nominal",
  scenario: "early_bear",
  seed: 123_456,
  flexible: true,
  maxCut: 35,
  extras: noExtras,
  ages: null,
  model: "steady"
};

function savedPlan(id: string, name: string, settings: PlanSettings = plan): SavedPlan {
  return { id, name, savedAt: 1_765_000_000_000, settings };
}

describe("the latest plan", () => {
  it("is kept and read back exactly", () => {
    const storage = new MemoryStorage();
    expect(loadLatestPlan(storage)).toBeNull();
    expect(saveLatestPlan(storage, plan)).toBe(true);
    expect(loadLatestPlan(storage)).toEqual(plan);
  });

  it("opens the page only when there's no link, and a link always opens what it carries", () => {
    const storage = new MemoryStorage();
    expect(openingSettings("", storage)).toEqual(defaultSettings);
    saveLatestPlan(storage, plan);
    expect(openingSettings("", storage)).toEqual(plan);
    // Query strings that aren't part of a plan, like a campaign tag, still open the kept plan.
    expect(openingSettings("?utm_source=newsletter", storage)).toEqual(plan);
    // Anything a link leaves out takes its default, never a value from the kept plan. Older links name no market model.
    expect(openingSettings("?p=1000000", storage)).toEqual({
      ...defaultSettings,
      values: { ...defaults, portfolio: 1_000_000 },
      model: "steady"
    });
    expect(openingSettings("", null)).toEqual(defaultSettings);
  });

  it("is forgotten when remembering is turned off, and kept again from the moment it's back on", () => {
    const storage = new MemoryStorage();
    expect(remembersLatest(storage)).toBe(true);
    saveLatestPlan(storage, plan);

    expect(setRemembersLatest(storage, false, plan)).toBe(true);
    expect(remembersLatest(storage)).toBe(false);
    expect(storage.items.has(STORAGE_KEYS.latest)).toBe(false);
    expect(openingSettings("", storage)).toEqual(defaultSettings);

    const later = { ...plan, seed: 99 };
    expect(setRemembersLatest(storage, true, later)).toBe(true);
    expect(remembersLatest(storage)).toBe(true);
    expect(openingSettings("", storage)).toEqual(later);
  });

  it("reads a link into the same settings the page started from before plans were kept", () => {
    const search = buildUrlSearch(plan.values, plan.basis, plan.scenario, plan.seed, { maxCut: plan.maxCut });
    expect(settingsFromUrl(search)).toEqual(plan);
    // Without guardrails a link carries no deepest cut, so the slider starts where it always has.
    const fixed = settingsFromUrl(buildUrlSearch(plan.values, "real", "steady", 7));
    expect(fixed.flexible).toBe(false);
    expect(fixed.maxCut).toBe(defaultSettings.maxCut);
  });

  it("writes a link that opens the same plan, with everything in it", () => {
    const full: PlanSettings = {
      ...plan,
      extras: { ...noExtras, tax: 12, incomes: [{ name: "Social Security", monthly: 2400, from: 3, to: null, rises: true }] },
      ages: { you: 64, partner: 62 },
      model: "history"
    };
    for (const settings of [defaultSettings, plan, full]) {
      expect(settingsFromUrl(settingsToUrl(settings))).toEqual(settings);
      // The page's own links have it all after "#", so none of it reaches the web host.
      const page = new URL(settingsToPrivateUrl(settings), "https://example.com/");
      expect(page.search).toBe("");
      expect(readPlanLink(page.search, page.hash).isPrivate).toBe(true);
      expect(settingsFromUrl(readPlanLink(page.search, page.hash).query)).toEqual(settings);
    }
  });
});

describe("the market model", () => {
  const link = (model: MarketModel) => buildUrlSearch(plan.values, plan.basis, plan.scenario, plan.seed, null, noExtras, null, model);

  it("is the recommended one for a new plan, and survives a link and storage", () => {
    expect(openingSettings("", new MemoryStorage()).model).toBe(RECOMMENDED_MODEL);
    for (const { key } of MODELS) {
      expect(settingsFromUrl(link(key)).model).toBe(key);
      expect(readSettings({ ...plan, model: key })?.model).toBe(key);
    }
  });

  it("stays the original for links and plans from before there was a choice, so their numbers don't change", () => {
    expect(link("steady")).not.toContain("model");
    expect(settingsFromUrl("?p=1000000&s=4000").model).toBe("steady");
    expect(settingsFromUrl("?p=1000000&model=nonsense").model).toBe("steady");
    const before: Partial<PlanSettings> = { ...plan };
    delete before.model;
    expect(readSettings(before)?.model).toBe("steady");
    expect(readSettings({ ...plan, model: "nonsense" })?.model).toBe("steady");
  });

  it("is the recommended one for a plan BracketWise has just made, until another is picked", () => {
    expect(settingsFromUrl("from=bracketwise&p=1850000&s=6400").model).toBe(RECOMMENDED_MODEL);
    expect(settingsFromUrl("from=bracketwise&p=1850000&s=6400&model=history").model).toBe("history");
  });

  it("tells two plans apart", () => {
    expect(samePlan(plan, { ...plan, model: "history" })).toBe(false);
  });
});

describe("plans read back from storage", () => {
  it("keep every input on its slider, with defaults in place of anything malformed", () => {
    const read = readSettings({
      values: { portfolio: 99_000_000, spend: "lots", rate: -3, volatility: 12.345, years: 30.6 },
      basis: "euros",
      scenario: "boom",
      seed: -1,
      flexible: "yes",
      maxCut: 22
    });
    expect(read).toEqual({
      values: { portfolio: 10_000_000, spend: defaults.spend, rate: 0, volatility: 12.3, inflation: defaults.inflation, years: 31 },
      basis: "real",
      scenario: "steady",
      seed: DEFAULT_SEED,
      flexible: false,
      maxCut: 20,
      extras: noExtras,
      ages: null,
      model: "steady"
    });
    expect(readSettings({ ...plan, seed: 4_294_967_295 })?.seed).toBe(4_294_967_295);
    for (const seed of [4_294_967_296, 1.5, "12"]) expect(readSettings({ ...plan, seed })?.seed).toBe(DEFAULT_SEED);
    for (const notAPlan of [null, "plan", 42, [], {}, { values: [] }, { values: null }]) {
      expect(readSettings(notAPlan)).toBeNull();
    }
  });

  it("are ignored when they aren't JSON or aren't in this format", () => {
    const storage = new MemoryStorage();
    for (const text of ["{not json", JSON.stringify(plan), JSON.stringify({ format: 2, settings: plan }), "null"]) {
      storage.setItem(STORAGE_KEYS.latest, text);
      expect(loadLatestPlan(storage)).toBeNull();
    }
  });

  it("never throw when the browser refuses to read or write", () => {
    const full = new FullStorage();
    expect(saveLatestPlan(full, plan)).toBe(false);
    expect(writeSavedPlans(full, [savedPlan("a", "Plan A")])).toBe(false);
    expect(setRemembersLatest(full, false, plan)).toBe(false);

    expect(remembersLatest(blocked)).toBe(false);
    expect(loadLatestPlan(blocked)).toBeNull();
    expect(loadSavedPlans(blocked)).toEqual([]);
    expect(saveLatestPlan(blocked, plan)).toBe(false);
    expect(setRemembersLatest(blocked, true, plan)).toBe(false);
    expect(openingSettings("", blocked)).toEqual(defaultSettings);
  });

  it("match only when every setting matches", () => {
    expect(samePlan(plan, structuredClone(plan))).toBe(true);
    const changes: PlanSettings[] = [
      { ...plan, values: { ...plan.values, spend: plan.values.spend + 100 } },
      { ...plan, basis: "real" },
      { ...plan, scenario: "steady" },
      { ...plan, seed: plan.seed + 1 },
      { ...plan, flexible: false },
      { ...plan, maxCut: 40 },
      { ...plan, extras: { ...noExtras, fee: 0.5 } }
    ];
    for (const changed of changes) expect(samePlan(plan, changed)).toBe(false);
    // Which dollars and which markets don't change a plan itself.
    expect(changes.filter(changed => sameOdds(plan, changed))).toEqual([changes[1], changes[3]]);
  });
});

describe("saved plans", () => {
  it("put a new name first, and replace a plan saved under the same name in its place", () => {
    let count = 0;
    const makeId = () => `id-${++count}`;
    const first = upsertPlan([], "  Retire   at 55 ", plan, 1_000, makeId);
    expect(first.plan).toEqual({ id: "id-1", name: "Retire at 55", savedAt: 1_000, settings: plan });
    expect(first.replaced).toBeUndefined();

    const second = upsertPlan(first.plans, "Lean", defaultSettings, 2_000, makeId);
    expect(second.plans.map(item => item.name)).toEqual(["Lean", "Retire at 55"]);

    // Names match whatever their case: this updates the plan, keeping its id and its place.
    const third = upsertPlan(second.plans, "retire AT 55", defaultSettings, 3_000, makeId);
    expect(third.replaced).toBe(first.plan);
    expect(third.index).toBe(1);
    expect(third.plans).toHaveLength(2);
    expect(third.plans[1]).toEqual({ id: "id-1", name: "retire AT 55", savedAt: 3_000, settings: defaultSettings });

    // Undoing the update puts the earlier version back where it was.
    expect(restorePlan(third.plans, first.plan, third.index)).toEqual(second.plans);
  });

  it("are deleted and put back at their old place", () => {
    const [a, b, c] = [savedPlan("a", "A"), savedPlan("b", "B"), savedPlan("c", "C")];
    const removed = removePlan([a, b, c], "b");
    expect(removed).toEqual({ plans: [a, c], removed: b, index: 1 });
    expect(restorePlan(removed.plans, b, removed.index)).toEqual([a, b, c]);
    expect(restorePlan([a], b, 9)).toEqual([a, b]);
    expect(restorePlan([a], b, -2)).toEqual([b, a]);
    expect(removePlan([a, c], "missing")).toEqual({ plans: [a, c], index: -1 });
  });

  it("get tidy names, and a free “Plan N” when left unnamed", () => {
    expect(cleanName("  Retire \t early\n ")).toBe("Retire early");
    expect(cleanName("x".repeat(MAX_NAME_LENGTH - 1) + " yz")).toBe("x".repeat(MAX_NAME_LENGTH - 1));
    expect(cleanName("x".repeat(100))).toHaveLength(MAX_NAME_LENGTH);

    const plans = [savedPlan("a", "plan 1"), savedPlan("b", "Plan 3")];
    expect(suggestName([])).toBe("Plan 1");
    expect(suggestName(plans)).toBe("Plan 2");
    expect(findByName(plans, "  PLAN   1 ")).toBe(plans[0]);
    expect(findByName(plans, "  ")).toBeUndefined();
    expect(upsertPlan(plans, "   ", plan, 0, () => "new").plan.name).toBe("Plan 2");
  });

  it("round-trip through storage, leaving out entries that can't be read", () => {
    const storage = new MemoryStorage();
    expect(loadSavedPlans(storage)).toEqual([]);
    const plans = [savedPlan("a", "Retire at 55"), savedPlan("b", "Lean", defaultSettings)];
    expect(writeSavedPlans(storage, plans)).toBe(true);
    expect(loadSavedPlans(storage)).toEqual(plans);

    storage.setItem(STORAGE_KEYS.saved, JSON.stringify({
      format: 1,
      plans: [
        plans[0],
        "junk",
        { id: "", name: "No id", settings: plan },
        { id: "c", name: "   ", settings: plan },
        { id: "d", name: "No settings" },
        { ...plans[1], id: "a", name: "Same id as the first" },
        { id: "e", name: "Odd date", savedAt: "yesterday", settings: plan }
      ]
    }));
    expect(loadSavedPlans(storage)).toEqual([plans[0], { id: "e", name: "Odd date", savedAt: 0, settings: plan }]);

    for (const text of ["{not json", JSON.stringify({ format: 1, plans: "none" }), JSON.stringify({ format: 2, plans })]) {
      storage.setItem(STORAGE_KEYS.saved, text);
      expect(loadSavedPlans(storage)).toEqual([]);
    }
  });
});
