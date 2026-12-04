export const inputs = [
  {
    key: "portfolio",
    label: "Starting portfolio",
    hint: "Invested savings you’ll draw from.",
    min: 100_000,
    max: 10_000_000,
    step: 10_000,
    initial: 3_000_000,
    low: "$100k",
    high: "$10M"
  },
  {
    key: "spend",
    label: "Monthly spend",
    hint: "What you withdraw each month in year 1. It rises with inflation every year.",
    // Wide enough that the 3% rule on the smallest portfolio and the max sustainable spend on the
    // largest (at default returns) both fit, so the spend shortcuts never fall outside it.
    min: 100,
    max: 50_000,
    step: 100,
    initial: 12_000,
    low: "$100",
    high: "$50k"
  },
  {
    key: "rate",
    label: "Market return",
    hint: "Average yearly growth before inflation. Stock/bond mixes have historically earned ~7–10%.",
    min: 0,
    max: 15,
    step: 0.1,
    initial: 8,
    low: "0%",
    high: "15%"
  },
  {
    key: "inflation",
    label: "Inflation",
    hint: "How fast living costs rise each year. Historically ~2.5–3.5%.",
    min: 0,
    max: 10,
    step: 0.1,
    initial: 3,
    low: "0%",
    high: "10%"
  },
  {
    key: "years",
    label: "Time horizon",
    hint: "How many years the money needs to last.",
    min: 10,
    max: 80,
    step: 1,
    initial: 60,
    low: "10 years",
    high: "80 years"
  }
] as const;

export type InputKey = typeof inputs[number]["key"];
export type Assumptions = Record<InputKey, number>;
export type Basis = "nominal" | "real";
export type ScenarioKey = "steady" | "early_bear" | "stagflation" | "lost_decade";

export interface ScenarioDefinition {
  key: ScenarioKey;
  label: string;
  shortLabel: string;
  summary: string;
}

export const scenarios: readonly ScenarioDefinition[] = [
  {
    key: "steady",
    label: "Steady returns",
    shortLabel: "Steady",
    summary: "Your portfolio earns the same return every year, with no downturns."
  },
  {
    key: "early_bear",
    label: "Early crash (−20% in year 1, −10% in year 2)",
    shortLabel: "Early crash",
    summary: "Tests sequence-of-returns risk: a sharp drop in years 1–2 forces you to sell while prices are down, permanently shrinking what’s left to recover."
  },
  {
    key: "stagflation",
    label: "Stagflation (0% returns and +3% inflation, years 1–3)",
    shortLabel: "Stagflation",
    summary: "Three years of flat returns plus an inflation spike that permanently raises your monthly costs."
  },
  {
    key: "lost_decade",
    label: "Flat start (0% returns, years 1–5)",
    shortLabel: "Flat 5 years",
    summary: "Five years of zero growth while withdrawals keep rising with inflation; normal returns resume in year 6."
  }
] as const;

export const defaults = Object.fromEntries(inputs.map(input => [input.key, input.initial])) as Assumptions;

export const currency = (amount: number) => amount.toLocaleString("en-US", {
  style: "currency", currency: "USD", maximumFractionDigits: 0
});
export const compactMoney = (amount: number, digits = 2) => amount.toLocaleString("en-US", {
  style: "currency", currency: "USD", notation: "compact", minimumFractionDigits: 0, maximumFractionDigits: digits
});

export function formatInput(key: InputKey, value: number) {
  if (key === "portfolio" || key === "spend") return currency(value);
  if (key === "years") return value + " years";
  return value.toFixed(1) + "%";
}

/** The slider settings (range, step, end labels) for one input. */
export function inputConfig(key: InputKey) {
  const config = inputs.find(item => item.key === key);
  if (!config) throw new Error(`Unknown input: ${key}`);
  return config;
}

export function clampInput(key: InputKey, rawValue: number): number {
  const config = inputs.find(item => item.key === key);
  if (!config || !Number.isFinite(rawValue)) return defaults[key];
  const clamped = Math.min(config.max, Math.max(config.min, rawValue));
  if (key === "years" || key === "portfolio" || key === "spend") {
    return Math.round(clamped);
  }
  return Math.round(clamped * 10) / 10;
}

