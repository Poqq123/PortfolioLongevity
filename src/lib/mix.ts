import type { Assumptions } from "./projection";

/** A mix of stocks and bonds, and what it earned in the past. */
export interface Mix {
  /** Percent in stocks. The rest is in bonds. */
  stocks: number;
  /** Compound growth per year, and the standard deviation of yearly returns, both in percent before inflation. */
  rate: number;
  volatility: number;
  /** Compound growth per year the forecasts expect of it, in percent before inflation. */
  forecast: number;
}

/**
 * The S&P 500 with dividends and 10-year US Treasury bonds from 1928 to 2025, rebalanced every year. Worked out from the
 * yearly returns Aswath Damodaran keeps at NYU Stern
 * (https://pages.stern.nyu.edu/~adamodar/New_Home_Page/datafile/histretSP.html), and rounded to the sliders' steps.
 *
 * The forecasts are J.P. Morgan's 2027 Long-Term Capital Market Assumptions, for the next 10 to 15 years, published in
 * October 2026: 7.5% for large US companies, 7.0% for a 60/40 portfolio and 4.6% for intermediate US Treasuries
 * (https://am.jpmorgan.com/us/en/asset-management/institutional/about-us/media/press-releases/jp-morgan-releases-2027-long-term-capital-market-assumptions/).
 * They don't cover the other mixes, so those are worked out: the same years, with stocks and bonds each moved to their
 * forecast. That gives 60/40 6.9%, close to the 7.0% published.
 */
export const MIXES: readonly Mix[] = [
  { stocks: 20, rate: 6, volatility: 7.5, forecast: 5.5 },
  { stocks: 40, rate: 7.2, volatility: 9.2, forecast: 6.3 },
  { stocks: 60, rate: 8.3, volatility: 12.1, forecast: 7 },
  { stocks: 80, rate: 9.3, volatility: 15.6, forecast: 7.3 },
  { stocks: 100, rate: 10, volatility: 19.4, forecast: 7.5 }
];

/** The mix a plan's return and volatility come from, or undefined when they've been set some other way. */
export const mixOf = ({ rate, volatility }: Pick<Assumptions, "rate" | "volatility">): Mix | undefined =>
  MIXES.find(mix => mix.rate === rate && mix.volatility === volatility);

/** The mix that swings about as hard as a plan does, which is what tells whose forecast fits it. */
export const closestMix = (volatility: number): Mix =>
  MIXES.reduce((closest, mix) => (Math.abs(mix.volatility - volatility) < Math.abs(closest.volatility - volatility) ? mix : closest));
