import { describe, expect, it } from "vitest";
import { chanceAlive, describeReach, lifetimeOdds, lifetimeYears, sensibleYears, type Ages } from "./ages";
import { describeExtras, noExtras, shiftYears, type Extras } from "./extras";
import { duringYears, fromYear, inYear, lastsUntil } from "./format";
import { buildUrlSearch, defaults, hasUrlState, parseUrlState, project, rowsToCsv, type Assumptions, type ScenarioKey } from "./projection";
import { drawNormals, MAX_YEARS, runSimulation, simulateMarkets } from "./simulation";
import { defaultSettings, readSettings, samePlan } from "./storage";

/** Someone of 60 with $1.2M who spends $6,500 a month until 95, with Social Security from 67. */
const RETIREE: Assumptions = { portfolio: 1_200_000, spend: 6_500, rate: 7, volatility: 11, inflation: 3, years: 35 };
const social = (from: number) => ({ name: "Social Security", monthly: 3_000, from, to: null, rises: true });
const withSocial: Extras = { ...noExtras, incomes: [social(8)] };

/** Everything a plan can date: something from now, until an age, between ages, once, and for good. */
const DATED: Extras = {
  ...noExtras,
  incomes: [social(8)],
  bills: [
    { name: "Mortgage", monthly: 1_800, from: 1, to: 12, rises: false },
    { name: "Health insurance", monthly: 1_200, from: 1, to: 5, rises: true },
    { name: "", monthly: 9_000, from: 23, to: 26, rises: true }
  ],
  change: { percent: -20, from: 16 },
  costs: [{ name: "Roof", amount: 40_000, year: 4 }]
};

