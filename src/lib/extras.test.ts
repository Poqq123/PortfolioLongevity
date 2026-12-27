import { describe, expect, it } from "vitest";
import { buildCashFlow } from "./cashflow";
import { clampFee, describeExtras, noExtras, readExtras, returnAfterFee, sameExtras, type Bill, type Extras, type Income, type OneOffCost } from "./extras";
import {
  buildUrlSearch,
  calculateBenchmarks,
  defaults,
  firstWithdrawals,
  hasUrlState,
  parseUrlState,
  priceLevels,
  project,
  projectRuleComparison,
  rowsToCsv,
  type Assumptions,
  type ScenarioKey
} from "./projection";
import { drawNormals, hasPathFormula, mulberry32, runSimulation, searchSpendForSuccess, simulateMarkets, spendForSuccess, successAt, sustainableSpends } from "./simulation";
import { defaultSettings, readSettings, samePlan } from "./storage";

const PLANS: [Assumptions, ScenarioKey][] = [
  [defaults, "steady"],
  [{ ...defaults, volatility: 25, years: 40 }, "early_bear"],
  [{ ...defaults, rate: 5, volatility: 6, inflation: 4 }, "stagflation"],
  [{ portfolio: 800_000, spend: 3_000, rate: 6.5, volatility: 15, inflation: 2.5, years: 80 }, "lost_decade"]
];

const roundTrip = (extras: Extras) => parseUrlState(buildUrlSearch(defaults, "real", "steady", 1, null, extras)).extras;

describe("a plan without extras", () => {
  it("gives exactly the results it did before they existed", () => {
    // Recorded from the version before extras: funded months, ending balance to the cent, the two spend limits,
    // success rate and 90% spend in 1,000 markets, with fixed spending and then with guardrails.
    const recorded = [
      [720, 3256837.92, 12809.09892529669, 12063.80645625643, 0.526, 7670],
      [720, 3256837.92, 13723, 12063, 0.652, 8945],
      [256, 0, 8932, 6759, 0.239, 3422],
      [382, 0, 11004, 8327, 0.349, 4251],
      [226, 0, 4473, 1297, 0, 3314],
      [279, 0, 5488, 1432, 0, 4089],
      [333, 0, 2037, 1906, 0.123, 1065],
      [483, 0, 2454, 2286, 0.216, 1283]
    ];
    const results = PLANS.flatMap(([values, scenario]) => [null, { maxCut: 20 }].map(guardrails => {
      const { portfolio, spend, years } = values;
      const markets = simulateMarkets(drawNormals(1, 1_000), values, scenario, noExtras);
      const projection = project(values, scenario, guardrails, noExtras);
      const limits = calculateBenchmarks(values, scenario, guardrails, noExtras);
      return [
        projection.fundedMonths,
        Math.round(projection.rows[years].balance.real * 100) / 100,
        limits.maxSustainableSpend,
        limits.capitalPreservingSpend,
        runSimulation(markets, portfolio, spend, { guardrails }).successRate,
        guardrails
          ? searchSpendForSuccess(markets, portfolio, 0.9, guardrails)
          : spendForSuccess(sustainableSpends(markets, portfolio).sort(), 0.9)
      ];
    }));
    expect(results).toEqual(recorded);
  });

  it("adds nothing to its link, and opens from links and saved plans that never mention extras", () => {
    expect(buildUrlSearch(defaults, "real", "steady", 1, null, noExtras)).toBe(buildUrlSearch(defaults, "real", "steady", 1));
    expect(parseUrlState("?p=1000000").extras).toEqual(noExtras);
    const { extras, ...older } = defaultSettings;
    expect(extras).toEqual(noExtras);
    expect(readSettings(older)).toEqual(defaultSettings);
    expect(describeExtras(noExtras)).toEqual([]);
  });
});