export interface YearPoint {
  year: number;
  startBalance: Record<Basis, number>;
  monthlySpend: Record<Basis, number>;
  growth: Record<Basis, number>;
  withdrawn: Record<Basis, number>;
  balance: Record<Basis, number>;
  depletedMonth: number | null;
}

export interface Benchmarks {
  initialWithdrawalRate: number;
  realReturnRate: number;
  standard4PercentSpend: number;
  conservative3PercentSpend: number;
  /**
   * The highest monthly spend that lasts the whole horizon: exact under steady returns, whole
   * dollars under a stress scenario. Round it down, never up, before spending it.
   */
  maxSustainableSpend: number;
  /**
   * The highest monthly spend that ends the horizon with the starting buying power intact
   * (under steady returns it never dips below it). 0 when no spend does.
   */
  capitalPreservingSpend: number;
  spendDeltaToSustainable: number;
}

/**
 * The highest whole-dollar monthly spend from 0 to `upper` for which `works` holds, or 0 if none
 * does. `works` must hold up to some spend and fail above it: spending more never helps.
 */
function highestSpend(works: (monthlySpend: number) => boolean, upper: number): number {
  if (!works(0)) return 0;
  let low = 0;
  let high = Math.ceil(upper);
  if (works(high)) return high;
  while (high - low > 1) {
    const mid = Math.floor((low + high) / 2);
    if (works(mid)) low = mid;
    else high = mid;
  }
  return low;
}

export function calculateBenchmarks(values: Assumptions, scenario: ScenarioKey = "steady"): Benchmarks {
  const { portfolio, spend, rate, inflation, years } = values;
  const r = rate / 100;
  const g = inflation / 100;
  const initialWithdrawalRate = portfolio > 0 ? (spend * 12 / portfolio) * 100 : 0;
  const realReturnRate = ((1 + r) / (1 + g) - 1) * 100;

  const standard4PercentSpend = (portfolio * 0.04) / 12;
  const conservative3PercentSpend = (portfolio * 0.03) / 12;

  const monthlyRate = (1 + r) ** (1 / 12) - 1;
  const cashFlowFactor = Math.abs(r) < 1e-9 ? 12 : r / monthlyRate;

  let annuityFactor: number;
  if (Math.abs(r - g) < 1e-9) {
    annuityFactor = years * (1 + r) ** (years - 1);
  } else {
    annuityFactor = ((1 + r) ** years - (1 + g) ** years) / (r - g);
  }

  let maxSustainableSpend = annuityFactor > 0
    ? (portfolio * (1 + r) ** years) / (cashFlowFactor * annuityFactor)
    : 0;

  let capitalPreservingSpend = r > g
    ? (portfolio * (r - g)) / cashFlowFactor
    : 0;

  // The closed forms above assume steady returns. A stress scenario changes returns and inflation
  // year by year, so search its own projection instead. Spending the whole portfolio every month
  // fails both tests, which bounds the search.
  if (scenario !== "steady") {
    const run = (monthlySpend: number) => project({ ...values, spend: monthlySpend }, scenario);
    maxSustainableSpend = highestSpend(monthlySpend => run(monthlySpend).fullyFunded, portfolio);
    capitalPreservingSpend = highestSpend(
      monthlySpend => run(monthlySpend).rows[years].balance.real >= portfolio,
      portfolio
    );
  }

  return {
    initialWithdrawalRate,
    realReturnRate,
    standard4PercentSpend,
    conservative3PercentSpend,
    maxSustainableSpend,
    capitalPreservingSpend,
    spendDeltaToSustainable: maxSustainableSpend - spend
  };
}

function getScenarioYearRates(scenario: ScenarioKey, year: number, baseRate: number, baseInflation: number) {
  if (scenario === "early_bear") {
    if (year === 1) return { rate: -20, inflation: baseInflation };
    if (year === 2) return { rate: -10, inflation: baseInflation };
  } else if (scenario === "stagflation") {
    if (year <= 3) return { rate: 0, inflation: baseInflation + 3 };
  } else if (scenario === "lost_decade") {
    if (year <= 5) return { rate: 0, inflation: baseInflation };
  }
  return { rate: baseRate, inflation: baseInflation };
}