describe("a plan in ages", () => {
  it("says when things happen by your age, and by plan year without one", () => {
    expect([inYear(4, 60), fromYear(8, 60), duringYears(1, 5, 60)]).toEqual(["at 63", "from age 67", "from age 60 to 65"]);
    expect([inYear(4, null), fromYear(8, null), duringYears(1, 5, null)]).toEqual(["in year 4", "from year 8", "in years 1–5"]);
    expect(describeExtras(withSocial, 60)).toEqual(["$3,000/mo of Social Security from age 67"]);
    expect(describeExtras({ ...DATED, incomes: [], bills: DATED.bills.slice(1, 2) }, 60)).toEqual([
      "$1,200/mo for Health insurance from age 60 to 65",
      "20% less spending from age 75",
      "$40,000 for Roof at 63"
    ]);
    // In the 25th year after turning 60 you're still 84.
    expect([lastsUntil(24 * 12 + 9, 35, 60), lastsUntil(35 * 12, 35, 60), lastsUntil(0, 35, 60)]).toEqual(["to 84", "to 95+", "to 60"]);
    expect([lastsUntil(24 * 12 + 9, 35, null), lastsUntil(35 * 12, 35, null)]).toEqual(["24 yrs 9 mo", "35+ yrs"]);
  });

  it("keeps everything at the same age when yours changes", () => {
    const { extras, over } = shiftYears(DATED, 60 - 62);
    expect(over).toEqual([]);
    const described = (plan: Extras, age: number) => [...plan.incomes, ...plan.bills].map(flow => describeExtras({ ...noExtras, incomes: [flow] }, age));
    // What's already being paid still is, so only where it stops is worth comparing.
    const stops = (plan: Extras, age: number) => plan.bills.map(({ to }) => (to === null ? null : age + to));
    expect(described(extras, 62)[0]).toEqual(described(DATED, 60)[0]);
    expect(described(extras, 62)[3]).toEqual(described(DATED, 60)[3]);
    expect(extras.bills.map(({ from }) => from)).toEqual([1, 1, 21]);
    expect(stops(extras, 62)).toEqual(stops(DATED, 60));
    expect(describeExtras({ ...extras, incomes: [], bills: [] }, 62)).toEqual(describeExtras({ ...DATED, incomes: [], bills: [] }, 60));
  });

  it("leaves out what's over before the plan starts, and says so", () => {
    // From 77, all that's left is Social Security and the years of care from 82.
    const { extras, over } = shiftYears(DATED, 60 - 77);
    expect(over).toEqual(["Mortgage", "Health insurance", "Roof", "the later change in spending"]);
    expect(extras).toEqual({ ...noExtras, incomes: [social(1)], bills: [{ ...DATED.bills[2], from: 6, to: 9 }] });
    // Rows nobody filled in go without a word.
    expect(shiftYears({ ...noExtras, costs: [{ name: "", amount: 0, year: 1 }] }, -1)).toEqual({ extras: noExtras, over: [] });
    expect(shiftYears(DATED, 0).extras).toBe(DATED);
  });

  it("travels in links and saved plans, and shrugs off anything malformed", () => {
    const link = (ages: Ages | null) => buildUrlSearch(defaults, "real", "steady", 1, null, noExtras, ages);
    for (const ages of [null, { you: 60, partner: null }, { you: 60, partner: 57 }]) {
      expect(parseUrlState(link(ages)).ages).toEqual(ages);
      expect(readSettings(JSON.parse(JSON.stringify({ ...defaultSettings, ages })))?.ages).toEqual(ages);
    }
    expect(link(null)).toBe(buildUrlSearch(defaults, "real", "steady", 1));
    expect(hasUrlState("?age=60")).toBe(true);

    expect(parseUrlState("?age=old").ages).toBeNull();
    expect(parseUrlState("?age=").ages).toBeNull();
    // A partner's age means nothing without yours.
    expect(parseUrlState("?partner=57").ages).toBeNull();
    expect(parseUrlState("?age=7&partner=400").ages).toEqual({ you: 18, partner: 100 });
    expect(parseUrlState("?age=60.4&partner=x").ages).toEqual({ you: 60, partner: null });
    const { ages: missing, ...older } = defaultSettings;
    expect(missing).toBeNull();
    expect(readSettings(older)).toEqual(defaultSettings);
    expect(readSettings({ ...defaultSettings, ages: { you: "60" } })?.ages).toBeNull();
    expect(readSettings({ ...defaultSettings, ages: 60 })?.ages).toBeNull();

    const plan = { ...defaultSettings, ages: { you: 60, partner: null } };
    expect(samePlan(plan, { ...defaultSettings, ages: { you: 60, partner: null } })).toBe(true);
    expect(samePlan(plan, defaultSettings)).toBe(false);
    expect(samePlan(plan, { ...plan, ages: { you: 60, partner: 57 } })).toBe(false);
  });

  it("adds your age to the CSV", () => {
    const { rows } = project(RETIREE);
    const [header, start, first, second] = rowsToCsv(rows, "real", undefined, undefined, undefined, 60).split("\n").map(line => line.split(","));
    expect(header[1]).toContain("Age at Start of Year");
    expect([start, first, second].map(cells => cells.slice(0, 2))).toEqual([["Start", "60"], ["1", "60"], ["2", "61"]]);
    expect(rowsToCsv(rows, "real")).not.toContain("Age");
  });
});