describe("annual fee", () => {
  const withFee = (fee: number): Extras => ({ ...noExtras, fee });

  it("works like a lower return, in the projection and its limits", () => {
    const fee = 0.75;
    const lower = { ...defaults, rate: returnAfterFee(defaults.rate, fee) };
    expect(lower.rate).toBeCloseTo(7.19, 10);
    const charged = project(defaults, "steady", null, withFee(fee));
    const plain = project(lower);
    expect(charged.fundedMonths).toBe(plain.fundedMonths);
    charged.rows.forEach((row, year) => expect(row.balance.nominal).toBeCloseTo(plain.rows[year].balance.nominal, 2));
    const limits = calculateBenchmarks(defaults, "steady", null, withFee(fee));
    expect(limits.realReturnRate).toBeCloseTo(calculateBenchmarks(lower).realReturnRate, 10);
    const best = Math.floor(limits.maxSustainableSpend);
    expect(project({ ...defaults, spend: best }, "steady", null, withFee(fee)).fullyFunded).toBe(true);
    expect(project({ ...defaults, spend: best + 1 }, "steady", null, withFee(fee)).fullyFunded).toBe(false);
  });

  it("also comes out of a stress scenario's fixed years", () => {
    const row = project({ ...defaults, inflation: 0 }, "early_bear", null, withFee(1)).rows[1];
    // $3M losing 20% then a 1% fee, less a year of withdrawals that shrank along with it.
    expect(row.balance.nominal).toBeLessThan(3_000_000 * 0.8 * 0.99 - 12 * 12_000 * 0.8);
    expect(row.balance.nominal).toBeGreaterThan(3_000_000 * 0.8 * 0.99 - 12 * 12_000);
  });

  it("matches the projection in the simulations at 0% volatility, and lowers the odds otherwise", () => {
    const steady = { ...defaults, volatility: 0 };
    const run = runSimulation(simulateMarkets(drawNormals(2, 5), steady, "early_bear", withFee(1)), 3_000_000, 12_000, { recordBalances: true });
    const projection = project(steady, "early_bear", null, withFee(1));
    expect(run.fundedMonths[0]).toBe(projection.fundedMonths);
    expect(run.balances?.[1]).toBe(projection.rows[1].balance.nominal);
    const odds = [0, 0.5, 1, 3].map(fee => runSimulation(simulateMarkets(drawNormals(1), defaults, "steady", withFee(fee)), 3_000_000, 12_000).successRate);
    odds.slice(1).forEach((rate, index) => expect(rate).toBeLessThan(odds[index]));
  });

  it("keeps hundredths of a percent and stays on its slider", () => {
    expect(clampFee(0.034)).toBe(0.03);
    expect(clampFee(9)).toBe(3);
    expect(clampFee(-1)).toBe(0);
    expect(clampFee(Number.NaN)).toBe(0);
  });

  it("travels in links and saved plans, and makes a plan a different one", () => {
    expect(roundTrip(withFee(0.03))).toEqual(withFee(0.03));
    expect(parseUrlState("?fee=abc").extras).toEqual(noExtras);
    expect(hasUrlState("?fee=1")).toBe(true);
    const settings = { ...defaultSettings, extras: withFee(0.5) };
    expect(readSettings(JSON.parse(JSON.stringify(settings)))).toEqual(settings);
    expect(samePlan(settings, defaultSettings)).toBe(false);
    expect(sameExtras(withFee(0.5), withFee(0.5))).toBe(true);
  });
});

