import { chanceAlive, lifetimeOdds, type Ages } from "./ages";
import { buildCashFlow, isBenefit } from "./cashflow";
import { spendingAlone, type Extras } from "./extras";
import { runWithdrawals, startingRate, STATE_SIZE, yearlyAmounts, type Assumptions, type Guardrails } from "./projection";
import { marketPath, type SimulatedMarkets, type SimulationRun } from "./simulation";

interface Plan {
  values: Pick<Assumptions, "portfolio" | "spend" | "rate">;
  extras: Extras;
  ages: Ages | null;
}

/**
 * First deaths in this many years running share a run, from the middle one. Which years go together differs from path to
 * path, so that evens out: the result stays within a tenth of a point of running every year, in under half the time.
 */
const YEARS_APART = 3;

/** Once the chance of being alive is below this, a path isn't followed any further. */
const NEGLIGIBLE = 1e-5;

const benefitsIn = ({ incomes }: Extras) => incomes.filter(income => isBenefit(income) && income.monthly > 0).length;

/** Whether anything about a couple's plan is different once one of them has died. */
export const changesAlone = (extras: Extras) => spendingAlone(extras) !== 1 || benefitsIn(extras) > 1;

/** What happens to a couple's Social Security at the first death, or null when the plan has none. */
export function describeBenefits(extras: Extras): string | null {
  const count = benefitsIn(extras);
  if (count === 0) return null;
  return count > 1
    ? "Only the larger Social Security check keeps coming."
    : "The Social Security in your plan is one check, so it keeps coming. If it covers both of you, enter each check separately.";
}

/**
 * The chance that the money lasts as long as the people it's for, or null without ages. A couple's plan changes at the
 * first death: from the next plan year on, only the larger Social Security check is paid and spending is lower.
 */
export function lifetimeFor({ values, extras, ages }: Plan, markets: SimulatedMarkets, run: SimulationRun, guardrails: Guardrails | null): number | null {
  if (!ages) return null;
  return ages.partner === null || !changesAlone(extras)
    ? lifetimeOdds(run, ages)
    : coupleOdds(values, extras, { you: ages.you, partner: ages.partner }, markets, guardrails);
}

/** The chance of being alive after some months, with deaths spread evenly over each year of the table. */
const aliveAfter = (alive: readonly number[], months: number) => {
  const year = Math.floor(months / 12);
  return months % 12 === 0 ? alive[year] : alive[year] + ((months % 12) / 12) * (alive[year + 1] - alive[year]);
};

/**
 * Every path is run with both alive, and again from each year the first death could come in. A path then counts against
 * the plan by the chance of each of those, times the chance that the one who's left outlives the money.
 */
function coupleOdds(
  { portfolio, spend, rate }: Plan["values"],
  extras: Extras,
  { you, partner }: { you: number; partner: number },
  markets: SimulatedMarkets,
  guardrails: Guardrails | null
): number {
  const { paths, horizon, priceLevel } = markets;
  const lives = [you, partner].map(age => chanceAlive({ you: age, partner: null }, markets.years));
  let years = markets.years;
  while (years > 1 && Math.max(lives[0][years - 1], lives[1][years - 1]) < NEGLIGIBLE) years--;

  const plan = { portfolio, spend, years, horizon, guardrails };
  const together = yearlyAmounts({ ...plan, years: markets.years }, markets);
  const aloneFlow = buildCashFlow(extras, rate, priceLevel, markets.years, horizon, true);
  const alone = yearlyAmounts({ ...plan, years: markets.years }, { priceLevel, flow: aloneFlow });
  const startRate = startingRate(portfolio, together);
  const states = new Float64Array((years + 1) * STATE_SIZE);

  let outlived = 0;
  for (let path = 0; path < paths; path++) {
    const market = marketPath(markets, path);
    const { fundedMonths } = runWithdrawals(plan, market, { states }, together);
    const lasted = Math.floor(fundedMonths / 12);
    if (lasted < years) {
      // It runs out the year after this one, which both of them can still be there to see.
      const both = lives[0][lasted] * lives[1][lasted];
      const neitherLater = (lives[0][lasted] - lives[0][lasted + 1]) * (lives[1][lasted] - lives[1][lasted + 1]);
      outlived += both - ((fundedMonths % 12) / 12) * neitherLater;
    }
    const survivorMarket = { ...market, flow: aloneFlow };
    for (let first = 1 - (path % YEARS_APART); first <= lasted; first += YEARS_APART) {
      const from = Math.max(1, first);
      const to = Math.min(lasted, first + YEARS_APART - 1);
      const died = Math.floor((from + to) / 2);
      // Still going at the end of the last year anyone could see.
      if (died >= years) continue;
      const start = { year: died + 1, states, startRate };
      const months = died * 12 + runWithdrawals(plan, survivorMarket, {}, alone, start).fundedMonths;
      if (months >= years * 12) continue;
      outlived +=
        (lives[0][from - 1] - lives[0][to]) * aliveAfter(lives[1], months) +
        (lives[1][from - 1] - lives[1][to]) * aliveAfter(lives[0], months);
    }
  }
  return 1 - outlived / paths;
}
