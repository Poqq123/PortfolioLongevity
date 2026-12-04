export const inputs = [
  {
    key: "portfolio",
    label: "Starting Portfolio",
    hint: "Total invested savings you are drawing from at the start.",
    min: 100_000,
    max: 10_000_000,
    step: 10_000,
    initial: 3_000_000,
    low: "$100k",
    high: "$10M"
  },
  {
    key: "spend",
    label: "Target Monthly Spend",
    hint: "How much you withdraw each month in year 1 (rises yearly with inflation).",
    min: 1_000,
    max: 35_000,
    step: 100,
    initial: 12_000,
    low: "$1k",
    high: "$35k"
  },
  {
    key: "rate",
    label: "Nominal Market Return",
    hint: "Average yearly investment growth before inflation (historically ~7–10% for stocks/bonds).",
    min: 0,
    max: 15,
    step: 0.1,
    initial: 8,
    low: "0%",
    high: "15%"
  },
  {
    key: "inflation",
    label: "Annual Inflation",
    hint: "How fast everyday living costs rise each year (historically ~2.5–3.5%).",
    min: 0,
    max: 10,
    step: 0.1,
    initial: 3,
    low: "0%",
    high: "10%"
  },
  {
    key: "years",
    label: "Time Horizon",
    hint: "How many years you need your portfolio to last.",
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
    label: "Steady returns (Baseline)",
    shortLabel: "Steady baseline",
    summary: "Assumes your portfolio earns the exact same annual return every year with no market downturns."
  },
  {
    key: "early_bear",
    label: "Early bear crash (-20% Yr 1, -10% Yr 2)",
    shortLabel: "Early bear crash",
    summary: "Tests Sequence-of-Returns Risk: a sharp market drop in Years 1–2 forces you to sell investments while they are down, permanently shrinking the balance left to recover."
  },
  {
    key: "stagflation",
    label: "Stagflation shock (0% return, +3% inflation Yr 1–3)",
    shortLabel: "Stagflation shock",
    summary: "Simulates 3 years of flat 0% investment returns combined with a 3% inflation spike that permanently raises your monthly living costs."
  },
  {
    key: "lost_decade",
    label: "Flat market start (0% return Yr 1–5)",
    shortLabel: "5-year flat market",
    summary: "Simulates 5 years of 0% investment growth at the start of retirement while withdrawals still step up with inflation, before normal returns resume in Year 6."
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
  maxSustainableSpend: number;
  capitalPreservingSpend: number;
  spendDeltaToSustainable: number;
}

export function calculateBenchmarks({ portfolio, spend, rate, inflation, years }: Assumptions): Benchmarks {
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

  const maxSustainableSpend = annuityFactor > 0
    ? (portfolio * (1 + r) ** years) / (cashFlowFactor * annuityFactor)
    : 0;

  const capitalPreservingSpend = r > g
    ? (portfolio * (r - g)) / cashFlowFactor
    : 0;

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
  if (basis !== "nominal") params.set("basis", basis);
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