describe("income", () => {
  const income = (monthly: number, from: number, more: Partial<Income> = {}): Income => ({ name: "", monthly, from, to: null, rises: true, ...more });
  const withIncome = (...incomes: Income[]): Extras => ({ ...noExtras, incomes });
  const CASES: Extras[] = [
    withIncome(income(4_000, 21)),
    withIncome(income(9_000, 11)),
    withIncome(income(2_000, 1, { to: 8 }), income(3_000, 15, { rises: false })),
    { ...withIncome(income(15_000, 5, { to: 20 })), fee: 0.5 }
  ];

  it("raises the odds and the 90% spend by what an independent run of the same markets found", () => {
    for (const [from, odds, spend] of [[21, 0.681, 9_527], [11, 0.78, 10_469]]) {
      const markets = simulateMarkets(drawNormals(1, 1_000), defaults, "steady", withIncome(income(4_000, from)));
      expect(runSimulation(markets, 3_000_000, 12_000).successRate).toBe(odds);
      expect(spendForSuccess(sustainableSpends(markets, 3_000_000).sort(), 0.9)).toBe(spend);
    }
  });

  it("gives the same odds from the per-path formula as from running every path", () => {
    for (const [values, scenario] of PLANS) {
      for (const extras of CASES) {
        const markets = simulateMarkets(drawNormals(11, 300), values, scenario, extras);
        const sorted = sustainableSpends(markets, values.portfolio).sort();
        for (let spend = 500; spend <= 40_000; spend += 750) {
          expect(successAt(sorted, spend)).toBe(runSimulation(markets, values.portfolio, spend).successRate);
        }
        expect(searchSpendForSuccess(markets, values.portfolio, 0.9, null)).toBe(spendForSuccess(sorted, 0.9));
      }
    }
  });

  it("pays for spending first, invests what's left over, and accounts for every dollar", () => {
    const { rows } = project({ ...defaults, spend: 5_000 }, "steady", null, withIncome(income(8_000, 3, { to: 4 })));
    expect(rows[2].income.nominal).toBe(0);
    expect(rows[3].income.nominal).toBeCloseTo(12 * 8_000 * 1.03 ** 2, 6);
    expect(rows[3].withdrawn.nominal).toBeCloseTo(-12 * 3_000 * 1.03 ** 2, 6);
    expect(rows[5].income.nominal).toBe(0);
    for (const basis of ["nominal", "real"] as const) {
      for (const row of rows) {
        expect(row.startBalance[basis] + row.growth[basis] - row.withdrawn[basis]).toBeCloseTo(row.balance[basis], 4);
      }
    }
    // A fixed pension pays the same dollars whatever prices do.
    const fixed = project(defaults, "steady", null, withIncome(income(1_000, 1, { rises: false }))).rows;
    expect(fixed[30].income.nominal).toBe(12_000);
  });

  it("ends the plan the first time the money runs out, even if later income covers everything", () => {
    const values = { ...defaults, portfolio: 500_000, spend: 10_000, years: 30 };
    const result = project(values, "steady", null, withIncome(income(12_000, 15)));
    const alone = project(values);
    expect(result.depletionYear).toBe(alone.depletionYear);
    expect(result.fundedMonths).toBe(alone.fundedMonths);
    expect(result.rows[30].balance.nominal).toBe(0);
    expect(result.rows[30].income.nominal).toBeGreaterThan(0);
  });

  it("finds spend limits that hold to the dollar", () => {
    for (const [values, scenario] of PLANS) {
      for (const extras of CASES) {
        const limits = calculateBenchmarks(values, scenario, null, extras);
        const lasts = (spend: number) => project({ ...values, spend }, scenario, null, extras).fullyFunded;
        expect(lasts(limits.maxSustainableSpend)).toBe(true);
        expect(lasts(limits.maxSustainableSpend + 1)).toBe(false);
      }
    }
  });

  it("measures withdrawal rates and the 4% rule by what leaves the portfolio", () => {
    const extras = withIncome(income(3_000, 1), income(4_000, 10));
    const limits = calculateBenchmarks(defaults, "steady", null, extras);
    expect(limits.initialWithdrawalRate).toBeCloseTo(3.6, 10);
    expect(limits.standard4PercentSpend).toBe(13_000);
    expect(projectRuleComparison(defaults, "steady", null, extras).rule4.rows[1].withdrawn.nominal).toBeCloseTo(120_000, 6);
    expect(calculateBenchmarks({ ...defaults, spend: 2_000 }, "steady", null, extras).initialWithdrawalRate).toBe(0);
  });

  it("doesn't read planned income as a windfall under guardrails", () => {
    const { rows } = project(defaults, "steady", { maxCut: 20 }, withIncome(income(4_000, 11)));
    for (const year of [10, 11, 12, 15]) expect(rows[year].monthlySpend.real).toBe(12_000);
  });

  it("searches the 90% spend under guardrails to the dollar", () => {
    const guardrails = { maxCut: 20 };
    const markets = simulateMarkets(drawNormals(3, 400), defaults, "steady", CASES[0]);
    const spend = searchSpendForSuccess(markets, 3_000_000, 0.9, guardrails);
    expect(runSimulation(markets, 3_000_000, spend, { guardrails }).successRate).toBeGreaterThanOrEqual(0.9);
    expect(runSimulation(markets, 3_000_000, spend + 1, { guardrails }).successRate).toBeLessThan(0.9);
  });

  it("travels in links and saved plans, and shrugs off anything malformed", () => {
    const extras = withIncome(income(4_000, 21, { name: "Social Security" }), income(1_500, 6, { to: 15, rises: false, name: "Rent_& more" }));
    expect(roundTrip(extras)).toEqual(extras);
    expect(readExtras(JSON.parse(JSON.stringify(extras)))).toEqual(extras);
    expect(parseUrlState("?inc=abc&inc=500_0_c&inc=99999999_90-2_f_x&inc=-5_1_c").extras.incomes).toEqual([
      income(500, 1),
      income(50_000, 80, { to: 80, rises: false, name: "x" })
    ]);
    expect(readExtras({ incomes: [null, 3, { monthly: "4000", from: 1 }, { monthly: 100, from: 2 }] }).incomes).toEqual([income(100, 2)]);
    expect(parseUrlState("?" + "inc=1_1_c&".repeat(9)).extras.incomes).toHaveLength(5);
    expect(sameExtras(extras, withIncome(extras.incomes[0]))).toBe(false);
  });

  it("adds a column to the CSV only when there is some", () => {
    const { rows } = project(defaults, "steady", null, CASES[0]);
    expect(rowsToCsv(rows, "nominal").split("\n")[0]).toContain("Annual Income");
    expect(rowsToCsv(project(defaults).rows, "nominal")).not.toContain("Annual Income");
  });
});

