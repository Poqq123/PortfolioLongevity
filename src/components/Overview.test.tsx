import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { formatTargetRate } from "../lib/format";
import { outcomeOf } from "../lib/outcome";
import { describeOutlook, firstChartEvent } from "../lib/outlook";
import { scenarios } from "../lib/projection";
import { drawNormals, runSimulation, simulateMarkets } from "../lib/simulation";
import { defaultSettings, type PlanSettings } from "../lib/storage";
import { BalanceChart } from "./BalanceChart";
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
const draws = drawNormals(sample.seed);
const result = outcomeOf(sample, draws);

function headline(plan: PlanSettings) {
  const outcome = plan === sample ? result : outcomeOf(plan, draws);
  const summary = describeOutlook(outcome.successRate, plan.values.years, plan.ages?.you ?? null, plan.scenario);
  return renderToStaticMarkup(
    <Outlook plan={plan} summary={summary} outcome={outcome} paths={draws.paths} incomeAfter={null}
      onTry={vi.fn()} onUndo={null} onShowWays={vi.fn()} />
  );
}

describe("overview", () => {
  it("renders the sample’s seeded count, horizon and exact spending adjustment", () => {
    const html = headline(sample);
    expect(html).toContain("94%</em> chance your savings last to age 95");
    expect(html).toContain("940 of 1,000");
    expect(html).toContain("Try +$334");
    expect(html).toContain("Median savings at age 95");
    expect(html).toContain("Chance savings last for life");
    expect(html).not.toContain("See options");
  });

  it("distinguishes the partner’s end age and the two-life probability from the selected horizon", () => {
    const html = headline({ ...sample, scenario: "early_bear", ages: { you: 65, partner: 63 } });
    expect(html).toContain("partner is 93");
    expect(html).toContain("outlast both of you");
    expect(html).toContain("588 of 1,000");
    expect(html).toContain("Try −$882");
    expect(html).toContain("See options");
  });

  it("keeps immediate depletion and out-of-range targets actionable without a trial button", () => {
    const html = headline({
      ...sample, ages: null,
      extras: { ...sample.extras, costs: [{ name: "Move", amount: 2_000_000, year: 1 }] }
    });
    expect(html).toContain("0%</em> chance your savings last 30 years");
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
