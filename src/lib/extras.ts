import { readAccounts, type Accounts } from "./accounts";
import { duringYears, fromYear, inYear } from "./format";

/**
 * The optional parts of a plan, on top of the main inputs. Every one of them starts off, and a plan with
 * all of them off gives exactly the results it did before they existed.
 */
export const TARGETS = [80,85,90,95,99] as const;
export type Target = typeof TARGETS[number];
export const targetOf = (extras: Extras) => (extras.target ?? 90) / 100;
export interface Extras {
  target?: Target;
  reserve?: number;
  accounts?: Accounts;
  /** Imported amounts already include the effect of tax, even after the notice closes. */
  taxIncluded?: boolean;
  importWarning?: boolean;
  /** How much less one of a couple spends once the other has died, in percent, when it isn't `ALONE_LESS`. */
  alone?: number;
  /** Advisory and fund fees, in percent of the balance per year. */
  fee: number;
  /**
   * One overall tax rate, in percent, on everything that comes out of the portfolio and every income. With
   * one, monthly spend and every cost are what's paid after tax.
   */
  tax: number;
  /** Money from outside the portfolio. It pays for spending first, and anything over that is invested. */
  incomes: Income[];
  /** Regular costs that start or stop, on top of the monthly spending. */
  bills: Bill[];
  /** A lasting change in spending partway through, or null for none. */
  change: SpendingChange | null;
  /** Costs paid once, on top of the monthly spending. */
  costs: OneOffCost[];
}

export interface SpendingChange {
  /** How far spending moves from what it would have been, in percent: −20 is a fifth less. */
  percent: number;
  /** The first plan year at the new level. */
  from: number;
}

export interface OneOffCost {
  name: string;
  /** In today's dollars. */
  amount: number;
  /** The plan year it's paid in, with the first month's spending. */
  year: number;
}

/** An amount paid every month over some of the plan's years. */
export interface MonthlyFlow {
  name: string;
  /** Dollars a month: today's dollars if it rises with inflation, the dollars actually paid if it doesn't. */
  monthly: number;
  /** The first plan year it's paid in. Year 1 is the first year of the plan. */
  from: number;
  /** The last plan year it's paid in, or null when it never stops. */
  to: number | null;
  rises: boolean;
}

export type Income = MonthlyFlow & { wage?: "fixed" | "extend" };
/** A regular cost, such as a mortgage. Neither a later change in spending nor guardrails move it. */
export type Bill = MonthlyFlow;

export const noExtras: Extras = { fee: 0, tax: 0, incomes: [], bills: [], change: null, costs: [] };

/** How many of each a plan can have. */
export const MAX_INCOMES = 5;
export const MAX_BILLS = 5;
export const MAX_COSTS = 5;
export const MAX_LABEL_LENGTH = 40;
export const monthlyInput = { min: 0, max: 50_000, low: "$0", high: "$50k" } as const;
export const costInput = { min: 0, max: 10_000_000, low: "$0", high: "$10M" } as const;
/** The least a plan should end with, in today's dollars. */
export const reserveInput = { min: 0, max: 100_000_000, low: "$0", high: "$100M" } as const;
/** How much less one person spends than two, in percent: about the gap between the US Census poverty lines for one and two people over 65. */
export const ALONE_LESS = 20;
export const aloneInput = { min: 0, max: 90, low: "0%", high: "90%" } as const;
export const aloneLess = ({ alone }: Extras) => alone ?? ALONE_LESS;
/** The share of a couple's spending that's left after the first death. */
export const spendingAlone = (extras: Extras) => 1 - aloneLess(extras) / 100;
/** The extras with this much less spending. The usual amount goes without saying, as in plans made before there was a choice. */
export function withAloneLess(extras: Extras, less: number): Extras {
  const next = { ...extras, alone: less };
  if (less === ALONE_LESS) delete (next as Extras).alone;
  return next;
}
/** How much less, or more, later spending can be, in percent. */
export const changeInput = {
  less: { min: 1, max: 90, low: "1%", high: "90%" },
  more: { min: 1, max: 100, low: "1%", high: "100%" }
} as const;
/** Year 1 is the monthly spend itself, so a change comes later. */
export const changeYearInput = { min: 2, max: 80 } as const;
/** Plan years an income or a cost can start or stop in: up to the longest horizon. */
export const planYearInput = { min: 1, max: 80 } as const;

export const feeInput = { min: 0, max: 3, step: 0.05, low: "0%", high: "3%" } as const;

/** Fund fees run to hundredths of a percent (0.03%), so fees keep two decimals where the other rates keep one. */
export function clampFee(rawValue: number): number {
  if (!Number.isFinite(rawValue)) return noExtras.fee;
  return Math.round(Math.min(feeInput.max, Math.max(feeInput.min, rawValue)) * 100) / 100;
}

