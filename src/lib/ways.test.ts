import { describe, expect, it } from "vitest";
import { noExtras, type Extras, type Income } from "./extras";
import { defaults } from "./projection";
import { drawNormals, runSimulation, searchPortfolioForSuccess, searchSpendForSuccess, simulateMarkets } from "./simulation";
import type { OddsPlan } from "./storage";
import { findWays, type Way } from "./ways";

const draws = drawNormals(1, 1_000);
const flow = (name: string, monthly: number, from: number, to: number | null = null, rises = true): Income => ({ name, monthly, from, to, rises, ...(["Pay","Wages","Extra pay","Part-time work"].includes(name)|| (name==="" && monthly===3000) ? {wage:"extend" as const} : {}) });
const security = flow("Social Security", 3_000, 8);
const withIncome = (...incomes: Income[]): Extras => ({ ...noExtras, incomes });

/** Someone who's 60 with $1.2M, spending $6,500 a month until 95. It lasts in 70% of the markets. */
const plan: OddsPlan = {
  values: { portfolio: 1_200_000, spend: 6_500, rate: 7, volatility: 11, inflation: 3, years: 35 },
  scenario: "steady",
  flexible: false,
  maxCut: 20,
  extras: withIncome(security),
  ages: { you: 60, partner: null },
  model: "steady"
};
/** The same person with less saved, who's paid $8,000 a month until 63. */
const working: OddsPlan = { ...plan, values: { ...plan.values, portfolio: 800_000 }, extras: withIncome(flow("Pay", 8_000, 1, 3), security) };

const simulated = ({ values, scenario, extras, model }: OddsPlan) => simulateMarkets(draws, values, scenario, extras, values.years, model);
const successOf = (from: OddsPlan) =>
  runSimulation(simulated(from), from.values.portfolio, from.values.spend, { guardrails: from.flexible ? { maxCut: from.maxCut } : null }).successRate;

function wayTo(from: OddsPlan, key: Way["key"]): Way {
  const way = findWays(from, draws).find(item => item.key === key);
  if (!way) throw new Error(`No way called ${key}.`);
  return way;
}
const keysOf = (from: OddsPlan) => findWays(from, draws).map(way => way.key);
/** How a way reads on the page. */
const reads = (from: OddsPlan, key: Way["key"]) => {
  const { name, note, change } = wayTo(from, key);
  return [name, change?.figure ?? null, note];
};

/** A changed plan with the change one step smaller. */
function oneStepLess(from: OddsPlan, key: Way["key"], to: OddsPlan): OddsPlan {
  if (key === "spend") return { ...to, values: { ...to.values, spend: to.values.spend + 1 } };
  if (key === "savings") return { ...to, values: { ...to.values, portfolio: to.values.portfolio - 1_000 } };
  if (key === "cuts") return to.maxCut === 5 ? from : { ...to, maxCut: to.maxCut - 5 };
  const incomes = to.extras.incomes.flatMap(income => {
    if (from.extras.incomes.includes(income)) return [income];
    const last = (income.to ?? 0) - 1;
    return last < income.from ? [] : [{ ...income, to: last }];
  });
  return { ...to, extras: { ...to.extras, incomes } };
}

