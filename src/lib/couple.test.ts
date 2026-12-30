import { describe, expect, it } from "vitest";
import { lifetimeOdds } from "./ages";
import { describeBenefits, lifetimeFor } from "./couple";
import { aloneLess, noExtras, withAloneLess, type Extras, type Income } from "./extras";
import { marketsFor, outcomeOf } from "./outcome";
import { drawNormals, runSimulation } from "./simulation";
import { defaultSettings, readSettings, settingsFromUrl, settingsToUrl, type OddsPlan } from "./storage";

const draws = drawNormals(1);
const check = (monthly: number, from: number, name = "Social Security", rises = true): Income => ({ name, monthly, from, to: null, rises });
const couple = (portfolio: number, spend: number, extras: Partial<Extras>, rest: Partial<OddsPlan> = {}): OddsPlan => ({
  ...defaultSettings,
  values: { portfolio, spend, rate: 7, volatility: 12.1, inflation: 2.5, years: 32 },
  ages: { you: 63, partner: 61 },
  extras: { ...noExtras, ...extras },
  ...rest
});
const lifetime = (plan: OddsPlan) => outcomeOf(plan, draws).lifetime ?? Number.NaN;

/** The plan's figure, beside what it would be if a first death changed nothing. */
function beside(plan: OddsPlan) {
  const { portfolio, spend } = plan.values;
  const guardrails = plan.flexible ? { maxCut: plan.maxCut } : null;
  const markets = marketsFor(plan, draws);
  const run = runSimulation(markets, portfolio, spend, { guardrails });
  return { now: lifetimeFor(plan, markets, run, guardrails), same: lifetimeOdds(run, plan.ages!) };
}

describe("a couple's money after the first death", () => {
  it.each([
    [1_000_000, 6_400, 2_600, 1_500, 0, 0.8504],
    [1_000_000, 6_400, 2_600, 1_500, 20, 0.9241],
    [700_000, 6_400, 2_400, 2_300, 0, 0.5471],
    [700_000, 6_400, 2_400, 2_300, 20, 0.6801],
    [800_000, 6_200, 2_500, 2_400, 20, 0.8937]
  ])("matches a separate simulation: $%i, spending $%i, checks of $%i and $%i, %i%% less", (portfolio, spend, yours, theirs, alone, expected) => {
    // That one draws when each of them dies and follows every month by itself, on 60,000 paths.
    const plan = couple(portfolio, spend, { alone, incomes: [check(yours, 5), check(theirs, 7, "Partner’s SS")] });
    expect(Math.abs(lifetime(plan) - expected)).toBeLessThan(0.005);
  });

  it("comes to the same as before when next to nothing changes, whatever the plan", () => {
    const incomes = [check(2_600, 5), check(1, 7)];
    const rest: [Partial<Extras>, Partial<OddsPlan>][] = [
      [{}, {}],
      [{}, { flexible: true, maxCut: 25 }],
      [{ tax: 15, fee: 0.5, costs: [{ name: "Roof", amount: 40_000, year: 12 }], change: { percent: -10, from: 15 } }, { model: "history" }],
      [{ accounts: { balances: [300_000, 500_000, 200_000], rates: [5, 15, 0], order: [0, 1, 2], surplus: 0 } }, {}],
      [{ accounts: { balances: [300_000, 500_000, 200_000], rates: [5, 15, 0], order: [2, 0, 1], surplus: 2 } }, { flexible: true, maxCut: 25 }]
    ];
    for (const [extras, settings] of rest) {
      const { now, same } = beside(couple(1_000_000, 6_400, { alone: 0, incomes, ...extras }, settings));
      expect(same).toBeLessThan(0.995);
      expect(now).toBeCloseTo(same, 2);
    }
  });

  it("stops the smaller of the checks due by then, whoever's is listed first", () => {
    const oddsWith = (...incomes: Income[]) => lifetime(couple(700_000, 6_400, { alone: 0, incomes }));
    const both = oddsWith(check(2_400, 5), check(1_500, 5));
    expect(oddsWith(check(1_500, 5), check(2_400, 5))).toBe(both);
    // A pension isn't a check that stops.
    expect(oddsWith(check(2_400, 5), check(1_500, 5, "Pension"))).toBeGreaterThan(both + 0.05);
    // Nor is one income that may cover them both.
    expect(oddsWith(check(3_900, 5))).toBeGreaterThan(both + 0.05);
  });

  it("only touches the odds over both lifetimes", () => {
    const incomes = [check(2_400, 5), check(2_300, 7)];
    const [none, half] = [0, 50].map(alone => outcomeOf(couple(700_000, 6_400, { incomes, alone }), draws));
    expect(half.lifetime).toBeGreaterThan(none.lifetime ?? 1);
    expect({ ...half, lifetime: 0 }).toEqual({ ...none, lifetime: 0 });
    const single = [0, 50].map(alone => lifetime(couple(700_000, 6_400, { incomes, alone }, { ages: { you: 63, partner: null } })));
    expect(single[0]).toBe(single[1]);
  });

  it("says what happens to the checks", () => {
    expect(describeBenefits(noExtras)).toBeNull();
    expect(describeBenefits({ ...noExtras, incomes: [check(2_000, 1, "Pension"), check(0, 1)] })).toBeNull();
    expect(describeBenefits({ ...noExtras, incomes: [check(2_000, 1)] })).toContain("enter each check separately");
    expect(describeBenefits({ ...noExtras, incomes: [check(2_000, 1), check(900, 1, "Spouse Social Security")] })).toBe("Only the larger Social Security check keeps coming.");
  });
});

describe("how much less one of a couple spends", () => {
  it("is 20% unless the plan says otherwise, 0 included", () => {
    expect(aloneLess(noExtras)).toBe(20);
    expect(aloneLess(withAloneLess(noExtras, 0))).toBe(0);
    expect(withAloneLess({ ...noExtras, alone: 5 }, 20)).toEqual(noExtras);
  });

  it("goes along in links and saved plans, which only name it when it's changed", () => {
    for (const less of [0, 20, 35]) {
      const plan = { ...defaultSettings, ages: { you: 63, partner: 61 }, extras: withAloneLess(noExtras, less) };
      const link = settingsToUrl(plan);
      expect(link.includes("alone=")).toBe(less !== 20);
      expect(aloneLess(settingsFromUrl(link).extras)).toBe(less);
      expect(readSettings(JSON.parse(JSON.stringify(plan)))).toEqual(plan);
    }
    for (const [text, less] of [["alone=400", 90], ["alone=-3", 0], ["alone=", 20], ["alone=abc", 20]] as const) {
      expect(aloneLess(settingsFromUrl("?p=1000000&" + text).extras)).toBe(less);
    }
  });
});
