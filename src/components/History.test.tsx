import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { HISTORY_START, YEARS } from "../lib/history";
import type { SimulatedMarkets, SimulationRun } from "../lib/simulation";
import { defaultSettings, type PlanSettings } from "../lib/storage";
import { Failures, History } from "./History";

const text = (html: string) => html.replace(/<\/?b>/g, "").replace(/<[^>]*>/g, " ").replace(/\s+/g, " ");
const past = (plan: PlanSettings, stocks = 60) =>
  text(renderToStaticMarkup(<History plan={plan} stocks={stocks} start={HISTORY_START} select={() => {}} />));
const planFor = (spend: number, years: number, reserve?: number): PlanSettings => ({
  ...defaultSettings,
  ages: null,
  values: { ...defaultSettings.values, portfolio: 1_000_000, spend, years },
  extras: { ...defaultSettings.extras, reserve }
});

/** Months paid and what's left in today's dollars from each start, worked out month by month apart from the page's own code. */
function byHand(spend: number, years: number, stocks: number) {
  return Array.from({ length: YEARS.length - years + 1 }, (_, first) => {
    let left = 1_000_000;
    let price = 1;
    let paid = 0;
    for (const [equity, bonds, inflation] of YEARS.slice(first, first + years)) {
      const growth = (1 + (equity * stocks + bonds * (100 - stocks)) / 10_000) ** (1 / 12);
      for (let month = 0; month < 12; month++) {
        left = left * growth - spend * price;
        if (left < 0) return { start: HISTORY_START + first, paid, left: 0 };
        paid++;
      }
      price *= 1 + inflation / 100;
    }
    return { start: HISTORY_START + first, paid, left: left / price };
  });
}

describe("how a plan would have done in the past", () => {
  it("counts the periods that lasted, and names the worst, without anything being opened", () => {
    for (const [spend, years, stocks] of [[4000, 30, 60], [4500, 30, 100], [3500, 50, 80]]) {
      const periods = byHand(spend, years, stocks);
      const lasted = periods.filter(({ paid }) => paid === years * 12).length;
      const worst = periods.reduce((low, next) => (next.paid < low.paid ? next : low));
      expect(lasted).toBeLessThan(periods.length);
      const said = past(planFor(spend, years), stocks);
      expect(said).toContain(`lasted in ${lasted} of ${periods.length} past ${years}-year periods, one starting each year from 1928 to ${2026 - years}.`);
      expect(said).toContain(`The worst start was ${worst.start}, when they would have lasted ${Math.floor(worst.paid / 12)} yrs`);
    }
  });

  it("says so when every period lasted, or none did", () => {
    expect(past(planFor(1000, 30))).toContain("lasted in all 69 past 30-year periods");
    expect(past(planFor(1000, 30))).not.toContain("worst start");
    expect(past(planFor(20_000, 30))).toContain("lasted in 0 of 69 past 30-year periods");
  });

  it("counts the ones that also kept the ending balance", () => {
    const kept = byHand(3000, 30, 60).filter(({ paid, left }) => paid === 360 && left >= 1_000_000).length;
    expect(past(planFor(3000, 30, 1_000_000))).toContain(`Of those, ${kept} also ended with at least $1,000,000 in today’s dollars.`);
    expect(past(planFor(1000, 30, 1))).toContain("All of those also ended with at least $1 in today’s dollars.");
    expect(past(planFor(3000, 30))).not.toContain("also ended");
  });

  it("goes by age once it’s known", () => {
    expect(past({ ...planFor(4500, 30), ages: { you: 65, partner: null } })).toMatch(/they would have lasted to age \d\d\./);
  });
});

describe("the runs that fall short", () => {
  /** Runs over ten years that paid for this many months each. */
  const after = (...months: number[]) => {
    const years = 10;
    const run = {
      paths: months.length, years, horizon: years, fundedMonths: Int32Array.from(months), successRate: months.filter(m => m === 120).length / months.length,
      balances: new Float64Array(months.length * 11), priceLevel: new Float64Array(121).fill(1)
    } as unknown as SimulationRun;
    const markets = { growth: new Float64Array(months.length * years).fill(1) } as unknown as SimulatedMarkets;
    return text(renderToStaticMarkup(<Failures run={run} markets={markets} basis="real" />));
  };

  it("are told in years and months, one of them or many", () => {
    expect(after(120, 120, 65)).toContain("1 of 3 runs missed a payment. It covered spending for 5 yrs 5 mo.");
    expect(after(120, 30, 65, 77)).toContain("3 of 4 runs missed a payment. Half of those covered spending for at least 5 yrs 5 mo.");
    expect(after(120, 0)).toContain("It covered spending for less than a month.");
    expect(after(120, 120)).toBe(" 0 of 2 runs missed a payment. ");
  });
});
