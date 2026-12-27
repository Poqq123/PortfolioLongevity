import { describe, expect, it } from "vitest";
import { noExtras, type Extras, type Income } from "./extras";
import { MODELS } from "./models";
import { differences, marketsEarningLess, marketsFor, modelOutcomes, outcomeOf, withLowerReturns, yearsCovered, yearsShown } from "./outcome";
import { calculateBenchmarks, project, type ScenarioKey } from "./projection";
import { drawNormals, lastsOn, runSimulation, simulateMarkets } from "./simulation";
import { defaultSettings, type OddsPlan } from "./storage";

const draws = drawNormals(1);
const pension: Income = { name: "Pension", monthly: 2_000, from: 8, to: null, rises: false };
const withIncome = (...incomes: Income[]): Extras => ({ ...noExtras, incomes });

/** Someone with $1M spending $3,500 a month for 30 years. */
const plan: OddsPlan = {
  ...defaultSettings,
  model: "steady",
  values: { portfolio: 1_000_000, spend: 3_500, rate: 8, volatility: 12, inflation: 3, years: 30 }
};
const change = (values: Partial<OddsPlan["values"]>, rest: Partial<OddsPlan> = {}): OddsPlan => ({ ...plan, ...rest, values: { ...plan.values, ...values } });
const successOf = ({ values, scenario, extras, flexible, maxCut, model }: OddsPlan) =>
  runSimulation(simulateMarkets(draws, values, scenario, extras, values.years, model), values.portfolio, values.spend, { guardrails: flexible ? { maxCut } : null }).successRate;

/** How a plan does with lower returns, as the page works it out. */
const lowerFor = (from: OddsPlan) => {
  const markets = marketsEarningLess(marketsFor(from, draws), from.values, from, draws);
  return markets && withLowerReturns(markets, from.values, from.flexible ? { maxCut: from.maxCut } : null);
};

describe("lower returns", () => {
  it("are the same markets with a point less a year", () => {
    const lower = lowerFor(plan);
    expect(lower).toMatchObject({ points: 1, rate: 7, successRate: successOf(change({ rate: 7 })) });
    expect(lower?.successRate).toBeLessThan(successOf(plan));
    expect(lower?.lasts).toBeLessThan(30 * 12);
  });

  it("never help, whatever the plan", () => {
    const scenarios: ScenarioKey[] = ["steady", "early_bear", "stagflation", "lost_decade"];
    for (const scenario of scenarios) {
      for (const extras of [noExtras, withIncome(pension), { ...withIncome(pension), tax: 15, fee: 0.5 }]) {
        const from = change({}, { scenario, extras });
        expect(lowerFor(from)?.successRate).toBeLessThanOrEqual(successOf(from));
      }
    }
  });

  it("match the steady projection at 0% volatility", () => {
    const from = change({ volatility: 0, spend: 5_500 });
    expect(lowerFor(from)?.lasts).toBe(project({ ...from.values, rate: 7 }).fundedMonths);
  });

  it("keep to the slider's steps, and stop at 0%", () => {
    expect(lowerFor(change({ rate: 8.3 }))).toMatchObject({ points: 1, rate: 7.3 });
    expect(lowerFor(change({ rate: 0.4 }))).toMatchObject({ points: 0.4, rate: 0 });
    expect(lowerFor(change({ rate: 0 }))).toBeNull();
  });

  it("come as a surprise to guardrails, which only matters when they value income ahead", () => {
    const flexible = { flexible: true, maxCut: 20 };
    expect(lowerFor(change({}, flexible))?.successRate).toBe(successOf(change({ rate: 7 }, flexible)));
    const { successRate } = lowerFor(change({}, { ...flexible, extras: withIncome(pension) })) ?? {};
    // Knowing about the lower return would value the pension higher, and cut spending less.
    expect(successRate).toBeGreaterThanOrEqual(successOf(change({ rate: 7 }, { ...flexible, extras: withIncome(pension) })));
  });
});

describe("a plan's outcome", () => {
  it("is what the page works out for the plan on screen", () => {
    const outcome = outcomeOf(plan, draws);
    expect(outcome.successRate).toBe(successOf(plan));
    const run = runSimulation(simulateMarkets(draws, plan.values), plan.values.portfolio, plan.values.spend);
    expect(Math.min(outcome.lasts, 30 * 12)).toBe(lastsOn(run, 0.9));
    expect(outcome.lifetime).toBeNull();
    // The 90% spend reaches 90%, and a dollar more doesn't.
    expect(successOf(change({ spend: outcome.successSpend }))).toBeGreaterThanOrEqual(0.9);
    expect(successOf(change({ spend: outcome.successSpend + 1 }))).toBeLessThan(0.9);
    // Both dollars are the same money.
    expect(outcome.left.nominal / outcome.left.real).toBeCloseTo(1.03 ** 30, 9);
  });

  it("finds the 90% spend with guardrails, and with tax on top of income", () => {
    for (const rest of [{ flexible: true }, { extras: { ...withIncome(pension), tax: 15 } }]) {
      const { successSpend } = outcomeOf(change({}, rest), draws);
      expect(successOf(change({ spend: successSpend }, rest))).toBeGreaterThanOrEqual(0.9);
      expect(successOf(change({ spend: successSpend + 1 }, rest))).toBeLessThan(0.9);
    }
  });

  it("leaves the steady-return ending at 0% volatility", () => {
    const { rows } = project(plan.values);
    expect(outcomeOf(change({ volatility: 0 }), draws).left.real).toBeCloseTo(rows[30].balance.real, 2);
    expect(outcomeOf(change({ volatility: 0 }), draws).successSpend).toBe(Math.floor(calculateBenchmarks(plan.values).maxSustainableSpend));
  });

  it("counts lives once there are ages, and two of them last longer than one", () => {
    const { lifetime, successRate } = outcomeOf(change({}, { ages: { you: 65, partner: null } }), draws);
    expect(lifetime).toBeGreaterThan(successRate);
    expect(outcomeOf(change({}, { ages: { you: 65, partner: 60 } }), draws).lifetime).toBeLessThan(lifetime ?? 0);
  });
});

