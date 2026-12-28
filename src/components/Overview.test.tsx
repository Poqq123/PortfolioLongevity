import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { formatTargetRate } from "../lib/format";
import { incomeAfterSavings, marketsFor, outcomeOf } from "../lib/outcome";
import { describeOutlook, firstChartEvent } from "../lib/outlook";
import { scenarios } from "../lib/projection";
import { drawNormals, runSimulation, simulateMarkets } from "../lib/simulation";
import { defaultSettings, type PlanSettings } from "../lib/storage";
import { BalanceChart } from "./BalanceChart";
import { Forecast } from "./Forecast";
import { LastsChart } from "./LastsChart";
import { ModelGuide } from "./ModelGuide";
import { Outlook } from "./Outlook";
import { StressTests } from "./StressTests";

const sample: PlanSettings = {
  ...defaultSettings,
  values: { portfolio: 1_200_000, spend: 5600, years: 30, rate: 7.1, volatility: 11, inflation: 3 },
  ages: { you: 65, partner: null },
  extras: {
    ...defaultSettings.extras,
    incomes: [{ name: "Social Security", monthly: 2400, from: 3, to: null, rises: true }]
  }
};
// As many markets as the page has. A separate month-by-month model of them comes to the counts, months and spends below.
const draws = drawNormals(sample.seed);
const result = outcomeOf(sample, draws);

/** The card at the top, and the unseen copy that keeps room for its longest wording. */
function cards(plan: PlanSettings) {
  const { values: { years }, ages, scenario, basis } = plan;
  const outcome = plan === sample ? result : outcomeOf(plan, draws);
  const summary = describeOutlook(outcome.successRate, years, ages?.you ?? null, scenario);
  const html = renderToStaticMarkup(
    <Outlook plan={plan} summary={summary} outcome={outcome} paths={draws.paths}
      incomeAfter={incomeAfterSavings(plan, marketsFor(plan, draws), outcome.lasts, basis)}
      onTry={vi.fn()} onUndo={null} onShowWays={vi.fn()} />
  );
  const [shown, copy, ...more] = html.split('<div aria-hidden="true">');
  expect(more).toEqual([]);
  return { shown, copy: copy.split('<p id="outlook-help"')[0] };
}

const headline = (plan: PlanSettings) => cards(plan).shown;