describe("a plan that starts before the last paycheck", () => {
  // Three more years of work, then Social Security from year 8.
  const values = { portfolio: 1_200_000, spend: 6_500, rate: 7, volatility: 11, inflation: 3, years: 35 };
  const pay = (monthly: number, to: number | null, from = 1): Income => ({ name: "Pay", monthly, from, to, rises: true });
  const security: Income = { name: "Social Security", monthly: 3_000, from: 8, to: null, rises: true };
  const plan = (...incomes: Income[]): Extras => ({ ...noExtras, incomes });
  const working = plan(pay(9_000, 3), security);

  it("measures the withdrawal rate when pay stops, against what the savings have grown to", () => {
    const limits = calculateBenchmarks(values, "steady", null, working);
    const { rows } = project(values, "steady", null, working);
    expect(limits.firstWithdrawal?.year).toBe(4);
    expect(limits.firstWithdrawal?.leavesOut).toBe(false);
    expect(limits.initialWithdrawalRate).toBeCloseTo((rows[4].withdrawn.nominal / rows[4].startBalance.nominal) * 100, 9);
    expect(limits.initialWithdrawalRate).toBeCloseTo(5.42, 2);
    // The rate doesn't depend on the market scenario or the spending rule, as in a plan without income.
    const elsewhere = calculateBenchmarks(values, "stagflation", { maxCut: 20 }, working);
    expect(elsewhere.firstWithdrawal).toEqual(limits.firstWithdrawal);
    expect(elsewhere.standard4PercentSpend).toBe(limits.standard4PercentSpend);
  });

  it("starts the 4% and 3% rules then too, so they last", () => {
    for (const extras of [working, { ...working, tax: 15 }, { ...working, fee: 1, costs: [{ name: "", amount: 60_000, year: 2 }] }]) {
      const limits = calculateBenchmarks(values, "steady", null, extras);
      for (const [percent, spend, withdrawal] of [
        [4, limits.standard4PercentSpend, limits.rule4Withdrawal],
        [3, limits.conservative3PercentSpend, limits.rule3Withdrawal]
      ] as const) {
        const share = (amount: number) => {
          const { startBalance, withdrawn } = project({ ...values, spend: amount }, "steady", null, extras).rows[4];
          return (withdrawn.nominal / startBalance.nominal) * 100;
        };
        expect(withdrawal?.year).toBe(4);
        expect(share(spend)).toBeLessThanOrEqual(percent);
        expect(share(spend + 1)).toBeGreaterThan(percent);
        expect(project({ ...values, spend }, "steady", null, extras).fullyFunded).toBe(true);
      }
    }
    // They used to add three years of pay to their spending for good, $13,000 a month here, and ran out in year 14.
    expect(calculateBenchmarks(values, "steady", null, working).standard4PercentSpend).toBe(4_985);
  });

  it("leaves out income that stops, unless something takes its place", () => {
    const partTime = calculateBenchmarks(values, "steady", null, plan(pay(2_000, 5), security));
    expect(partTime.firstWithdrawal).toEqual({ year: 1, rate: 6.5, leavesOut: true, hasBills: false });
    expect(partTime.standard4PercentSpend).toBe(4_000);
    const taken = calculateBenchmarks(values, "steady", null, plan(pay(3_000, 7), security));
    expect(taken.firstWithdrawal).toMatchObject({ year: 1, leavesOut: false });
    expect(taken.initialWithdrawalRate).toBeCloseTo(3.5, 10);
    expect(taken.standard4PercentSpend).toBe(7_000);
  });

  it("has no withdrawal rate when income covers everything, and the rules spend on top of it", () => {
    const covered = calculateBenchmarks(values, "steady", null, plan(pay(9_000, null)));
    expect(covered.firstWithdrawal).toBeNull();
    expect(covered.initialWithdrawalRate).toBe(0);
    expect(covered.standard4PercentSpend).toBe(13_000);
    expect(covered.rule4Withdrawal?.rate).toBeCloseTo(4, 10);
  });

  it("says so when a one-off cost uses the savings up before they're needed", () => {
    const sunk = { ...plan(pay(9_000, 3)), costs: [{ name: "", amount: 2_000_000, year: 2 }] };
    const limits = calculateBenchmarks(values, "steady", null, sunk);
    expect(limits.firstWithdrawal).toEqual({ year: 4, rate: Infinity, leavesOut: false, hasBills: false });
    expect(limits.standard4PercentSpend).toBe(0);
    expect(limits.rule4Withdrawal).toBeNull();
  });
});