describe("ways to reach 90%", () => {
  const plans: Record<string, OddsPlan> = {
    "a plan on savings and Social Security": plan,
    "still working": working,
    "taxes and fees": { ...plan, extras: { ...plan.extras, tax: 15, fee: 0.4 } },
    "an early crash": { ...plan, scenario: "early_bear" },
    "inflation that varies": { ...plan, model: "varying" },
    "real history": { ...working, model: "history" },
    "stagflation, with income that doesn't rise": {
      ...plan,
      values: { ...plan.values, portfolio: 500_000 },
      scenario: "stagflation",
      extras: withIncome(flow("Pension", 5_000, 1, null, false))
    },
    "guardrails already on": { ...plan, values: { ...plan.values, spend: 8_000 }, flexible: true, maxCut: 10 },
    "costs and less spending later": {
      ...plan,
      extras: {
        ...plan.extras,
        bills: [flow("Health insurance", 1_200, 1, 5), flow("Car", 500, 3, 7, false)],
        costs: [{ name: "Roof", amount: 40_000, year: 4 }],
        change: { percent: -10, from: 16 }
      }
    },
    "no age and a long horizon": { ...plan, values: { ...defaults, spend: 13_000 }, extras: noExtras, ages: null }
  };

  it.each(Object.entries(plans))("are each the smallest change that gets there: %s", (_, from) => {
    expect(successOf(from)).toBeLessThan(0.895);
    let reached = 0;
    for (const { key, change } of findWays(from, draws)) {
      if (!change) continue;
      reached++;
      expect(change.successRate).toBeGreaterThanOrEqual(0.9);
      expect(change.successRate).toBe(successOf(change.plan));
      expect(successOf(oneStepLess(from, key, change.plan))).toBeLessThan(0.9);
      // One kind of change at a time: everything else is as it was.
      const { values: { spend, portfolio, ...values }, extras: { incomes, ...extras }, flexible, maxCut, ...rest } = change.plan;
      expect({ ...rest, values, extras }).toEqual({
        scenario: from.scenario,
        ages: from.ages,
        model: from.model,
        values: { rate: from.values.rate, volatility: from.values.volatility, inflation: from.values.inflation, years: from.values.years },
        extras: { fee: from.extras.fee, tax: from.extras.tax, bills: from.extras.bills, change: from.extras.change, costs: from.extras.costs }
      });
      if (key !== "spend") expect(spend).toBe(from.values.spend);
      if (key !== "savings") expect(portfolio).toBe(from.values.portfolio);
      if (key !== "work") expect(incomes).toBe(from.extras.incomes);
      if (key !== "cuts") expect([flexible, maxCut]).toEqual([from.flexible, from.maxCut]);
    }
    expect(reached).toBeGreaterThanOrEqual(3);
  });

  it("read as plain changes, in ages or in years", () => {
    // $5,705 and $1,477,344 to the dollar come from a separate model of this plan.
    expect(reads(plan, "spend")).toEqual(["Spend less", "$5,705/mo", "$795 a month less"]);
    expect(reads(plan, "savings")).toEqual(["Start with more savings", "$1,478,000", "$278,000 more than now"]);
    expect(reads(plan, "work")).toEqual(["Work longer", "4 more years", "Earning $6,500/mo from age 60 to 64"]);
    expect(reads(plan, "cuts")).toEqual(["Cut back after bad markets", "Up to 15%", "Guardrails, never below $5,525/mo"]);
    expect(reads({ ...plan, ages: null }, "work")).toEqual(["Work longer", "4 more years", "Earning $6,500/mo in years 1–4"]);
  });

  it("say what's different about them with guardrails on or spending that changes", () => {
    const flexible: OddsPlan = { ...plan, values: { ...plan.values, spend: 8_000 }, flexible: true, maxCut: 10 };
    expect(wayTo(flexible, "spend").note).toMatch(/^\$[\d,]+ a month less to start$/);
    expect(wayTo(flexible, "cuts").name).toBe("Cut back further");
    const lessLater: OddsPlan = { ...plan, extras: { ...plan.extras, change: { percent: 10, from: 16 } } };
    expect(wayTo(lessLater, "cuts").note).toMatch(/^Guardrails, never more than \d+% below what you’ve planned$/);
  });

  it("keep pay coming that stops right before the savings are needed", () => {
    expect(reads(working, "work")).toEqual(["Work longer", "5 more years", "Pay until you’re 68, not 63"]);
    expect(reads({ ...working, ages: null }, "work")[2]).toBe("Pay until year 8, not year 3");
    expect(wayTo(working, "work").change?.plan.extras.incomes).toEqual([flow("Pay", 8_000, 1, 8), security]);

    // Both of a couple's pay, one of them unnamed. It doesn't have to cover all of the spending, or stop last.
    const both = { ...working, extras: withIncome(flow("Pay", 5_000, 1, 3), security, flow("", 3_000, 2, 3), flow("Rent", 900, 4, 9)) };
    const { note, change } = wayTo(both, "work");
    const to = change?.plan.extras.incomes[0].to ?? 0;
    expect(to).toBeGreaterThan(3);
    expect(note).toBe(`Pay and $3,000/mo until you’re ${60 + to}, not 63`);
    expect(change?.plan.extras.incomes).toEqual([flow("Pay", 5_000, 1, to), security, flow("", 3_000, 2, to), flow("Rent", 900, 4, 9)]);
  });

  it("add pay for what income doesn't cover when nothing stops, or carrying it on isn't enough", () => {
    expect(wayTo(plan, "work").change?.plan.extras.incomes).toEqual([security, flow("Wages", 6_500, 1, 4)]);

    const partTime = { ...plan, extras: withIncome(flow("Part-time work", 500, 1, 3), security) };
    // It's on top of the $500, and three of its four years were going to be worked anyway.
    expect(reads(partTime, "work")).toEqual(["Work longer", "4 years", "Earning $6,000/mo more from age 60 to 64"]);
    expect(wayTo(partTime, "work").change?.plan.extras.incomes).toEqual([...partTime.extras.incomes, flow("Extra pay", 6_000, 1, 4)]);
    const taxed = { ...partTime, extras: { ...partTime.extras, tax: 15 } };
    expect(wayTo(taxed, "work").note).toMatch(/^Earning \$7,148\/mo more before tax from age 60 to \d\d$/);

    // A pension covers it all until a mortgage starts.
    const mortgage = { ...plan, values: { ...plan.values, portfolio: 150_000 }, extras: { ...withIncome(flow("Pension", 6_500, 1)), bills: [flow("Mortgage", 2_000, 4, 20)] } };
    expect(wayTo(mortgage, "work").change?.plan.extras.incomes[1]).toMatchObject({ name: "Extra pay", monthly: 2_000, from: 4 });
  });

  it("leave the savings alone in the first year they'd be needed, tax included", () => {
    const taxed = { ...plan, extras: { ...plan.extras, tax: 15 } };
    const { note, change } = wayTo(taxed, "work");
    expect(note).toBe("Earning $7,648/mo before tax from age 60 to 68");
    const changed = change?.plan ?? taxed;
    const run = runSimulation(simulated(changed), 1_200_000, 6_500, { recordBalances: true });
    const { growth, years } = simulated(changed);
    for (const path of [0, 1, 500]) {
      const grown = 1_200_000 * growth[path * years] ** 12;
      const after = run.balances?.[path * (years + 1) + 1] ?? 0;
      // Pay is rounded up to a whole dollar, so at most a dollar a month is left over and invested.
      expect(after).toBeGreaterThanOrEqual(grown - 0.01);
      expect(after).toBeLessThan(grown + 15);
    }
  });

  it("say how far they were tried when no change of a kind is enough", () => {
    const hopeless: OddsPlan = { ...plan, values: { ...plan.values, portfolio: 300_000, spend: 10_000 }, extras: noExtras };
    expect(reads(hopeless, "work")).toEqual(["Work longer", null, "Not enough by itself, even until you’re 75."]);
    expect(reads(hopeless, "cuts")).toEqual(["Cut back after bad markets", null, "Not enough by itself, even with cuts of up to 50%."]);
    expect(reads({ ...hopeless, ages: null }, "work")[2]).toBe("Not enough by itself, even with 20 more years.");
    // A plan has to have some years left to live on its savings.
    const short: OddsPlan = { ...hopeless, ages: null, values: { ...hopeless.values, spend: 30_000, years: 10 } };
    expect(reads(short, "work")[2]).toBe("Not enough by itself, even with 9 more years.");
    // Pay that already runs to year 8 has one year left to go, and there's no room for more income.
    const nearlyAll = withIncome(flow("Pay", 1_000, 1, 8), ...Array.from({ length: 4 }, () => flow("", 10, 1)));
    expect(reads({ ...short, extras: nearlyAll }, "work")[2]).toBe("Not enough by itself, even with 1 more year.");

    const sunk: OddsPlan = { ...plan, extras: { ...plan.extras, costs: [{ name: "", amount: 10_000_000, year: 1 }, { name: "", amount: 10_000_000, year: 2 }] } };
    expect(reads(sunk, "spend")).toEqual(["Spend less", null, "Not enough by itself, even at $100/mo."]);
    expect(reads(sunk, "savings")).toEqual(["Start with more savings", null, "Not enough by itself, even with $10M."]);
  });

  it("leave out what can't apply", () => {
    // Income pays for all of the spending, and only a one-off cost sinks the plan.
    const covered = { ...plan, extras: { ...withIncome(flow("Pension", 7_000, 1)), costs: [{ name: "Boat", amount: 2_000_000, year: 2 }] } };
    expect(keysOf(covered)).toEqual(["spend", "savings", "cuts"]);
    expect(keysOf({ ...plan, ages: { you: 75, partner: null } })).toEqual(["spend", "savings", "cuts"]);
    expect(keysOf({ ...plan, ages: { you: 74, partner: null } })).toContain("work");
    // There's no room for another income, or for pay this high.
    expect(keysOf({ ...plan, extras: withIncome(security, ...Array.from({ length: 4 }, () => flow("", 10, 1))) })).not.toContain("work");
    expect(keysOf({ ...plan, values: { ...plan.values, spend: 45_000 }, extras: { ...noExtras, tax: 20 } })).not.toContain("work");
    // Savings and guardrails are already as high as they go.
    const most: OddsPlan = { ...plan, values: { ...plan.values, portfolio: 10_000_000, spend: 50_000 }, flexible: true, maxCut: 50 };
    expect(keysOf(most)).toEqual(["spend", "work"]);
  });
});

