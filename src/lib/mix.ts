import type { Assumptions } from "./projection";

/** A mix of stocks and bonds, and what it earned in the past. */
export interface Mix {
  /** Percent in stocks. The rest is in bonds. */
  stocks: number;
  /** Compound growth per year, and the standard deviation of yearly returns, both in percent before inflation. */
  rate: number;
  volatility: number;
}

/**
 * The S&P 500 with dividends and 10-year US Treasury bonds from 1928 to 2025, rebalanced every year. Worked out from the
 * yearly returns Aswath Damodaran keeps at NYU Stern
 * (https://pages.stern.nyu.edu/~adamodar/New_Home_Page/datafile/histretSP.html), and rounded to the sliders' steps.
 */
export const MIXES: readonly Mix[] = [
  { stocks: 20, rate: 6, volatility: 7.5 },
  { stocks: 40, rate: 7.2, volatility: 9.2 },
  { stocks: 60, rate: 8.3, volatility: 12.1 },
  { stocks: 80, rate: 9.3, volatility: 15.6 },
  { stocks: 100, rate: 10, volatility: 19.4 }
];

/** The mix a plan's return and volatility come from, or undefined when they've been set some other way. */
export const mixOf = ({ rate, volatility }: Pick<Assumptions, "rate" | "volatility">): Mix | undefined =>
  MIXES.find(mix => mix.rate === rate && mix.volatility === volatility);