describe("regular costs", () => {
  // Age 60 with Social Security from 67: $6,500 a month of spending, before or including the costs.
  const values = { portfolio: 1_200_000, spend: 6_500, rate: 7, volatility: 11, inflation: 3, years: 35 };
  const incomes: Income[] = [{ name: "Social Security", monthly: 3_000, from: 8, to: null, rises: true }];
  const bill = (monthly: number, from: number, to: number | null, rises = true, name = ""): Bill => ({ name, monthly, from, to, rises });
  const mortgage = bill(1_800, 1, 12, false, "Mortgage");
  const insurance = bill(900, 1, 5, true, "Health insurance");
  const care = bill(6_000, 33, 35);
  const withBills = (...bills: Bill[]): Extras => ({ ...noExtras, incomes, bills });
  const CASES: Extras[] = [
    withBills(mortgage, insurance),
    withBills(care),
    { ...noExtras, bills: [bill(2_500, 3, null, false)] },
    { ...noExtras, fee: 0.5, tax: 18, bills: [bill(1_500, 1, 9), bill(700, 20, 30)], costs: [{ name: "", amount: 50_000, year: 1 }], change: { percent: -20, from: 12 } }
  ];

  it("move the odds by what a separate model of the same plans and markets found", () => {
    // That model took each cost off the income instead, before this app had regular costs.
    for (const [spend, bills, odds] of [[4_700, [mortgage], 0.961], [3_800, [mortgage, insurance], 0.998], [6_500, [care], 0.615], [6_500, [], 0.701]] as const) {
      const markets = simulateMarkets(drawNormals(1, 1_000), values, "steady", withBills(...bills));
      expect(runSimulation(markets, values.portfolio, spend).successRate).toBe(odds);
    }
  });

  it("give the same odds from the per-path formula as from running every path", () => {
    for (const [plan, scenario] of PLANS) {
      for (const extras of CASES) {
        const markets = simulateMarkets(drawNormals(13, 300), plan, scenario, extras);
        const sorted = sustainableSpends(markets, plan.portfolio).sort();
        for (let spend = 500; spend <= 40_000; spend += 750) {
          expect(successAt(sorted, spend)).toBe(runSimulation(markets, plan.portfolio, spend).successRate);
        }
        expect(searchSpendForSuccess(markets, plan.portfolio, 0.9, null)).toBe(spendForSuccess(sorted, 0.9));
      }
    }
  });

  it("are paid in their years, on top of spending, and account for every dollar", () => {
    const { rows } = project({ ...values, spend: 3_800 }, "steady", null, withBills(mortgage, insurance));
    // The mortgage stays the same number of dollars while the insurance follows prices.
    expect(rows[3].bills.nominal).toBeCloseTo(12 * (1_800 + 900 * 1.03 ** 2), 6);
    expect(rows[6].bills.nominal).toBe(12 * 1_800);
    expect(rows[13].bills.nominal).toBe(0);
    expect(rows[3].monthlySpend.real).toBe(3_800);
    const everything: Extras = { ...CASES[3], incomes };
    for (const extras of [...CASES, everything]) {
      const { rows, depletionYear } = project(values, "steady", null, extras);
      for (const row of rows.slice(1, depletionYear ?? undefined)) {
        expect(row.withdrawn.nominal + row.income.nominal).toBeCloseTo(
          row.monthlySpend.nominal * 12 + row.bills.nominal + row.cost.nominal + row.tax.nominal, 3
        );
        expect(row.startBalance.nominal + row.growth.nominal - row.withdrawn.nominal).toBeCloseTo(row.balance.nominal, 3);
      }
    }
  });

  it("stay as they are when spending changes, and don't set guardrails off when they start or stop", () => {
    const { rows } = project(defaults, "steady", null, { ...withBills(bill(1_000, 1, null)), change: { percent: -20, from: 21 } });
    expect(rows[21].monthlySpend.real).toBeCloseTo(9_600, 8);
    expect(rows[21].bills.real).toBeCloseTo(12_000, 8);
    // With steady returns, guardrails treat costs that are known from the start like having that much less saved.
    const extras = { ...noExtras, bills: [bill(3_000, 1, 10, false), bill(5_000, 30, 34)] };
    const { rate, inflation, years, portfolio } = defaults;
    const worth = buildCashFlow(extras, rate, priceLevels(inflation, years, "steady"), years)?.ahead[0] ?? 0;
    expect(worth).toBeLessThan(-250_000);
    for (const spend of [9_000, 11_000, 13_000]) {
      const spending = (saved: number, more?: Extras) =>
        project({ ...defaults, spend, portfolio: saved }, "steady", { maxCut: 20 }, more).rows.map(row => row.monthlySpend.real);
      const less = spending(portfolio + worth);
      spending(portfolio, extras).forEach((amount, year) => expect(amount).toBeCloseTo(less[year], 6));
    }
  });

  it("count towards the withdrawal rate and the rules in the year they're measured in", () => {
    const limits = calculateBenchmarks({ ...values, spend: 4_700 }, "steady", null, withBills(mortgage, care));
    expect(limits.firstWithdrawal).toEqual({ year: 1, rate: 6.5, leavesOut: false, hasBills: true });
    expect(limits.standard4PercentSpend).toBe(2_200);
    // Costs that are more than the rule allows leave nothing to spend.
    const heavy = calculateBenchmarks(values, "steady", null, withBills(bill(5_000, 1, 12)));
    expect(heavy.standard4PercentSpend).toBe(0);
    expect(heavy.rule4Withdrawal?.rate).toBeCloseTo(5, 10);
  });

  it("travel in links and saved plans, and shrug off anything malformed", () => {
    const extras = withBills(mortgage, bill(900, 1, 5, true, "Health_insurance"), care);
    expect(buildUrlSearch(defaults, "real", "steady", 1, null, extras)).toContain("bill=1800_1-12_f_Mortgage");
    expect(roundTrip(extras)).toEqual(extras);
    expect(readExtras(JSON.parse(JSON.stringify(extras)))).toEqual(extras);
    expect(parseUrlState("?bill=abc&bill=99999999_90-2_f_x&" + "bill=1_1_c&".repeat(9)).extras.bills).toHaveLength(4);
    expect(readExtras({ bills: [null, { monthly: 100, from: 2 }, { monthly: "5", from: 1 }] }).bills).toEqual([bill(100, 2, null)]);
    expect(sameExtras(extras, withBills(mortgage))).toBe(false);
    expect(hasUrlState("?bill=1800_1-12_f")).toBe(true);
    expect(describeExtras({ ...noExtras, bills: [mortgage] })).toEqual(["$1,800/mo for Mortgage in years 1–12"]);
    expect(describeExtras({ ...noExtras, bills: [care] })).toEqual(["$6,000/mo of regular costs in years 33–35"]);
    expect(describeExtras({ ...noExtras, bills: [mortgage, care] })).toEqual(["2 regular costs"]);
  });

  it("leave the 4% rule at the most it allows, whatever mix of pay, pensions and costs a plan has", () => {
    const random = mulberry32(77);
    const between = (low: number, high: number) => Math.round(low + random() * (high - low));
    let later = 0;
    for (let i = 0; i < 60; i++) {
      const years = between(15, 60);
      const plan = { portfolio: between(100_000, 2_000_000), spend: 5_000, rate: between(0, 10), inflation: between(0, 5), years };
      const works = between(1, 12);
      const extras: Extras = {
        ...noExtras,
        tax: random() < 0.3 ? between(5, 30) : 0,
        incomes: [
          { name: "", monthly: between(1_000, 15_000), from: 1, to: works, rises: random() < 0.7 },
          { name: "", monthly: between(0, 5_000), from: between(1, works + 8), to: null, rises: random() < 0.7 }
        ],
        bills: [bill(between(0, 3_000), 1, between(1, 20), random() < 0.5), bill(between(0, 9_000), between(5, years), null)],
        change: random() < 0.3 ? { percent: between(1, 9) * -10, from: between(2, years) } : null
      };
      const first = firstWithdrawals(plan, extras);
      const rate = (spend: number) => first(spend)?.rate ?? 0;
      const { standard4PercentSpend: spend, rule4Withdrawal } = calculateBenchmarks(plan, "steady", null, extras);
      if (spend > 0) expect(rate(spend)).toBeLessThanOrEqual(4 + 1e-9);
      if ((rule4Withdrawal?.year ?? 1) > 1) later++;
      for (let more = 1; more <= 30_000; more = Math.ceil(more * 1.15)) expect(rate(spend + more)).toBeGreaterThan(4);
    }
    // Enough of these start drawing on their savings after year 1 for the search to be worth checking.
    expect(later).toBeGreaterThan(20);
  });
});