export function project({ portfolio, spend, rate, inflation, years }: Assumptions, scenario: ScenarioKey = "steady") {
  const steadyMonthlyGrowth = (1 + rate / 100) ** (1 / 12);
  const steadyAnnualPrices = 1 + inflation / 100;
  const rows: YearPoint[] = [{
    year: 0,
    startBalance: { nominal: portfolio, real: portfolio },
    monthlySpend: { nominal: spend, real: spend },
    growth: { nominal: 0, real: 0 },
    balance: { nominal: portfolio, real: portfolio },
    withdrawn: { nominal: 0, real: 0 },
    depletedMonth: null
  }];
  const total = { nominal: 0, real: 0 };
  const totalGrowth = { nominal: 0, real: 0 };
  let balance = portfolio;
  let fundedMonths = 0;
  let depletionYear: number | null = null;
  let depletionMonthInYear: number | null = null;

  let cumulativePriceStartOfYear = 1;

  for (let year = 1; year <= years; year++) {
    const startNominal = balance;
    const startReal = scenario === "steady"
      ? startNominal / steadyAnnualPrices ** (year - 1)
      : startNominal / cumulativePriceStartOfYear;

    const yearRates = getScenarioYearRates(scenario, year, rate, inflation);
    const monthlyGrowth = scenario === "steady"
      ? steadyMonthlyGrowth
      : (1 + yearRates.rate / 100) ** (1 / 12);
    const annualPrices = scenario === "steady"
      ? steadyAnnualPrices
      : 1 + yearRates.inflation / 100;

    const target = scenario === "steady"
      ? spend * steadyAnnualPrices ** (year - 1)
      : spend * cumulativePriceStartOfYear;

    const monthlySpendReal = scenario === "steady"
      ? spend
      : target / cumulativePriceStartOfYear;

    const withdrawn = { nominal: 0, real: 0 };
    let nominalGrowthThisYear = 0;
    let depletedMonth: number | null = null;

    for (let month = 1; month <= 12; month++) {
      const beforeGrowth = balance;
      balance *= monthlyGrowth;
      nominalGrowthThisYear += balance - beforeGrowth;

      const payment = Math.min(target, balance);
      if (payment + 0.000001 >= target) {
        fundedMonths++;
      } else if (depletionYear === null) {
        depletionYear = year;
        depletionMonthInYear = month;
        depletedMonth = month;
      }
      balance -= payment;
      withdrawn.nominal += payment;
      const monthPriceDiscount = scenario === "steady"
        ? steadyAnnualPrices ** (year - 1 + month / 12)
        : cumulativePriceStartOfYear * annualPrices ** (month / 12);
      withdrawn.real += payment / monthPriceDiscount;
    }

    const endPriceDiscount = scenario === "steady"
      ? steadyAnnualPrices ** year
      : cumulativePriceStartOfYear * annualPrices;

    const endReal = balance / endPriceDiscount;
    const realGrowthThisYear = endReal - startReal + withdrawn.real;

    total.nominal += withdrawn.nominal;
    total.real += withdrawn.real;
    totalGrowth.nominal += nominalGrowthThisYear;
    totalGrowth.real += realGrowthThisYear;

    rows.push({
      year,
      startBalance: { nominal: startNominal, real: startReal },
      monthlySpend: { nominal: target, real: monthlySpendReal },
      growth: { nominal: nominalGrowthThisYear, real: realGrowthThisYear },
      withdrawn,
      balance: { nominal: balance, real: endReal },
      depletedMonth
    });

    cumulativePriceStartOfYear = endPriceDiscount;
  }

  return {
    rows,
    total,
    totalGrowth,
    fundedMonths,
    fullyFunded: fundedMonths === years * 12,
    depletionYear,
    depletionMonthInYear
  };
}

export type Projection = ReturnType<typeof project>;

export interface RuleComparisonProjections {
  custom: Projection;
  rule4: Projection;
  rule3: Projection;
  rule4MonthlySpend: number;
  rule3MonthlySpend: number;
}