describe("overview", () => {
  it("renders the sample’s seeded count, horizon and exact spending adjustment", () => {
    const html = headline(sample);
    expect(html).toContain("94%</em> chance your savings last to age 95");
    expect(html).toContain("4,705 of 5,000 simulations");
    expect(html).toContain("Try +$334");
    expect(html).toContain("Median savings at age 95");
    expect(html).toContain("Chance savings last for life");
    // 423 months from 65, five years past the plan's end.
    expect(html).toContain("In at least 90% of simulations, savings last to age 99.");
    expect(html).not.toContain("See options");
  });

  it("shows how long savings last past the plan’s end, with or without an age", () => {
    const html = headline({ ...sample, ages: null });
    expect(html).toContain("chance your savings last 30 years");
    expect(html).toContain("In at least 90% of simulations, savings last 34 yrs 8 mo.");
    expect(html).toContain("<b>34 yrs 8 mo</b><span>past your 30-year plan</span>");
    const comfortable = { ...sample, values: { ...sample.values, spend: 4000 } };
    expect(headline({ ...comfortable, ages: null })).toContain("<b>80+ yrs</b><span>past your 30-year plan</span>");
    // A younger partner doesn't stretch it to an age nobody reaches.
    expect(headline({ ...comfortable, ages: { you: 65, partner: 60 } })).toContain("savings last to age 120 or beyond.");
  });

  it("tells what income covers after the savings on either side of the target, unless they outlast every year", () => {
    const at = (spend: number) => headline({ ...sample, values: { ...sample.values, spend } });
    expect(at(5600)).toContain("If savings run out then, income covers $2,400 of $5,600 in monthly spending.");
    expect(at(6100)).toContain("If savings run out then, income covers $2,400 of $6,100 in monthly spending.");
    expect(at(4000)).toContain("savings last to age 120 or beyond.");
    expect(at(4000)).not.toContain("If savings run out");
  });

  it("keeps the same room for every monthly amount, and enough for its longest wording", () => {
    /** How long each line is that changes with the monthly amount. */
    const lengths = (html: string): Record<string, number> => {
      const read = (line: RegExp) => [...html.matchAll(line)].map(([, text]) => text.replace(/<[^>]+>/g, "").replace(/&\w+;/g, "-").length);
      const [headline] = read(/<h1[^>]*>(.*?)<\/h1>/g);
      const [funded, income = 0] = read(/<p>(.*?)<\/p>/g);
      const [lasts] = read(/<div class="short-plan">(.*?)<\/div>/g);
      const [, , duration] = read(/<dd>(.*?)<\/dd>/g);
      return { headline, funded, lasts, income, duration };
    };
    const { values, extras } = sample;
    for (const plan of [sample, { ...sample, ages: null }, { ...sample, extras: { ...extras, incomes: [] } }]) {
      const all = [100, 2000, 5600, 5934, 5935, 6000, 9000, 50_000].map(spend => cards({ ...plan, values: { ...values, spend } }));
      const [{ copy }] = all;
      const room = lengths(copy);
      expect(room.income > 0).toBe(plan.extras.incomes.length > 0);
      for (const card of all) {
        expect(card.copy).toBe(copy);
        for (const [line, length] of Object.entries(lengths(card.shown))) expect(length, line).toBeLessThanOrEqual(room[line]);
      }
    }
  });

  it("gives only the card that’s seen a title to go to", () => {
    const { shown, copy } = cards(sample);
    expect(shown).toContain('<h1 id="outlook-title"');
    expect(copy).not.toContain(" id=");
  });

  it("distinguishes the partner’s end age and the two-life probability from the selected horizon", () => {
    const html = headline({ ...sample, scenario: "early_bear", ages: { you: 65, partner: 63 } });
    expect(html).toContain("partner is 93");
    expect(html).toContain("outlast both of you");
    expect(html).toContain("2,937 of 5,000 simulations");
    expect(html).toContain("Try −$884");
    expect(html).toContain("In at least 90% of simulations, savings last to age 85.");
    expect(html).toContain("See options");
  });

  it("keeps immediate depletion and out-of-range targets actionable without a trial button", () => {
    const html = headline({
      ...sample, ages: null,
      extras: { ...sample.extras, costs: [{ name: "Move", amount: 2_000_000, year: 1 }] }
    });
    expect(html).toContain("0%</em> chance your savings last 30 years");
    expect(html).toContain("savings last less than a month.");
    expect(html).toContain("See options");
    expect(html).toContain("Below the $100/mo minimum");
    expect(html).not.toContain('class="pick"');
  });

  it.each(["varying", "steady", "history"] as const)("matches direct selection for every %s stress test with guardrails", model => {
    const plan = { ...sample, scenario: "early_bear" as const, flexible: true, model };
    const guardrails = { maxCut: plan.maxCut };
    const { portfolio, spend, years } = plan.values;
    const { successRate, lasts } = outcomeOf(plan, draws);
    const summary = describeOutlook(successRate, years, 65, plan.scenario);
    const expected = scenarios.map(({ key }) => {
      const markets = simulateMarkets(draws, plan.values, key, plan.extras, years, model);
      const rate = runSimulation(markets, portfolio, spend, { guardrails }).successRate;
      return renderToStaticMarkup(<b>{formatTargetRate(rate)}</b>);
    });
    const html = renderToStaticMarkup(
      <StressTests plan={plan} draws={draws} guardrails={guardrails} successRate={successRate} lasts={lasts}
        summary={summary} onSelect={vi.fn()} onRedraw={vi.fn()} />
    );
    expect(html.match(/<b>[^<]+%<\/b>/g)).toEqual(expected);
    expect(html.match(/aria-pressed="true"/g)).toHaveLength(1);
  });

  it("compares a stress test's duration with the base plan's, past the plan's end", () => {
    const plan = { ...sample, scenario: "early_bear" as const };
    const { successRate, lasts } = outcomeOf(plan, draws);
    const html = renderToStaticMarkup(
      <StressTests plan={plan} draws={draws} guardrails={null} successRate={successRate} lasts={lasts}
        summary={describeOutlook(successRate, 30, 65, plan.scenario)} onSelect={vi.fn()} onRedraw={vi.fn()} />
    );
    expect(html).toContain("drops from 34 yrs 8 mo to 20 yrs 2 mo.");
  });

  it("exposes the start age of the marker and warns about clipping even with coincident end values", () => {
    const event = firstChartEvent(sample.extras, 3);
    const band = { p90: [100, 5000, 1000, 0], p50: [100, 80, 10, 0], p10: [100, 10, 0, 0] };
    const html = renderToStaticMarkup(
      <BalanceChart band={band} odds={[1, 0.95, 0.7, 0]} event={event} basis="real" age={65} />
    );
    expect(html).toContain("Social Security starts · age 67");
    expect(html).toContain("upper range extends above the chart");
    expect(html).not.toMatch(/NaN|Infinity/);
  });
});

describe("the guide", () => {
  const text = (tab: "glossary" | "math") =>
    renderToStaticMarkup(<ModelGuide initialTab={tab} onClose={vi.fn()} />).replace(/<[^>]+>/g, "");

  it("counts the simulations the page runs, and how many of them the spending target takes", () => {
    const glossary = text("glossary");
    expect(glossary).toContain("the exact count out of 5,000 simulations.");
    expect(glossary).toContain("funds spending and the selected reserve in at least 4,500 of 5,000 simulations.");
    const math = text("math");
    expect(math).toContain("A plan with 4,499 of 5,000 successful paths shows 89.9%, just below the 90% spending target.");
    expect(math).toContain("Each of the 5,000 paths runs through");
    expect(math).toContain("spend that at least 4,500 of the 5,000 paths can fund");
    expect(math).toContain("through the same 5,000 paths with r one point lower");
    expect(math).toContain("at least 4,500 of the same 5,000 paths last");
  });
});