describe("searching for savings", () => {
  it("finds the least that reaches the target, in whole steps above what there is", () => {
    for (const guardrails of [null, { maxCut: 15 }]) {
      const markets = simulated({ ...plan, scenario: "early_bear" });
      const success = (portfolio: number) => runSimulation(markets, portfolio, 6_500, { guardrails }).successRate;
      for (const target of [0.5, 0.9, 1]) {
        const least = searchPortfolioForSuccess(markets, 6_500, target, guardrails, { above: 1_200_400, most: 10_000_000, step: 1_000 }) ?? 0;
        expect(least % 1_000).toBe(0);
        expect(least).toBeGreaterThan(1_200_400);
        expect(success(least)).toBeGreaterThanOrEqual(target);
        if (least > 1_201_000) expect(success(least - 1_000)).toBeLessThan(target);
      }
    }
  });

  it("takes the first step up when that's enough, and gives up when the most isn't", () => {
    const markets = simulated(plan);
    expect(searchPortfolioForSuccess(markets, 6_500, 0.6, null, { above: 1_200_400, most: 10_000_000, step: 1_000 })).toBe(1_201_000);
    expect(searchPortfolioForSuccess(markets, 6_500, 0.9, null, { above: 1_200_400, most: 1_477_000, step: 1_000 })).toBeNull();
    expect(searchPortfolioForSuccess(markets, 6_500, 0.9, null, { above: 1_200_400, most: 1_478_000, step: 1_000 })).toBe(1_478_000);
    expect(searchPortfolioForSuccess(markets, 6_500, 0.1, null, { above: 10_000_000, most: 10_000_000, step: 1_000 })).toBeNull();
  });
});

it("a search for spending stays under a spend that's too much", () => {
  const markets = simulated(plan);
  const enough = searchSpendForSuccess(markets, 1_200_000, 0.9, null);
  expect(searchSpendForSuccess(markets, 1_200_000, 0.9, null, 6_500)).toBe(enough);
  expect(searchSpendForSuccess(markets, 1_200_000, 0.9, null, enough)).toBeLessThanOrEqual(enough);
});