export const taxInput = { min: 0, max: 50, step: 1, low: "0%", high: "50%" } as const;

/** A tax rate on its slider's range, to one decimal like the other rates. */
export function clampTax(rawValue: number): number {
  if (!Number.isFinite(rawValue)) return noExtras.tax;
  return Math.round(Math.min(taxInput.max, Math.max(taxInput.min, rawValue)) * 10) / 10;
}

/** The share of a dollar left after tax. Exactly 1 without any. */
export const taxKeeps = (tax: number) => 1 - tax / 100;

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

/** Keeps an income or a regular cost in range, with its last year no earlier than its first. */
export function cleanFlow({ name, monthly, from, to, rises, wage }: Income): Income {
  const first = clampWhole(from, planYearInput);
  return {
    ...(wage ? { wage } : {}),
    name: cleanLabel(name),
    monthly: clampWhole(monthly, monthlyInput),
    from: first,
    to: to === null ? null : Math.max(first, clampWhole(to, planYearInput, first)),
    rises
  };
}

export function cleanCost({ name, amount, year }: OneOffCost): OneOffCost {
  return { name: cleanLabel(name), amount: clampWhole(amount, costInput), year: clampWhole(year, planYearInput) };
}

/** Keeps a change in range. One that rounds to no change at all is none. */
export function cleanChange({ percent, from }: SpendingChange): SpendingChange | null {
  if (!Number.isFinite(percent) || Math.round(percent) === 0) return null;
  const size = clampWhole(Math.abs(percent), percent < 0 ? changeInput.less : changeInput.more);
  return { percent: percent < 0 ? -size : size, from: clampWhole(from, changeYearInput) };
}

/**
 * Moves everything a plan has dated by this many years, for when someone's age changes but the ages things happen at
 * don't. What's already going on in year 1 still is. What would be over before the plan starts is left out, and named.
 */
export function shiftYears(extras: Extras, by: number): { extras: Extras; over: string[] } {
  if (by === 0) return { extras, over: [] };
  const over: string[] = [];
  const flows = (items: MonthlyFlow[], unnamed: string) =>
    items.flatMap(flow => {
      const to = flow.to === null ? null : flow.to + by;
      if (to === null || to >= 1) return [cleanFlow({ ...flow, from: flow.from === 1 ? 1 : flow.from + by, to })];
      if (flow.monthly > 0) over.push(cleanLabel(flow.name) || unnamed);
      return [];
    });
  const incomes = flows(extras.incomes, "an income");
  const bills = flows(extras.bills, "a regular cost");
  const costs = extras.costs.flatMap(cost => {
    if (cost.year + by >= 1) return [cleanCost({ ...cost, year: cost.year + by })];
    if (cost.amount > 0) over.push(cleanLabel(cost.name) || "a one-off cost");
    return [];
  });
  let { change } = extras;
  if (change) {
    const from = change.from + by;
    if (from < changeYearInput.min) over.push("the later change in spending");
    change = from < changeYearInput.min ? null : cleanChange({ ...change, from });
  }
  return { extras: { ...extras, incomes, bills, change, costs }, over };
}

/** Whether anything besides steady spending moves money, so the plain formulas no longer cover the plan. */
export const hasCashFlow = ({ accounts, tax, incomes, bills, change, costs }: Extras) =>
  !!accounts ||
  tax > 0 || change !== null || [...incomes, ...bills].some(({ monthly }) => monthly > 0) || costs.some(({ amount }) => amount > 0);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Extras read back from storage. Anything missing or malformed is off, as in plans saved before it existed. */
export function readExtras(raw: unknown): Extras {
  if (!isRecord(raw)) return noExtras;
  const list = (value: unknown) => (Array.isArray(value) ? value.filter(isRecord) : []);
  const text = (value: unknown) => (typeof value === "string" ? value : "");
  const isNumber = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value);
  const flows = (value: unknown, most: number) =>
    list(value).slice(0, most).flatMap(({ name, monthly, from, to, rises, wage }) =>
      isNumber(monthly) && isNumber(from)
        ? [cleanFlow({ wage: wage === "fixed" || wage === "extend" ? wage : undefined, name: text(name), monthly, from, to: isNumber(to) ? to : null, rises: rises !== false })]
        : []
    );
  return {
    ...options(raw),
    fee: isNumber(raw.fee) ? clampFee(raw.fee) : noExtras.fee,
    tax: !raw.taxIncluded && isNumber(raw.tax) ? clampTax(raw.tax) : noExtras.tax,
    incomes: flows(raw.incomes, MAX_INCOMES),
    bills: flows(raw.bills, MAX_BILLS),
    change: isRecord(raw.change) && isNumber(raw.change.percent) && isNumber(raw.change.from)
      ? cleanChange({ percent: raw.change.percent, from: raw.change.from })
      : null,
    costs: list(raw.costs).slice(0, MAX_COSTS).flatMap(({ name, amount, year }) =>
      isNumber(amount) && isNumber(year) ? [cleanCost({ name: text(name), amount, year })] : []
    )
  };
}

