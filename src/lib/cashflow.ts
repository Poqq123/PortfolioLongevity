import { feeKeeps, hasCashFlow, taxKeeps, type Extras, type Income } from "./extras";

/** Money that moves in a plan besides its starting spend, in future dollars. */
export interface CashFlow {
  /** The share of each dollar left after tax. Income is before tax; spending and costs are after it. */
  keeps: number;
  /** Year y's planned spending as a share of the starting spend in today's dollars, at `share[y − 1]`. */
  share: Float64Array;
  /** What comes in each month of year y, at `income[y − 1]`. */
  income: Float64Array;
  /** One-off costs in year y, paid with its first month, at `cost[y − 1]`. */
  cost: Float64Array;
  /**
   * What everything still to come in, less the one-off costs still to pay with their tax, is worth at
   * the start of year y, at `ahead[y − 1]`, discounted at the expected return. Guardrails count it as part of what's left, so
   * income that was planned all along doesn't look like a windfall in the year it starts.
   */
  ahead: Float64Array;
  /**
   * The average share over the years left from year y, at `shareAhead[y − 1]`, weighted by what a dollar of
   * spending in each costs now. Guardrails measure this instead of the year's own share, so a planned
   * change in spending doesn't set them off either.
   */
  shareAhead: Float64Array;
}

/** Whether income pays out in this plan year. */
const paysIn = ({ from, to }: Income, year: number) => year >= from && (to === null || year <= to);

/** The income coming in each month of year 1, before tax and in today's dollars. */
export function firstYearIncome(extras: Extras): number {
  return extras.incomes.reduce((sum, income) => sum + (paysIn(income, 1) ? income.monthly : 0), 0);
}

/**
 * The income there is in every year from this one to the last, each month, before tax and in this year's dollars. Income
 * that stops, or that starts later, counts only as far as something else takes its place.
 */
export function lastingIncome({ incomes }: Extras, year: number, years: number, price: number): number {
  let least = Infinity;
  for (let later = year; later <= years; later++) {
    let coming = 0;
    for (const income of incomes) {
      if (paysIn(income, later)) coming += income.rises ? income.monthly * price : income.monthly;
    }
    least = Math.min(least, coming);
  }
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
 * The money moving in each year of a plan, or null when it's all steady spending. Income that rises with
 * inflation and one-off costs follow prices at the start of their year, as spending does; other income pays
 * the same number of dollars throughout.
 */
export function buildCashFlow(extras: Extras, rate: number, priceLevel: Float64Array, years: number): CashFlow | null {
  if (!hasCashFlow(extras)) return null;
  const { incomes, costs, change } = extras;
  const keeps = taxKeeps(extras.tax);
  const share = new Float64Array(years).fill(1);
  const income = new Float64Array(years);
  const cost = new Float64Array(years);
  for (let year = 1; year <= years; year++) {
    const price = priceLevel[(year - 1) * 12];
    if (change && year >= change.from) share[year - 1] = 1 + change.percent / 100;
    for (const source of incomes) {
      if (paysIn(source, year)) income[year - 1] += source.rises ? source.monthly * price : source.monthly;
    }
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
  let worth = 0;
  let spending = 0;
  let steadySpending = 0;
  for (let year = years; year >= 1; year--) {
    const price = priceLevel[(year - 1) * 12];
    worth = worth / yearly + income[year - 1] * yearOfDollars - cost[year - 1] / keeps / monthly;
    spending = spending / yearly + share[year - 1] * price * yearOfDollars;
    steadySpending = steadySpending / yearly + price * yearOfDollars;
    ahead[year - 1] = worth;
    shareAhead[year - 1] = spending / steadySpending;
  }
  return { keeps, share, income, cost, ahead, shareAhead };
}
