import { feeKeeps, hasCashFlow, type Extras, type Income } from "./extras";

/** Money that moves in a plan besides its spending, in future dollars. */
export interface CashFlow {
  /** What comes in each month of year y, at `income[y − 1]`. */
  income: Float64Array;
  /**
   * What everything still to come is worth at the start of year y, at `ahead[y − 1]`, discounted at the
   * expected return. Guardrails count it as part of what's left, so income that was planned all along
   * doesn't look like a windfall in the year it starts.
   */
  ahead: Float64Array;
}

/** Whether income pays out in this plan year. */
const paysIn = ({ from, to }: Income, year: number) => year >= from && (to === null || year <= to);

/** The income coming in each month of year 1, in today's dollars. */
export function firstYearIncome(extras: Extras): number {
  return extras.incomes.reduce((sum, income) => sum + (paysIn(income, 1) ? income.monthly : 0), 0);
}

/**
 * The money moving in each year of a plan, or null when there's none. Income that rises with inflation
 * steps up at the start of each year, as spending does; the rest pays the same number of dollars throughout.
 */
export function buildCashFlow(extras: Extras, rate: number, priceLevel: Float64Array, years: number): CashFlow | null {
  if (!hasCashFlow(extras)) return null;
  const income = new Float64Array(years);
  for (let year = 1; year <= years; year++) {
    const price = priceLevel[(year - 1) * 12];
    for (const source of extras.incomes) {
      if (paysIn(source, year)) income[year - 1] += source.rises ? source.monthly * price : source.monthly;
    }
  }

  const yearly = (1 + rate / 100) * feeKeeps(extras.fee);
  const monthly = yearly ** (1 / 12);
  // A dollar at the end of every month for a year, valued at the start of it.
  let yearOfDollars = 0;
  for (let month = 1; month <= 12; month++) yearOfDollars += monthly ** -month;
  const ahead = new Float64Array(years);
  for (let year = years; year >= 1; year--) {
    ahead[year - 1] = income[year - 1] * yearOfDollars + (year < years ? ahead[year] / yearly : 0);
  }
  return { income, ahead };
}
