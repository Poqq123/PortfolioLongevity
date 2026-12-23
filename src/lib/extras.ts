/**
 * The optional parts of a plan, on top of the main inputs. Every one of them starts off, and a plan with
 * all of them off gives exactly the results it did before they existed.
 */
export interface Extras {
  /** Advisory and fund fees, in percent of the balance per year. */
  fee: number;
  /** Money from outside the portfolio. It pays for spending first, and anything over that is invested. */
  incomes: Income[];
}

export interface Income {
  name: string;
  /** Dollars a month: today's dollars if it rises with inflation, the dollars actually paid if it doesn't. */
  monthly: number;
  /** The first plan year it pays in. Year 1 is the first year of the plan. */
  from: number;
  /** The last plan year it pays in, or null when it never stops. */
  to: number | null;
  rises: boolean;
}

export const noExtras: Extras = { fee: 0, incomes: [] };

/** How many sources of income a plan can have. */
export const MAX_INCOMES = 5;
export const MAX_LABEL_LENGTH = 40;
export const incomeInput = { min: 0, max: 50_000, low: "$0", high: "$50k" } as const;
/** Plan years an income can start or stop in: up to the longest horizon. */
export const planYearInput = { min: 1, max: 80, low: "year 1", high: "year 80" } as const;

export const feeInput = { min: 0, max: 3, step: 0.05, low: "0%", high: "3%" } as const;

/** Fund fees run to hundredths of a percent (0.03%), so fees keep two decimals where the other rates keep one. */
export function clampFee(rawValue: number): number {
  if (!Number.isFinite(rawValue)) return noExtras.fee;
  return Math.round(Math.min(feeInput.max, Math.max(feeInput.min, rawValue)) * 100) / 100;
}

/** The share of the balance left after a year's fee. Exactly 1 without one. */
export const feeKeeps = (fee: number) => 1 - fee / 100;

/** The yearly return after the fee, both in percent. */
export function returnAfterFee(rate: number, fee: number): number {
  return fee === 0 ? rate : ((1 + rate / 100) * feeKeeps(fee) - 1) * 100;
}

/** A whole number kept within a range, or `fallback` when it isn't a number. */
export function clampWhole(rawValue: number, { min, max }: { min: number; max: number }, fallback: number = min): number {
  return Number.isFinite(rawValue) ? Math.round(Math.min(max, Math.max(min, rawValue))) : fallback;
}

/** A label as it's kept: runs of spaces closed up, and cut to the length limit. */
export const cleanLabel = (text: string) => text.trim().replace(/\s+/g, " ").slice(0, MAX_LABEL_LENGTH).trim();

/** Keeps an income's amounts in range, with its last year no earlier than its first. */
export function cleanIncome({ name, monthly, from, to, rises }: Income): Income {
  const first = clampWhole(from, planYearInput);
  return {
    name: cleanLabel(name),
    monthly: clampWhole(monthly, incomeInput),
    from: first,
    to: to === null ? null : Math.max(first, clampWhole(to, planYearInput, first)),
    rises
  };
}

/** Whether any money moves besides the spending, so the plain formulas no longer cover the plan. */
export const hasCashFlow = (extras: Extras) => extras.incomes.some(income => income.monthly > 0);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Extras read back from storage. Anything missing or malformed is off, as in plans saved before it existed. */
export function readExtras(raw: unknown): Extras {
  if (!isRecord(raw)) return noExtras;
  const list = (value: unknown) => (Array.isArray(value) ? value.filter(isRecord) : []);
  const text = (value: unknown) => (typeof value === "string" ? value : "");
  const isNumber = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value);
  return {
    fee: isNumber(raw.fee) ? clampFee(raw.fee) : noExtras.fee,
    incomes: list(raw.incomes).slice(0, MAX_INCOMES).flatMap(({ name, monthly, from, to, rises }) =>
      isNumber(monthly) && isNumber(from)
        ? [cleanIncome({ name: text(name), monthly, from, to: isNumber(to) ? to : null, rises: rises !== false })]
        : []
    )
  };
}

/** The link parameters that carry extras. A link only names the ones that are on. */
export const EXTRA_URL_KEYS = ["fee", "inc"] as const;

export function writeExtras(params: URLSearchParams, extras: Extras): void {
  if (extras.fee > 0) params.set("fee", String(extras.fee));
  // One per source: dollars a month, first year (and last), c for a cost-of-living raise or f for a fixed
  // amount, then the name, as in inc=4000_21_c_Social+Security or inc=1500_6-15_f_Pension.
  for (const { name, monthly, from, to, rises } of extras.incomes) {
    params.append("inc", `${monthly}_${from}${to === null ? "" : `-${to}`}_${rises ? "c" : "f"}_${name}`);
  }
}

export function parseExtras(params: URLSearchParams): Extras {
  const fee = params.get("fee");
  return {
    fee: fee !== null && fee.trim() !== "" ? clampFee(Number(fee)) : noExtras.fee,
    incomes: params.getAll("inc").slice(0, MAX_INCOMES).flatMap(text => {
      const match = /^(\d+(?:\.\d+)?)_(\d+)(?:-(\d+))?_([cf])(?:_(.*))?$/s.exec(text);
      if (!match) return [];
      const [, monthly, from, to, raise, name = ""] = match;
      return [cleanIncome({ name, monthly: Number(monthly), from: Number(from), to: to ? Number(to) : null, rises: raise === "c" })];
    })
  };
}

/** Whether two sets of extras are the same: they are when a link would carry them the same way. */
export function sameExtras(a: Extras, b: Extras): boolean {
  const carried = (extras: Extras) => {
    const params = new URLSearchParams();
    writeExtras(params, extras);
    return params.toString();
  };
  return carried(a) === carried(b);
}

const dollars = (amount: number) => amount.toLocaleString("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 });

/** The extras that are on, each as a short phrase: "a 0.5% annual fee". */
export function describeExtras(extras: Extras): string[] {
  const parts: string[] = [];
  if (extras.fee > 0) parts.push(`a ${extras.fee}% annual fee`);
  const incomes = extras.incomes.filter(income => income.monthly > 0);
  if (incomes.length === 1) {
    const [{ name, monthly, from, to }] = incomes;
    parts.push(`${dollars(monthly)}/mo of ${name || "income"} ${to === null ? `from year ${from}` : from === to ? `in year ${from}` : `in years ${from}–${to}`}`);
  } else if (incomes.length > 1) {
    parts.push(`income from ${incomes.length} sources`);
  }
  return parts;
}
