import { parseAges, type Ages } from "./ages";
import { parseExtras, type Income } from "./extras";
import {
  clampInput,
  hasUrlState,
  inputConfig,
  inputs,
  PARAM_MAP,
  type InputKey
} from "./projection";

/**
 * Plans carried in the part of a link after "#", which browsers never send to the web host. This page's own links do the
 * same. Older ones have the plan in the query instead. Those still open, and the address moves the plan after "#".
 *
 * BracketWise hands a plan over this way:
 *
 *   https://portfolio-longevity.vercel.app/#from=bracketwise&p=1850000&s=6400&r=6&i=2.5&y=30
 *
 *   p  all savings together: pre-tax, Roth, taxable investments and cash, a spouse's included
 *   s  what comes out of those savings each month in year 1, in today's dollars: living costs and
 *      taxes, less the income that covers part of them. Income sent in "inc" isn't taken off
 *   inc  one for each income, which can start or stop partway: dollars a month, first year or
 *      first-last, "c" if it rises with inflation or "f" if it doesn't, and its name, as in
 *      inc=2480_6_f_Social+Security. Year 1 is the first year of the plan. The amount is what's
 *      left after the tax the income causes, since "s" already has all other taxes in it. Older
 *      links have none
 *   r  growth per year, in percent
 *   i  inflation per year, in percent
 *   y  years the plan runs
 *   age  how old the person is in year 1, which can be later than today, as a whole number from 18 to 100.
 *      Everything else stays in plan years, and the page shows it by this age
 *   partner  how old their spouse is in that same year, only when the plan has one then. It needs "age" beside it
 *
 * Plain numbers, with no symbols or separators. Anything left out, or that isn't a number, starts at
 * this app's default, and the page says so. Ages have no default: without "age" the page goes by plan years, as
 * it does for older links. An age out of range is moved to the nearest end of it, so BracketWise leaves those out.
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
  /** Income that came along, after tax. Without any, year 1's is already taken off the spending. */
  incomes: Income[];
  /** How old everyone is in year 1, or null when the link didn't say. */
  ages: Ages | null;
}

export interface PlanLink {
  /** The plan's parameters, without a leading "?" or "#". Empty when the address carries no plan. */
  query: string;
  /** Whether they came after "#", as they do in every link but the oldest ones. */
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

/** Whether a plan's parameters say they come from BracketWise. */
export const isHandoffQuery = (query: string): boolean => new URLSearchParams(query).get(SOURCE_KEY) === SOURCE;

/** What a private link from BracketWise filled in. Null for every other link. */
export function readHandoff({ query, isPrivate }: PlanLink): Handoff | null {
  const params = new URLSearchParams(query);
  if (!isPrivate || !isHandoffQuery(query)) return null;

  const handoff: Handoff = {
    filled: [],
    missing: [],
    adjusted: [],
    incomes: parseExtras(params).incomes.filter(income => income.monthly > 0),
    ages: parseAges(params)
  };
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