describe("later spending and one-off costs", () => {
  const cost = (amount: number, year: number, name = ""): OneOffCost => ({ name, amount, year });
  const less: Extras = { ...noExtras, change: { percent: -20, from: 21 } };
  const roof: Extras = { ...noExtras, costs: [cost(200_000, 5)] };
  const CASES: Extras[] = [
    less,
    roof,
    { ...noExtras, change: { percent: 40, from: 8 }, costs: [cost(50_000, 1), cost(300_000, 12)] },
    { ...noExtras, fee: 0.5, change: { percent: -30, from: 15 }, costs: [cost(100_000, 9)], incomes: [{ name: "", monthly: 4_000, from: 12, to: null, rises: true }] }
  ];

  it("move the odds and the 90% spend by what an independent run of the same markets found", () => {
    for (const [extras, odds, spend] of [[less, 0.611, 8_422], [roof, 0.467, 7_203]] as const) {
      const markets = simulateMarkets(drawNormals(1, 1_000), defaults, "steady", extras);
      expect(runSimulation(markets, 3_000_000, 12_000).successRate).toBe(odds);
      expect(spendForSuccess(sustainableSpends(markets, 3_000_000).sort(), 0.9)).toBe(spend);
    }
  });

  it("give the same odds from the per-path formula as from running every path", () => {
    for (const [values, scenario] of PLANS) {
      for (const extras of CASES) {
        const markets = simulateMarkets(drawNormals(12, 300), values, scenario, extras);
        const sorted = sustainableSpends(markets, values.portfolio).sort();
        for (let spend = 500; spend <= 40_000; spend += 750) {
          expect(successAt(sorted, spend)).toBe(runSimulation(markets, values.portfolio, spend).successRate);
        }
        expect(searchSpendForSuccess(markets, values.portfolio, 0.9, null)).toBe(spendForSuccess(sorted, 0.9));
      }
    }
  });

  it("are paid when they fall due, and account for every dollar", () => {
    const { rows } = project(defaults, "steady", null, CASES[2]);
    expect(rows[7].monthlySpend.real).toBe(12_000);
    expect(rows[8].monthlySpend.real).toBeCloseTo(16_800, 8);
    expect(rows[1].cost.nominal).toBe(50_000);
    expect(rows[12].cost.real).toBeCloseTo(300_000, 6);
    expect(rows[1].withdrawn.nominal).toBeCloseTo(144_000 + 50_000, 6);
    for (const row of rows) {
      expect(row.startBalance.nominal + row.growth.nominal - row.withdrawn.nominal).toBeCloseTo(row.balance.nominal, 4);
    }
  });

  it("report no affordable spend when the costs alone run the money out", () => {
    const values = { ...defaults, portfolio: 200_000 };
    const ruin: Extras = { ...noExtras, costs: [cost(1_000_000, 2)] };
    const markets = simulateMarkets(drawNormals(1, 200), values, "steady", ruin);
    expect(spendForSuccess(sustainableSpends(markets, 200_000).sort(), 0.9)).toBe(0);
    for (const guardrails of [null, { maxCut: 20 }]) {
      expect(searchSpendForSuccess(markets, 200_000, 0.9, guardrails)).toBe(0);
      expect(calculateBenchmarks(values, "steady", guardrails, ruin).maxSustainableSpend).toBe(0);
      expect(runSimulation(markets, 200_000, 1_000, { guardrails }).successRate).toBe(0);
    }
  });

  it("don't set off guardrails in the year they come", () => {
    // The guardrails' own level: spending as a share of what was planned for that year.
    for (const spend of [10_000, 11_000, 12_000, 13_000]) {
      const { rows } = project({ ...defaults, spend }, "steady", { maxCut: 20 }, { ...less, costs: [cost(150_000, 21)] });
      const level = (year: number) => rows[year].monthlySpend.real / (spend * (year >= 21 ? 0.8 : 1));
      expect(level(21)).toBeCloseTo(level(20), 10);
      expect(level(22)).toBeCloseTo(level(20), 10);
    }
  });

  it("travel in links and saved plans, and shrug off anything malformed", () => {
    const extras: Extras = { ...noExtras, change: { percent: -20, from: 21 }, costs: [cost(200_000, 5, "House"), cost(40_000, 9)] };
    expect(roundTrip(extras)).toEqual(extras);
    expect(readExtras(JSON.parse(JSON.stringify(extras)))).toEqual(extras);
    expect(parseUrlState("?chg=-500_1").extras.change).toEqual({ percent: -90, from: 2 });
    for (const bad of ["0_5", "abc", "-20", "_5", ""]) expect(parseUrlState(`?chg=${bad}`).extras.change).toBeNull();
    expect(parseUrlState("?cost=x&cost=5_999&cost=-5_1").extras.costs).toEqual([cost(5, 80)]);
    expect(readExtras({ change: { percent: "-20", from: 3 }, costs: [{ amount: 5 }] })).toEqual(noExtras);
    expect(sameExtras(less, noExtras)).toBe(false);
    expect(hasUrlState("?chg=-20_21")).toBe(true);
  });
});