describe("how long the money lasts", () => {
  it("goes on past the plan's end for as long as the money does", () => {
    // At 0% volatility every path is the steady one, which the projection can follow for 80 years.
    for (const spend of [3_900, 4_500, 5_000, 6_000]) {
      const from = change({ volatility: 0, spend, years: 20 });
      expect(outcomeOf(from, draws).lasts).toBe(project({ ...from.values, years: 80 }).fundedMonths);
    }
  });

  it("is the same however long the plan is, while its success rate isn't", () => {
    const rest: Partial<OddsPlan>[] = [
      {}, { scenario: "early_bear" }, { model: "varying" }, { model: "history" }, { ages: { you: 60, partner: 57 } },
      { extras: { ...withIncome(pension), tax: 15, fee: 0.5, costs: [{ name: "Roof", amount: 60_000, year: 34 }] } }
    ];
    for (const other of rest) {
      const [short, long] = [15, 45].map(years => outcomeOf(change({ years }, other), draws));
      expect(short.lasts).toBe(long.lasts);
      expect(short.lifetime).toBe(long.lifetime);
      expect(short.successRate).toBeGreaterThan(long.successRate);
    }
  });

  it("reaches the plan's end exactly when the plan reads as low risk", () => {
    for (let spend = 2_600; spend <= 4_400; spend += 100) {
      const { lasts, successRate } = outcomeOf(change({ spend }), draws);
      expect(lasts >= 30 * 12, `${spend}: ${successRate}`).toBe(Math.round(successRate * 100) >= 90);
    }
  });

  it("is followed until the longest life it's for is over, and told up to your own age 120", () => {
    const years = (ages: OddsPlan["ages"], horizon = 30) => {
      const from = change({ years: horizon }, { ages });
      return [yearsCovered(from), yearsShown(from)];
    };
    expect(years(null)).toEqual([80, 80]);
    expect(years({ you: 65, partner: null })).toEqual([55, 55]);
    expect(years({ you: 65, partner: 70 })).toEqual([55, 55]);
    expect(years({ you: 65, partner: 62 })).toEqual([58, 55]);
    // The draws stop at 80 years, and a plan is always followed to its end.
    expect(years({ you: 30, partner: 25 })).toEqual([80, 80]);
    expect(years({ you: 65, partner: null }, 60)).toEqual([60, 60]);
  });
});

describe("each market model's outcome", () => {
  it("is what the page shows once it's picked", () => {
    const outcomes = modelOutcomes(plan, draws);
    for (const { key } of MODELS) {
      const { lasts, successRate } = outcomeOf(change({}, { model: key }), draws);
      expect(outcomes[key]).toEqual({ lasts, successRate });
      expect(lowerFor(change({}, { model: key }))?.successRate).toBeLessThan(successRate);
    }
  });

  it("is named when plans don't share one", () => {
    expect(differences([plan, change({}, { model: "history" })])).toEqual([
      { label: "Market model", values: ["Steady inflation", "Real history, reshuffled"] }
    ]);
  });
});

describe("what sets plans apart", () => {
  it("is nothing between a plan and itself", () => {
    expect(differences([plan, change({})])).toEqual([]);
    // The deepest cut only counts with guardrails on.
    expect(differences([plan, change({}, { maxCut: 45 })])).toEqual([]);
  });

  it("names each input that isn't shared, in every plan", () => {
    const other = change({ spend: 4_000, years: 35 }, { flexible: true, maxCut: 25, scenario: "early_bear", ages: { you: 60, partner: null } });
    expect(differences([plan, other])).toEqual([
      { label: "Monthly spending", values: ["$3,500", "$4,000"] },
      { label: "Years to plan for", values: ["30 years", "35 years, to 95"] },
      { label: "Your age", values: ["Not set", "60"] },
      { label: "Stress test", values: ["None", "Early crash"] },
      { label: "Spending rule", values: ["Fixed", "Guardrails, cuts up to 25%"] }
    ]);
  });

  it("spells out income and costs, so two plans with as many of them still differ", () => {
    const work = (to: number): Income => ({ name: "Work", monthly: 5_000, from: 1, to, rises: true });
    const [first, second] = [3, 5].map(to => change({}, { extras: withIncome(work(to), pension), ages: { you: 60, partner: null } }));
    expect(differences([first, second])).toEqual([
      {
        label: "Income",
        values: [
          "$5,000/mo of Work from age 60 to 63; $2,000/mo of Pension from age 67, not rising with inflation",
          "$5,000/mo of Work from age 60 to 65; $2,000/mo of Pension from age 67, not rising with inflation"
        ]
      }
    ]);
    const costs = change({}, { extras: { ...noExtras, tax: 10, change: { percent: -20, from: 16 }, costs: [{ name: "Roof", amount: 30_000, year: 5 }] } });
    expect(differences([plan, costs])).toEqual([
      { label: "Later spending", values: ["None", "20% less spending from year 16"] },
      { label: "One-off costs", values: ["None", "$30,000 for Roof in year 5"] },
      { label: "Tax rate", values: ["0%", "10%"] }
    ]);
  });
});