/** The link parameters that carry extras. A link only names the ones that are on. */
function options(raw: Record<string, unknown>): Partial<Extras> {
  const accounts = readAccounts(raw.accounts);
  const target = TARGETS.find(t=>t === raw.target);
  const reserve = typeof raw.reserve === "number" ? clampWhole(raw.reserve,reserveInput) : 0;
  const alone = typeof raw.alone === "number" ? clampWhole(raw.alone, aloneInput, ALONE_LESS) : ALONE_LESS;
  return {
    ...(target && target!==90 ? {target} : {}),
    ...(reserve ? {reserve} : {}),
    ...(alone !== ALONE_LESS ? {alone} : {}),
    ...(raw.taxIncluded === true ? {taxIncluded:true} : {}),
    ...(raw.importWarning === true || (raw.accounts && !accounts) ? {importWarning:true} : {}),
    ...(accounts ? {accounts:raw.taxIncluded ? {...accounts,rates:[0,0,0] as [number,number,number]} : accounts} : {})
  };
}
export const EXTRA_URL_KEYS = ["wages","target","reserve","alone","accounts","net","review","fee", "tax", "inc", "bill", "chg", "cost"] as const;

/**
 * An income or a regular cost as a link carries it: dollars a month, first year (and last), c for a cost-of-living
 * raise or f for a fixed amount, then the name, as in 4000_21_c_Social Security or 1800_1-12_f_Mortgage.
 */
const writeFlow = ({ name, monthly, from, to, rises }: MonthlyFlow) =>
  `${monthly}_${from}${to === null ? "" : `-${to}`}_${rises ? "c" : "f"}_${name}`;

function readFlow(text: string): MonthlyFlow | null {
  const match = /^(\d+(?:\.\d+)?)_(\d+)(?:-(\d+))?_([cf])(?:_(.*))?$/s.exec(text);
  if (!match) return null;
  const [, monthly, from, to, raise, name = ""] = match;
  return cleanFlow({ name, monthly: Number(monthly), from: Number(from), to: to ? Number(to) : null, rises: raise === "c" });
}

export function writeExtras(params: URLSearchParams, extras: Extras): void {
  if (extras.target && extras.target !== 90) params.set("target",String(extras.target));
  if (extras.reserve) params.set("reserve",String(extras.reserve));
  if (extras.alone !== undefined) params.set("alone", String(extras.alone));
  if (extras.taxIncluded) params.set("net","1");
  if (extras.importWarning) params.set("review","1");
  if (extras.accounts) params.set("accounts", JSON.stringify(extras.accounts));
  if (extras.incomes.some(i=>i.wage)) params.set("wages",extras.incomes.map(i=>i.wage==="extend"?"e":i.wage==="fixed"?"w":"-").join(""));
  if (extras.fee > 0) params.set("fee", String(extras.fee));
  if (extras.tax > 0) params.set("tax", String(extras.tax));
  for (const income of extras.incomes) params.append("inc", writeFlow(income));
  for (const bill of extras.bills) params.append("bill", writeFlow(bill));
  // Percent and first year, as in chg=-20_21.
  if (extras.change) params.set("chg", `${extras.change.percent}_${extras.change.from}`);
  // One per cost: dollars, year, name, as in cost=200000_5_House.
  for (const { name, amount, year } of extras.costs) params.append("cost", `${amount}_${year}_${name}`);
}

