import {
  clampInput,
  hasUrlState,
  inputConfig,
  inputs,
  PARAM_MAP,
  type InputKey
} from "./projection";

/**
 * Plans carried in the part of a link after "#", which browsers never send to the web host.
 *
 * BracketWise hands a plan over this way:
 *
 *   https://portfolio-longevity.vercel.app/#from=bracketwise&p=1850000&s=6400&r=6&i=2.5&y=30
 *
 *   p  all savings together: pre-tax, Roth, taxable investments and cash, a spouse's included
 *   s  what comes out of those savings each month in year 1, in today's dollars: living costs and
 *      taxes, less the income that covers part of them (Social Security, pensions, wages)
 *   r  growth per year, in percent
 *   i  inflation per year, in percent
 *   y  years the plan runs
 *
 * Plain numbers, with no symbols or separators. Anything left out, or that isn't a number, starts at
 * this app's default, and the page says so.
 */
const SOURCE_KEY = "from";
const SOURCE = "bracketwise";

/** An amount the link asked for that its slider can't show. */
export interface Adjustment {
  key: InputKey;
  given: number;
  used: number;
  /** Which end of the slider it was moved to. */
  end: "min" | "max";
}

/** What a hand-off from BracketWise filled in, and what it couldn't. */
export interface Handoff {
  filled: InputKey[];
  /** Inputs the link didn't set, left at their defaults. */
  missing: InputKey[];
  /** The filled inputs that had to be moved onto their sliders. */
  adjusted: Adjustment[];
}

export interface PlanLink {
  /** The plan's parameters, without a leading "?" or "#". Empty when the address carries no plan. */
  query: string;
  /** Whether they came after "#", so the page keeps them there instead of moving them into the query. */
  isPrivate: boolean;
}

/** Whether the part of an address after "#" carries a plan, rather than naming a place on the page. */
export function hasPrivatePlan(hash: string): boolean {
  return hasUrlState(hash.replace(/^#/, ""));
}

/** The plan in the page's address. One after "#" wins over one in the query. */
export function readPlanLink(search: string, hash: string): PlanLink {
  if (hasPrivatePlan(hash)) return { query: hash.replace(/^#/, ""), isPrivate: true };
  return { query: hasUrlState(search) ? search.replace(/^\?/, "") : "", isPrivate: false };
}

/** What a private link from BracketWise filled in. Null for every other link. */
export function readHandoff({ query, isPrivate }: PlanLink): Handoff | null {
  const params = new URLSearchParams(query);
  if (!isPrivate || params.get(SOURCE_KEY) !== SOURCE) return null;

  const handoff: Handoff = { filled: [], missing: [], adjusted: [] };
  for (const { key } of inputs) {
    const raw = params.get(PARAM_MAP[key]);
    const given = raw === null || raw.trim() === "" ? Number.NaN : Number(raw);
    if (!Number.isFinite(given)) {
      handoff.missing.push(key);
      continue;
    }
    handoff.filled.push(key);
    const { min, max } = inputConfig(key);
    if (given < min) handoff.adjusted.push({ key, given, used: clampInput(key, given), end: "min" });
    if (given > max) handoff.adjusted.push({ key, given, used: clampInput(key, given), end: "max" });
  }
  return handoff.filled.length > 0 ? handoff : null;
}