describe("the forecast beside the plan", () => {
  const read = (rate: number, volatility: number, age: number | null = 65, forecast: number | null = 7) =>
    renderToStaticMarkup(
      <Forecast values={{ rate, volatility, years: 30 }} shown={55} age={age} lasts={423} successRate={0.94}
        forecast={forecast === null ? null : { points: rate - forecast, rate: forecast, successRate: 0.8, lasts: 300, odds: [] }} />
    ).replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();

  it("puts how long savings last at both returns side by side", () => {
    const text = read(8, 12);
    expect(text).toContain("Your 8.0% return to age 100 5 years past the end of your plan 94% chance of lasting to age 95");
    expect(text).toContain("7.0%, the forecast to age 90 5 years short of your plan 80% chance of lasting to age 95");
    expect(text).toContain("comes to 7.0% a year for 60% stocks, the mix closest to your 12% volatility. From 1928 to 2025 that mix earned 8.3%.");
    expect(read(8, 12, null)).toContain("7.0%, the forecast 25 yrs 5 yrs short of your plan 80% chance of lasting 30 years");
  });

  it("calls a mix's own return what it earned", () => {
    const text = read(8.3, 12.1);
    expect(text).toContain("8.3%, earned since 1928");
    expect(text).toContain("for 60% stocks. From 1928");
  });

  it("says so when the plan already expects no more", () => {
    expect(read(6, 12, 65, null)).toContain("Your 6.0% return is already below J.P. Morgan’s 2027 forecast of 7.0% a year for 60% stocks");
    expect(read(7, 12, 65, null)).toContain("already the same as J.P. Morgan’s");
  });
});

describe("the chance savings last, by age", () => {
  const odds = [1, 1, 0.95, 0.8, 0.5, 0.2];
  const chart = (props: Partial<Parameters<typeof LastsChart>[0]> = {}) =>
    renderToStaticMarkup(<LastsChart odds={odds} horizon={2} lasts={28} age={65} partner={null} {...props} />);
  const texts = (html: string) => [...html.matchAll(/<text[^>]*>([^<]*)<\/text>/g)].map(([, text]) => text);

  it("runs past the plan’s end, and marks it and the age 9 in 10 last to", () => {
    const html = chart();
    expect(texts(html)).toEqual(["0%", "25%", "50%", "75%", "100%", "Age 65", "66", "67", "68", "69", "70", "Plan ends at 67", "9 in 10 last to 67"]);
    expect(html).toContain('aria-valuemax="5"');
    expect(html).toContain('aria-valuetext="Age 67: savings last this long in 95% of simulations"');
    // 28 months in, a third of the way from 95% down to 80%, so the dot sits on the line at 90%.
    const y = (chance: number) => Number(html.match(new RegExp(`<text class="tick"[^>]* y="([\\d.]+)"[^>]*>${chance}%`))?.[1]) - 4;
    const [, dot] = html.match(/<circle class="series-dot"[^>]* cy="([\d.]+)"/) ?? [];
    expect(Number(dot)).toBeCloseTo(y(0) + 0.9 * (y(100) - y(0)), 6);
  });

  it("adds a forecast's lower chances to the line, to what's read out and not to the axis", () => {
    const html = chart({ forecast: [1, 1, 0.85, 0.6, 0.3, 0.1] });
    expect(html.match(/<path class="forecast-line"/g)).toHaveLength(1);
    expect(html).toContain('aria-valuetext="Age 67: savings last this long in 95% of simulations, or 85% at the forecast return"');
    expect(texts(html)).toEqual(texts(chart()));
    expect(chart()).not.toContain("forecast");
  });

  it("goes by years without an age, and asks for one", () => {
    const html = chart({ age: null });
    expect(texts(html).slice(5)).toEqual(["Today", "1", "2", "3", "4", "5", "Plan ends at year 2", "9 in 10 last 2 yrs 4 mo"]);
    expect(html).toContain("Add your age");
  });

  it("leaves the mark out once 9 in 10 outlast every year shown", () => {
    for (const lasts of [60, 700]) expect(chart({ lasts })).not.toContain("9 in 10 last");
  });

  it("says whose age it goes by when there are two", () => {
    expect(chart({ partner: 62 })).toContain("By your age. Your partner is 3 years younger.");
    expect(chart({ partner: 66 })).toContain("Your partner is 1 year older.");
    expect(chart({ partner: 65 })).not.toContain("By your age");
  });

  it("draws plans that end where the years do, or whose money is gone at once", () => {
    for (const props of [{ horizon: 5 }, { odds: [1, 0, 0, 0, 0, 0], lasts: 0 }, { odds: [1, 1], horizon: 1, lasts: 12 }]) {
      expect(chart(props)).not.toMatch(/NaN|Infinity|undefined/);
    }
  });
});
