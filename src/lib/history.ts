import { MIXES } from "./mix";

/** The first year of `YEARS`. */
export const HISTORY_START = 1928;

/**
 * What each year from 1928 to 2025 brought, in percent: the S&P 500 with dividends, 10-year US Treasury bonds, and
 * inflation from December to December. Returns are the ones Aswath Damodaran keeps at NYU Stern
 * (https://pages.stern.nyu.edu/~adamodar/New_Home_Page/datafile/histretSP.html). Inflation is worked out from the
 * Bureau of Labor Statistics' consumer price index (https://fred.stlouisfed.org/data/CPIAUCNS).
 */
export const YEARS: readonly (readonly [stocks: number, bonds: number, inflation: number])[] = [
  [43.81, 0.84, -1.16], [-8.3, 4.2, 0.58], [-25.12, 4.54, -6.40], [-43.84, -2.56, -9.32], [-8.64, 8.79, -10.27],
  [49.98, 1.86, 0.76], [-1.19, 7.96, 1.52], [46.74, 4.47, 2.99], [31.94, 5.02, 1.45], [-35.34, 1.38, 2.86],
  [29.28, 4.21, -2.78], [-1.1, 4.41, 0], [-10.67, 5.4, 0.71], [-12.77, -2.02, 9.93], [19.17, 2.29, 9.03],
  [25.06, 2.49, 2.96], [19.03, 2.58, 2.30], [35.82, 3.8, 2.25], [-8.43, 3.13, 18.13], [5.2, 0.92, 8.84],
  [5.7, 1.95, 2.99], [18.3, 4.66, -2.07], [30.81, 0.43, 5.93], [23.68, -0.3, 6], [18.15, 2.27, 0.75],
  [-1.21, 4.14, 0.75], [52.56, 3.29, -0.74], [32.6, -1.34, 0.37], [7.44, -2.26, 2.99], [-10.46, 6.8, 2.90],
  [43.72, -2.1, 1.76], [12.06, -2.65, 1.73], [0.34, 11.64, 1.36], [26.64, 2.06, 0.67], [-8.81, 5.69, 1.33],
  [22.61, 1.68, 1.64], [16.42, 3.73, 0.97], [12.4, 0.72, 1.92], [-9.97, 2.91, 3.46], [23.8, -1.58, 3.04],
  [10.81, 3.27, 4.72], [-8.24, -5.01, 6.20], [3.56, 16.75, 5.57], [14.22, 9.79, 3.27], [18.76, 2.82, 3.41],
  [-14.31, 3.66, 8.71], [-25.9, 1.99, 12.34], [37, 3.61, 6.94], [23.83, 15.98, 4.86], [-6.98, 1.29, 6.70],
  [6.51, -0.78, 9.02], [18.52, 0.67, 13.29], [31.74, -2.99, 12.52], [-4.7, 8.2, 8.92], [20.42, 32.81, 3.83],
  [22.34, 3.2, 3.79], [6.15, 13.73, 3.95], [31.24, 25.71, 3.80], [18.49, 24.28, 1.10], [5.81, -4.96, 4.43],
  [16.54, 8.22, 4.42], [31.48, 17.69, 4.65], [-3.06, 6.24, 6.11], [30.23, 15, 3.06], [7.49, 9.36, 2.90],
  [9.97, 14.21, 2.75], [1.33, -8.04, 2.67], [37.2, 23.48, 2.54], [22.68, 1.43, 3.32], [33.1, 9.94, 1.70],
  [28.34, 14.92, 1.61], [20.89, -8.25, 2.68], [-9.03, 16.66, 3.39], [-11.85, 5.57, 1.55], [-21.97, 15.12, 2.38],
  [28.36, 0.38, 1.88], [10.74, 4.49, 3.26], [4.83, 2.87, 3.42], [15.61, 1.96, 2.54], [5.48, 10.21, 4.08],
  [-36.55, 20.1, 0.09], [25.94, -11.12, 2.72], [14.82, 8.46, 1.50], [2.1, 16.04, 2.96], [15.89, 2.97, 1.74],
  [32.15, -9.1, 1.50], [13.52, 10.75, 0.76], [1.38, 1.28, 0.73], [11.77, 0.69, 2.07], [21.61, 2.8, 2.11],
  [-4.23, -0.02, 1.91], [31.21, 9.64, 2.29], [18.02, 11.33, 1.36], [28.47, -4.42, 7.04], [-18.04, -17.83, 6.45],
  [26.06, 3.88, 3.35], [24.88, -1.64, 2.89], [17.78, 7.8, 2.68]
];

export const HISTORY_END = HISTORY_START + YEARS.length - 1;

const average = (values: readonly number[]) => values.reduce((sum, value) => sum + value, 0) / values.length;

/** Each mix's yearly log returns, measured in standard deviations from their average. */
const SURPRISES = MIXES.map(({ stocks, volatility }) => {
  const logs = YEARS.map(([equity, bonds]) => Math.log(1 + (equity * stocks + bonds * (100 - stocks)) / 10_000));
  const mean = average(logs);
  const spread = Math.sqrt(average(logs.map(value => (value - mean) ** 2)));
  return { volatility, surprises: Float64Array.from(logs, value => (value - mean) / spread) };
});

/** How good or bad each year was for the mix whose volatility is closest to this, in standard deviations from its average. */
export const surprisesAt = (volatility: number): Float64Array =>
  SURPRISES.reduce((closest, mix) =>
    Math.abs(mix.volatility - volatility) < Math.abs(closest.volatility - volatility) ? mix : closest
  ).surprises;

/** How far each year's log inflation was from its average. */
export const INFLATION_GAPS: Float64Array = (() => {
  const logs = YEARS.map(([, , inflation]) => Math.log(1 + inflation / 100));
  const mean = average(logs);
  return Float64Array.from(logs, value => value - mean);
})();