export function projectRuleComparison(values: Assumptions, scenario: ScenarioKey = "steady"): RuleComparisonProjections {
  const rule4MonthlySpend = (values.portfolio * 0.04) / 12;
  const rule3MonthlySpend = (values.portfolio * 0.03) / 12;
  return {
    custom: project(values, scenario),
    rule4: project({ ...values, spend: rule4MonthlySpend }, scenario),
    rule3: project({ ...values, spend: rule3MonthlySpend }, scenario),
    rule4MonthlySpend,
    rule3MonthlySpend
  };
}

const PARAM_MAP: Record<InputKey, string> = {
  portfolio: "p",
  spend: "s",
  rate: "r",
  inflation: "i",
  years: "y"
};

export function parseUrlState(search: string): {
  values: Assumptions;
  basis?: Basis;
  scenario?: ScenarioKey;
} {
  const params = new URLSearchParams(search);
  const values: Assumptions = { ...defaults };
  (Object.keys(PARAM_MAP) as InputKey[]).forEach(key => {
    const raw = params.get(PARAM_MAP[key]);
    if (raw !== null && raw.trim() !== "") {
      const parsed = Number(raw);
      if (Number.isFinite(parsed)) {
        values[key] = clampInput(key, parsed);
      }
    }
  });
  const rawBasis = params.get("basis");
  const basis: Basis | undefined = rawBasis === "real" || rawBasis === "nominal" ? rawBasis : undefined;
  const rawScenario = params.get("scenario");
  const validScenarios: ScenarioKey[] = ["steady", "early_bear", "stagflation", "lost_decade"];
  const scenario = validScenarios.includes(rawScenario as ScenarioKey)
    ? (rawScenario as ScenarioKey)
    : undefined;

  return { values, basis, scenario };
}

export function buildUrlSearch(values: Assumptions, basis: Basis, scenario: ScenarioKey): string {
  const params = new URLSearchParams();
  (Object.keys(PARAM_MAP) as InputKey[]).forEach(key => {
    params.set(PARAM_MAP[key], String(values[key]));
  });
  // Always written: a missing basis reads as the app's default (today's dollars).
  params.set("basis", basis);
  if (scenario !== "steady") params.set("scenario", scenario);
  return "?" + params.toString();
}

export function rowsToCsv(
  rows: YearPoint[],
  basis: Basis,
  rule4Rows?: YearPoint[],
  rule3Rows?: YearPoint[]
): string {
  const basisLabel = basis === "real" ? "Today's Dollars (Real)" : "Future Dollars (Nominal)";
  const columns = [
    "Year",
    `Starting Balance (${basisLabel})`,
    `Custom Monthly Spend (${basisLabel})`,
    `Investment Growth (${basisLabel})`,
    `Annual Withdrawn (${basisLabel})`,
    `Custom Ending Balance (${basisLabel})`
  ];
  if (rule4Rows && rule3Rows) {
    columns.push(`Standard 4% Rule Ending Balance (${basisLabel})`);
    columns.push(`Conservative 3% Rule Ending Balance (${basisLabel})`);
  }
  columns.push("Status");

  const body = rows.map((row, index) => {
    const status = row.year === 0
      ? "Initial"
      : row.depletedMonth !== null
        ? `Depleted in Month ${row.depletedMonth}`
        : row.balance[basis] <= 0
          ? "Exhausted"
          : "Funded";
    const line: (string | number)[] = [
      row.year === 0 ? "Start" : row.year,
      Math.round(row.startBalance[basis]),
      Math.round(row.monthlySpend[basis]),
      Math.round(row.growth[basis]),
      Math.round(row.withdrawn[basis]),
      Math.round(row.balance[basis])
    ];
    if (rule4Rows && rule3Rows) {
      line.push(Math.round(rule4Rows[index]?.balance[basis] ?? 0));
      line.push(Math.round(rule3Rows[index]?.balance[basis] ?? 0));
    }
    line.push(`"${status}"`);
    return line.join(",");
  });

  return [columns.join(","), ...body].join("\n");
}