export function parseExtras(params: URLSearchParams): Extras {
  /** A missing or blank parameter isn't a number, rather than a zero. */
  const number = (key: string) => (params.get(key)?.trim() ? Number(params.get(key)) : Number.NaN);
  const flows = (key: string, most: number) => params.getAll(key).slice(0, most).flatMap(text => readFlow(text) ?? []);
  const change = /^(-?\d+(?:\.\d+)?)_(\d+)$/.exec(params.get("chg") ?? "");
  const fromBW = params.get("from")==="bracketwise";
  const net = fromBW || params.get("net")==="1";
  let accounts: unknown;
  if(params.has("accounts")){
    try { accounts=JSON.parse(params.get("accounts")!); } catch { accounts="invalid"; }
  }
  const version=params.get("bw");
  const adjusted = params.getAll("inc").some(text=>{
    const value=readFlow(text);
    return !value || value.monthly!==Number(text.split("_")[0]);
  }) || params.getAll("inc").length>MAX_INCOMES;
  const review = params.has("review") || (fromBW && (version!=="2" || (accounts!==undefined && import.meta.env.VITE_LONGVIEW_ACCOUNTS==="false") || params.get("other")==="1" ||
    !params.get("p") || !params.get("s") || adjusted));
  const wages=params.get("wages") ?? "";
  const incomes=flows("inc",MAX_INCOMES);
  const valid = wages.length===incomes.length && params.getAll("inc").length===incomes.length;
  return {
    ...options({target:number("target"),reserve:number("reserve"),alone:number("alone"),taxIncluded:net,importWarning:review,
      accounts:fromBW && review ? undefined : accounts}),
    fee: clampFee(number("fee")),
    tax: net ? 0 : clampTax(number("tax")),
    incomes: incomes.map((i,k)=>!valid ? i : wages[k]==="e" && !fromBW ? {...i,wage:"extend"} : wages[k]==="w" ? {...i,wage:"fixed"} : i),
    bills: flows("bill", MAX_BILLS),
    change: change && cleanChange({ percent: Number(change[1]), from: Number(change[2]) }),
    costs: params.getAll("cost").slice(0, MAX_COSTS).flatMap(text => {
      const match = /^(\d+(?:\.\d+)?)_(\d+)(?:_(.*))?$/s.exec(text);
      return match ? [cleanCost({ name: match[3] ?? "", amount: Number(match[1]), year: Number(match[2]) })] : [];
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

/** When a monthly amount is paid: "from year 21", "in years 1–12", or the same in ages for someone this old in year 1. */
export const describeYears = ({ from, to }: Pick<MonthlyFlow, "from" | "to">, age: number | null): string =>
  to === null ? fromYear(from, age) : from === to ? inYear(from, age) : duringYears(from, to, age);

/** One income in words: "$4,000/mo of Social Security from year 21", or "from age 65" for someone this old in year 1. */
export const describePay = (income: Income, age: number | null): string =>
  `${dollars(income.monthly)}/mo of ${income.name || "income"} ${describeYears(income, age)}`;

/** One regular cost in words: "$2,000/mo for Mortgage in years 1–12". */
export const describeBill = (bill: Bill, age: number | null): string =>
  `${dollars(bill.monthly)}/mo ${bill.name ? `for ${bill.name}` : "of regular costs"} ${describeYears(bill, age)}`;

/** A later change in spending in words: "20% less spending from year 16". */
export const describeChange = ({ percent, from }: SpendingChange, age: number | null): string =>
  `${Math.abs(percent)}% ${percent < 0 ? "less" : "more"} spending ${fromYear(from, age)}`;

/** One one-off cost in words: "$50,000 for Roof in year 5". */
export const describeCost = ({ name, amount, year }: OneOffCost, age: number | null): string =>
  `${name ? `${dollars(amount)} for ${name}` : `a ${dollars(amount)} cost`} ${inYear(year, age)}`;

/** The tax rate and the fee on one line: "12% tax · 0.5% fee". */
export const describeRates = ({ tax, fee }: Pick<Extras, "tax" | "fee">): string =>
  [...(tax > 0 ? [`${tax}% tax`] : []), ...(fee > 0 ? [`${fee}% fee`] : [])].join(" · ") || "None";

/** The extras that are on, each as a short phrase: "a 0.5% annual fee". With an age, it says when in ages. */
export function describeExtras(extras: Extras, age: number | null = null): string[] {
  const parts: string[] = [];
  if (extras.taxIncluded) parts.push("taxes included by BracketWise");
  if (extras.accounts) parts.push("separate account withdrawals");
  if (extras.reserve) parts.push(dollars(extras.reserve)+" ending reserve");
  if (extras.fee > 0) parts.push(`a ${extras.fee}% annual fee`);
  if (extras.tax > 0) parts.push(`${extras.tax}% tax`);
  const incomes = extras.incomes.filter(income => income.monthly > 0);
  if (incomes.length === 1) {
    parts.push(describePay(incomes[0], age));
  } else if (incomes.length > 1) {
    parts.push(`income from ${incomes.length} sources`);
  }
  const bills = extras.bills.filter(bill => bill.monthly > 0);
  if (bills.length === 1) {
    parts.push(describeBill(bills[0], age));
  } else if (bills.length > 1) {
    parts.push(`${bills.length} regular costs`);
  }
  if (extras.change) parts.push(describeChange(extras.change, age));
  const costs = extras.costs.filter(cost => cost.amount > 0);
  if (costs.length === 1) {
    parts.push(describeCost(costs[0], age));
  } else if (costs.length > 1) {
    parts.push(`${costs.length} one-off costs`);
  }
  return parts;
}