describe("how long people live", () => {
  it("follows Social Security's life table", () => {
    // Worked out apart from this code, straight from the published table.
    const yearsLeft = (you: number) => {
      const alive = chanceAlive({ you, partner: null }, 120 - you);
      return alive.slice(1).reduce((sum, chance, year) => sum + (alive[year] + chance) / 2, 0);
    };
    expect(yearsLeft(40)).toBeCloseTo(40.6146, 3);
    expect(yearsLeft(65)).toBeCloseTo(19.39, 3);
    expect(yearsLeft(90)).toBeCloseTo(4.4559, 3);
    expect(chanceAlive({ you: 60, partner: null }, 35)[35]).toBeCloseTo(0.106694, 5);
    expect(chanceAlive({ you: 60, partner: 52 }, 35)[35]).toBeCloseTo(0.449081, 5);
  });

  it("starts certain, only falls, and is over after 120", () => {
    for (const ages of [{ you: 18, partner: null }, { you: 100, partner: 100 }, { you: 60, partner: 18 }]) {
      const alive = chanceAlive(ages, 110);
      expect(alive).toHaveLength(111);
      expect(alive[0]).toBe(1);
      expect(alive.every((chance, year) => year === 0 || (chance <= alive[year - 1] && chance >= 0))).toBe(true);
      expect(alive[121 - Math.min(ages.you, ages.partner ?? 120)]).toBe(0);
    }
  });

  it("helps choose a horizon, and replaces one that almost nobody lives to see", () => {
    expect(describeReach({ you: 60, partner: null }, 35)).toBe("About 11% of people your age live that long.");
    expect(describeReach({ you: 60, partner: 52 }, 35)).toBe("In about 45% of couples your ages, at least one lives that long.");
    expect(describeReach({ you: 60, partner: null }, 60)).toBe("Almost nobody your age lives that long.");
    expect(sensibleYears(60, 60)).toBe(36);
    expect(sensibleYears(75, 60)).toBe(21);
    // Someone of 35 can live another 60 years.
    expect(sensibleYears(35, 60)).toBeNull();
    expect(sensibleYears(60, 40)).toBeNull();
  });
});

describe("the chance the money lasts as long as you live", () => {
  const draws = drawNormals(1, 1_000);
  const odds = (values: Assumptions, extras: Extras, ages: Ages) => {
    const years = Math.max(values.years, lifetimeYears(ages, MAX_YEARS));
    const markets = simulateMarkets(draws, { ...values, years }, "steady", extras, values.years);
    return lifetimeOdds(runSimulation(markets, values.portfolio, values.spend), ages);
  };

  it("matches a separate calculation of the same plans", () => {
    expect(odds(RETIREE, withSocial, { you: 60, partner: null })).toBeCloseTo(0.870529, 5);
    expect(odds(RETIREE, withSocial, { you: 60, partner: 60 })).toBeCloseTo(0.804076, 5);
    expect(odds(RETIREE, withSocial, { you: 60, partner: 52 })).toBeCloseTo(0.737114, 5);
    expect(odds(defaults, noExtras, { you: 35, partner: null })).toBeCloseTo(0.640318, 5);
    // It's about your life, not the horizon you happen to plan for.
    expect(odds({ ...RETIREE, years: 20 }, withSocial, { you: 60, partner: null })).toBe(odds(RETIREE, withSocial, { you: 60, partner: null }));
  });

  it("counts a path by the chance you're still alive when its money runs out", () => {
    const ages = { you: 60, partner: null };
    const alive = chanceAlive(ages, 60);
    const of = (...months: number[]) => lifetimeOdds({ paths: months.length, years: 60, fundedMonths: Int32Array.from(months) }, ages);
    expect(of(720)).toBe(1);
    expect(of(0)).toBe(0);
    expect(of(240)).toBeCloseTo(1 - alive[20], 12);
    // Half a year on, halfway to the next year's chance.
    expect(of(246)).toBeCloseTo(1 - (alive[20] + alive[21]) / 2, 12);
    expect(of(240, 720)).toBeCloseTo(1 - alive[20] / 2, 12);
  });

  it("runs on past the horizon without changing anything before it", () => {
    const { years, portfolio, spend } = RETIREE;
    for (const scenario of ["steady", "early_bear", "stagflation"] satisfies ScenarioKey[]) {
      for (const guardrails of [null, { maxCut: 25 }]) {
        const plan = runSimulation(simulateMarkets(draws, RETIREE, scenario, DATED), portfolio, spend, { recordBalances: true, guardrails });
        const life = runSimulation(simulateMarkets(draws, { ...RETIREE, years: 60 }, scenario, DATED, years), portfolio, spend, { recordBalances: true, guardrails });
        expect(Array.from(life.fundedMonths, months => Math.min(months, years * 12))).toEqual(Array.from(plan.fundedMonths));
        for (const path of [0, 1, 500, 999]) {
          const start = path * 61;
          expect(life.balances?.slice(start, start + years + 1)).toEqual(plan.balances?.slice(path * (years + 1), (path + 1) * (years + 1)));
        }
      }
    }
  });
});