describe("tax rate", () => {
  const taxed = (tax: number, more: Partial<Extras> = {}): Extras => ({ ...noExtras, tax, ...more });
  const pension: Income = { name: "", monthly: 9_000, from: 6, to: null, rises: true };

  it("lowers the odds and the 90% spend by what an independent run of the same markets found", () => {
    const markets = simulateMarkets(drawNormals(1, 1_000), defaults, "steady", taxed(15));
    expect(runSimulation(markets, 3_000_000, 12_000).successRate).toBe(0.346);
    expect(spendForSuccess(sustainableSpends(markets, 3_000_000).sort(), 0.9)).toBe(6_519);
  });

  it("without income, works like spending that much more", () => {
    const plain = project({ ...defaults, spend: 12_500 });
    const { rows, fundedMonths } = project({ ...defaults, spend: 10_000 }, "steady", null, taxed(20));
    expect(fundedMonths).toBe(plain.fundedMonths);
    rows.forEach((row, year) => expect(row.balance.nominal).toBeCloseTo(plain.rows[year].balance.nominal, 1));
    expect(rows[1].monthlySpend.nominal).toBe(10_000);
    expect(rows[1].withdrawn.nominal).toBeCloseTo(150_000, 6);
    expect(rows[1].tax.nominal).toBeCloseTo(30_000, 6);
  });

  it("taxes income too, including what's invested, and accounts for every dollar", () => {
    const { rows } = project({ ...defaults, spend: 5_000, inflation: 0 }, "steady", null, taxed(20, { incomes: [pension] }));
    // $9,000 a month is $7,200 after tax: $5,000 is spent and $2,200 invested.
    expect(rows[6].withdrawn.nominal).toBeCloseTo(-12 * 2_200, 6);
    expect(rows[6].tax.nominal).toBeCloseTo(12 * 1_800, 6);
    for (const spend of [5_000, 8_000, 12_000]) {
      for (const row of project({ ...defaults, spend }, "steady", null, taxed(20, { incomes: [pension] })).rows.slice(1)) {
        // Everything that came in went to spending or tax.
        expect(row.withdrawn.nominal + row.income.nominal).toBeCloseTo(row.monthlySpend.nominal * 12 + row.tax.nominal, 4);
        expect(row.startBalance.nominal + row.growth.nominal - row.withdrawn.nominal).toBeCloseTo(row.balance.nominal, 4);
      }
    }
  });

  it("uses the per-path formula only where it holds, and the search everywhere", () => {
    const costs = [{ name: "", amount: 80_000, year: 3 }];
    for (const [values, scenario] of PLANS) {
      const markets = simulateMarkets(drawNormals(5, 300), values, scenario, taxed(18, { costs }));
      expect(hasPathFormula(markets)).toBe(true);
      const sorted = sustainableSpends(markets, values.portfolio).sort();
      for (let spend = 500; spend <= 30_000; spend += 750) {
        expect(successAt(sorted, spend)).toBe(runSimulation(markets, values.portfolio, spend).successRate);
      }

      const both = simulateMarkets(drawNormals(5, 300), values, scenario, taxed(18, { incomes: [pension] }));
      expect(hasPathFormula(both)).toBe(false);
      expect(() => sustainableSpends(both, values.portfolio)).toThrow();
      const spend = searchSpendForSuccess(both, values.portfolio, 0.9, null);
      expect(runSimulation(both, values.portfolio, spend).successRate).toBeGreaterThanOrEqual(0.9);
      expect(runSimulation(both, values.portfolio, spend + 1).successRate).toBeLessThan(0.9);
    }
  });

  it("starts the 4% rule from a 4% withdrawal, and spends what's left after tax", () => {
    const extras = taxed(25, { incomes: [{ ...pension, monthly: 2_000, from: 1 }] });
    const limits = calculateBenchmarks(defaults, "steady", null, extras);
    expect(limits.standard4PercentSpend).toBe(9_000);
    const { rule4 } = projectRuleComparison(defaults, "steady", null, extras);
    expect(rule4.rows[1].withdrawn.nominal).toBeCloseTo(120_000, 6);
    expect(calculateBenchmarks({ ...defaults, spend: 9_000 }, "steady", null, extras).initialWithdrawalRate).toBeCloseTo(4, 10);
  });

  it("travels in links and saved plans", () => {
    expect(roundTrip(taxed(12.5))).toEqual(taxed(12.5));
    expect(readExtras({ tax: 12.5 })).toEqual(taxed(12.5));
    expect(parseUrlState("?tax=90").extras.tax).toBe(50);
    expect(parseUrlState("?tax=").extras.tax).toBe(0);
    expect(rowsToCsv(project(defaults, "steady", null, taxed(10)).rows, "real")).toContain("Annual Taxes");
  });
});
