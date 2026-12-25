import { clampWhole } from "./extras";
import type { SimulationRun } from "./simulation";

/** Whose lives a plan has to last for. A partner's age only counts beside yours. */
export interface Ages {
  /** How old you are in year 1 of the plan. */
  you: number;
  partner: number | null;
}

export const ageInput = { min: 18, max: 100, low: "18", high: "100" } as const;

/** The life table's last age. Nobody is counted as living past it. */
export const OLDEST_AGE = 120;

/** Ages kept in range, or null without yours. Anything that isn't a number is missing. */
function cleanAges(you: number, partner: number): Ages | null {
  const read = (age: number) => (Number.isFinite(age) ? clampWhole(age, ageInput) : null);
  const yours = read(you);
  return yours === null ? null : { you: yours, partner: read(partner) };
}

/** Ages read back from storage. Plans saved before they existed have none. */
export function readAges(raw: unknown): Ages | null {
  if (typeof raw !== "object" || raw === null) return null;
  const { you, partner } = raw as Record<string, unknown>;
  const number = (value: unknown) => (typeof value === "number" ? value : Number.NaN);
  return cleanAges(number(you), number(partner));
}

/** The link parameters that carry ages. Links only name them once they're set. */
export const AGE_URL_KEYS = ["age", "partner"] as const;

export function parseAges(params: URLSearchParams): Ages | null {
  const [you, partner] = AGE_URL_KEYS.map(key => (params.get(key)?.trim() ? Number(params.get(key)) : Number.NaN));
  return cleanAges(you, partner);
}

export function writeAges(params: URLSearchParams, ages: Ages | null): void {
  if (!ages) return;
  params.set("age", String(ages.you));
  if (ages.partner !== null) params.set("partner", String(ages.partner));
}

export const sameAges = (a: Ages | null, b: Ages | null) => a?.you === b?.you && a?.partner === b?.partner;

/* ------------------------------------------------------------------
   How long people live
   ------------------------------------------------------------------ */

/**
 * Deaths within a year for every million people of each age, from `ageInput.min` up: Social Security's period
 * life table for 2023, as used in the 2026 Trustees Report (https://www.ssa.gov/oact/STATS/table4c6.html).
 */
const MEN = [
  999, 1138, 1235, 1315, 1378, 1439, 1509, 1595, 1685, 1783, 1876, 1970, 2085, 2202, 2308, 2407, 2490, 2577, 2665,
  2764, 2864, 2987, 3115, 3253, 3419, 3600, 3777, 3931, 4073, 4245, 4477, 4795, 5126, 5496, 5917, 6404, 6923, 7491,
  8173, 8938, 9714, 10494, 11337, 12232, 13196, 14229, 15316, 16455, 17574, 18735, 19981, 21366, 22903, 24615,
  26504, 28648, 31071, 33802, 37010, 41158, 45461, 50346, 55633, 61757, 68358, 75420, 83364, 92680, 103459, 115502,
  129018, 143810, 159458, 176551, 195360, 216286, 238799, 262268, 286291, 310944, 332325, 349036, 366568, 384960,
  404252, 424488, 445712, 467998, 491398, 515968, 541766, 568854, 597297, 627162, 658520, 691446, 726018, 762319,
  800435, 840457, 882480, 926604
];
const WOMEN = [
  372, 410, 441, 476, 513, 546, 582, 609, 641, 683, 740, 808, 878, 947, 1018, 1089, 1154, 1209, 1263, 1347, 1438,
  1533, 1643, 1742, 1845, 1954, 2075, 2187, 2306, 2438, 2595, 2791, 3030, 3288, 3554, 3847, 4172, 4532, 4923, 5365,
  5815, 6333, 6923, 7555, 8220, 8881, 9514, 10188, 10880, 11659, 12543, 13581, 14769, 16153, 17705, 19495, 21533,
  23846, 26458, 29700, 33135, 36982, 41183, 45959, 51282, 57262, 64107, 71752, 80490, 90566, 102204, 115178,
  129176, 144229, 160353, 177635, 196502, 216846, 238750, 261359, 283899, 306491, 329680, 353333, 377300, 401416,
  425501, 451031, 478092, 506778, 537185, 568854, 597297, 627162, 658520, 691446, 726018, 762319, 800435, 840457,
  882480, 926604
];

const survives = (deaths: readonly number[], age: number) => (age < OLDEST_AGE ? 1 - deaths[age - ageInput.min] / 1_000_000 : 0);

/**
 * The chance that anyone the money has to last for is still alive after each number of whole years, from 1 today.
 * The table can't know who's asking, so everyone counts as the average of a man and a woman their age, and one
 * partner's life says nothing about the other's.
 */
export function chanceAlive({ you, partner }: Ages, years: number): number[] {
  const alone = (age: number) => {
    let men = 1;
    let women = 1;
    return Array.from({ length: years + 1 }, (_, year) => {
      const alive = (men + women) / 2;
      men *= survives(MEN, age + year);
      women *= survives(WOMEN, age + year);
      return alive;
    });
  };
  const yours = alone(you);
  if (partner === null) return yours;
  const theirs = alone(partner);
  return yours.map((alive, year) => 1 - (1 - alive) * (1 - theirs[year]));
}

/** How many in a hundred people, or couples, this old are still alive after some years. */
const percentAlive = (ages: Ages, years: number) => Math.round(chanceAlive(ages, years)[years] * 100);

/**
 * A horizon to start from once someone's age is known, or null when the one they have already makes sense. One that
 * runs past what almost anybody lives to see gives way to the shortest that 9 in 10 people their age don't outlive.
 */
export function sensibleYears(you: number, years: number): number | null {
  const ages = { you, partner: null };
  if (percentAlive(ages, years) > 0) return null;
  let sensible = 0;
  while (percentAlive(ages, sensible) > 10) sensible++;
  return sensible;
}

/** How common it is to live as long as a plan runs, to help choose its horizon: "About 11% of people your age live that long." */
export function describeReach(ages: Ages, years: number): string {
  const percent = percentAlive(ages, years);
  if (ages.partner === null) return percent > 0 ? `About ${percent}% of people your age live that long.` : "Almost nobody your age lives that long.";
  return percent > 0 ? `In about ${percent}% of couples your ages, at least one lives that long.` : "In almost no couple your ages does either live that long.";
}

/** How many years the simulations have to cover for `lifetimeOdds`: to the end of the longest life, or of the draws. */
export const lifetimeYears = ({ you, partner }: Ages, most: number) => Math.min(most, OLDEST_AGE - Math.min(you, partner ?? you));

/**
 * The chance that the money lasts as long as the people it's for. Every path on which it runs out counts against
 * the plan by the chance that one of them is still alive in that month.
 */
export function lifetimeOdds({ paths, years, fundedMonths }: Pick<SimulationRun, "paths" | "years" | "fundedMonths">, ages: Ages): number {
  const alive = chanceAlive(ages, years);
  let outlived = 0;
  for (const months of fundedMonths) {
    if (months >= years * 12) continue;
    const year = Math.floor(months / 12);
    // Deaths are spread evenly over each year of the table.
    outlived += alive[year] + ((months % 12) / 12) * (alive[year + 1] - alive[year]);
  }
  return 1 - outlived / paths;
}
