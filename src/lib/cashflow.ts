import { feeKeeps, hasCashFlow, spendingAlone, taxKeeps, type Extras, type Income, type MonthlyFlow } from "./extras";

/** The amounts in a plan that follow prices. When prices run above or below the planned ones, these move with them. */
export interface RisingFlow {
  income: Float64Array;
  bill: Float64Array;
  cost: Float64Array;
  ahead: Float64Array;
}

/** Money that moves in a plan besides its starting spend, in future dollars at the planned prices. */
export interface CashFlow {
  accounts?: Extras["accounts"];
  /** The share of each dollar left after tax. Income is before tax; spending and costs are after it. */
  keeps: number;
  /** Year y's planned spending as a share of the starting spend in today's dollars, at `share[y − 1]`. */
  share: Float64Array;
  /** What comes in each month of year y, at `income[y − 1]`. */
  income: Float64Array;
  /** Regular costs due each month of year y, at `bill[y − 1]`. */
  bill: Float64Array;
  /** One-off costs in year y, paid with its first month, at `cost[y − 1]`. */
  cost: Float64Array;
  /**
   * What everything still to come in, less the regular and one-off costs still to pay with their tax, is
   * worth at the start of year y, at `ahead[y − 1]`, discounted at the expected return. Guardrails count it
   * as part of what's left, so income that was planned all along doesn't look like a windfall in the year it
   * starts, nor a mortgage like one in the year it ends.
   */
  ahead: Float64Array;
  /**
   * The average share over the years left from year y, at `shareAhead[y − 1]`, weighted by what a dollar of
   * spending in each costs now. Guardrails measure this instead of the year's own share, so a planned
   * change in spending doesn't set them off either.
   */
  shareAhead: Float64Array;
  /** The part of `income`, `bill`, `cost` and `ahead` that follows prices. */
  rising: RisingFlow;
}

/** Whether a monthly amount is paid in this plan year. */
const paysIn = ({ from, to }: MonthlyFlow, year: number) => year >= from && (to === null || year <= to);

/** What these come to in each month of a plan year, in that year's dollars when `price` is its price level. */
const monthlyTotal = (flows: readonly MonthlyFlow[], year: number, price: number) =>
  flows.reduce((sum, flow) => sum + (paysIn(flow, year) ? (flow.rises ? flow.monthly * price : flow.monthly) : 0), 0);

/** Whether an income is a Social Security check, going by its name. */
export const isBenefit = ({ name, wage }: Income) => !wage && /social\s*security|\bss(a|di)?\b/i.test(name);

/** The incomes still paid once one of a couple has died: of the Social Security checks due that year, only the largest. */
function incomesAlone(incomes: readonly Income[], year: number, price: number): readonly Income[] {
  const worth = (income: Income) => monthlyTotal([income], year, price);
  const checks = incomes.filter(isBenefit);
  if (checks.length < 2) return incomes;
  const largest = checks.reduce((most, check) => (worth(check) > worth(most) ? check : most));
  return incomes.filter(income => income === largest || !isBenefit(income));
}

/** The income coming in each month of year 1, before tax and in today's dollars. */
export const firstYearIncome = ({ incomes }: Extras) => monthlyTotal(incomes, 1, 1);

/**
 * The income there is in every year from this one to the last, each month, before tax and in this year's dollars. Income
 * that stops, or that starts later, counts only as far as something else takes its place.
 */
export function lastingIncome({ incomes }: Extras, year: number, years: number, price: number): number {
  let least = Infinity;
  for (let later = year; later <= years; later++) least = Math.min(least, monthlyTotal(incomes, later, price));
  return least;
}

/**
 * What the portfolio has to pay in a month with `due` to spend after tax and `income` coming in before it.
 * A shortfall is withdrawn with the tax on top. Below zero, the income left after tax and spending is invested.
 */
export function drawFor(due: number, income: number, keeps: number): number {
  const short = due - income * keeps;
  return short > 0 ? short / keeps : short;
}

/**
 * The money moving in each year of a plan, or null when it's all steady spending. Income and regular costs that
 * rise with inflation, and one-off costs, follow prices at the start of their year, as spending does; other
 * income and costs stay the same number of dollars throughout. The guardrails only look ahead to the plan's
 * `horizon`, whatever years there are after it. With `alone`, it's what moves once one of a couple has died.
 */
export function buildCashFlow(
  extras: Extras,
  rate: number,
  priceLevel: Float64Array,
  years: number,
  horizon: number = years,
  alone: boolean = false
): CashFlow | null {
  if (!alone && !hasCashFlow(extras)) return null;
  const { incomes, bills, costs, change } = extras;
  const keeps = taxKeeps(extras.tax);
  const share = new Float64Array(years).fill(alone ? spendingAlone(extras) : 1);
  const income = new Float64Array(years);
  const bill = new Float64Array(years);
  const cost = new Float64Array(years);
  const risingIncome = new Float64Array(years);
  const risingBill = new Float64Array(years);
  const follows = ({ rises }: MonthlyFlow) => rises;
  const risingBills = bills.filter(follows);
  for (let year = 1; year <= years; year++) {
    const price = priceLevel[(year - 1) * 12];
    if (change && year >= change.from) share[year - 1] *= 1 + change.percent / 100;
    const paid = alone ? incomesAlone(incomes, year, price) : incomes;
    income[year - 1] = monthlyTotal(paid, year, price);
    bill[year - 1] = monthlyTotal(bills, year, price);
    risingIncome[year - 1] = monthlyTotal(paid.filter(follows), year, price);
    risingBill[year - 1] = monthlyTotal(risingBills, year, price);
    for (const item of costs) {
      if (item.year === year) cost[year - 1] += item.amount * price;
    }
  }

  const yearly = (1 + rate / 100) * feeKeeps(extras.fee);
  const monthly = yearly ** (1 / 12);
  // A dollar at the end of every month for a year, valued at the start of it.
  let yearOfDollars = 0;
  for (let month = 1; month <= 12; month++) yearOfDollars += monthly ** -month;

  const ahead = new Float64Array(years);
  const shareAhead = new Float64Array(years);
  const risingAhead = new Float64Array(years);
  let worth = 0;
  let risingWorth = 0;
  let spending = 0;
  let steadySpending = 0;
  for (let year = Math.min(years, horizon); year >= 1; year--) {
    const price = priceLevel[(year - 1) * 12];
    worth = worth / yearly + (income[year - 1] - bill[year - 1] / keeps) * yearOfDollars - cost[year - 1] / keeps / monthly;
    risingWorth = risingWorth / yearly + (risingIncome[year - 1] - risingBill[year - 1] / keeps) * yearOfDollars - cost[year - 1] / keeps / monthly;
    spending = spending / yearly + share[year - 1] * price * yearOfDollars;
    steadySpending = steadySpending / yearly + price * yearOfDollars;
    ahead[year - 1] = worth;
    risingAhead[year - 1] = risingWorth;
    shareAhead[year - 1] = spending / steadySpending;
  }
  return { accounts:extras.accounts, keeps, share, income, bill, cost, ahead, shareAhead, rising: { income: risingIncome, bill: risingBill, cost, ahead: risingAhead } };
}
