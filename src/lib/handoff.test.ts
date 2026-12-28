import { describe, expect, it } from "vitest";
import { describePay, noExtras } from "./extras";
import { hasPrivatePlan, readHandoff, readPlanLink } from "./handoff";
import { buildUrlSearch, defaults } from "./projection";
import { defaultSettings, openingSettings, settingsFromUrl } from "./storage";

const LINK = "#from=bracketwise&p=1850000&s=6400&r=6&i=2.5&y=30";
const read = (hash: string) => readHandoff(readPlanLink("", hash));

describe("plans carried after the #", () => {
  it("are told apart from places on the page", () => {
    for (const hash of ["", "#", "#main", "#results", "#from=bracketwise"]) expect(hasPrivatePlan(hash)).toBe(false);
    expect(hasPrivatePlan(LINK)).toBe(true);
    expect(hasPrivatePlan("#p=1000000")).toBe(true);
  });

  it("win over a plan in the query, which still opens on its own", () => {
    expect(readPlanLink("?p=500000", LINK)).toEqual({ query: LINK.slice(1), isPrivate: true });
    expect(readPlanLink("?p=500000", "#main")).toEqual({ query: "p=500000", isPrivate: false });
    expect(readPlanLink("?utm_source=newsletter", "#main")).toEqual({ query: "", isPrivate: false });
    expect(openingSettings(readPlanLink("", "").query, null)).toEqual(defaultSettings);
  });

  it("open with everything a changed plan's address carries", () => {
    const values = { ...defaults, portfolio: 2_500_000, spend: 10_500 };
    const hash = buildUrlSearch(values, "nominal", "early_bear", 7, { maxCut: 35 }).replace("?", "#");
    expect(settingsFromUrl(readPlanLink("", hash).query)).toEqual({
      values, basis: "nominal", scenario: "early_bear", seed: 7, flexible: true, maxCut: 35, extras: noExtras, ages: null, model: "steady"
    });
    // The marker is gone once the plan has been changed, so it no longer counts as a hand-off.
    expect(read(hash)).toBeNull();
  });
});

describe("a hand-off from BracketWise", () => {
  it("fills in the plan and says what it left at the default", () => {
    expect(openingSettings(readPlanLink("", LINK).query, null)).toEqual({
      ...defaultSettings,
      extras:{...defaultSettings.extras,taxIncluded:true,importWarning:true},
      values: { portfolio: 1_850_000, spend: 6_400, rate: 6, volatility: defaults.volatility, inflation: 2.5, years: 30 }
    });
    expect(read(LINK)).toEqual({
      filled: ["portfolio", "spend", "rate", "inflation", "years"],
      missing: ["volatility"],
      adjusted: [],
      incomes: [],
      ages: null
    });
  });

  it("brings ages along, and says when income is paid by age", () => {
    const hash = LINK + "&age=60&partner=57&inc=2480_6_f_Social+Security&inc=3100_1-4_f_Wages";
    const handoff = read(hash);
    expect(handoff?.ages).toEqual({ you: 60, partner: 57 });
    expect(openingSettings(readPlanLink("", hash).query, null).ages).toEqual(handoff?.ages);
    expect(handoff?.incomes.map(income => describePay(income, 60))).toEqual([
      "$2,480/mo of Social Security from age 65",
      "$3,100/mo of Wages from age 60 to 64"
    ]);
    // Ages aren't inputs with a default, so they're never listed as filled in or missing.
    expect(handoff?.filled).toEqual(read(LINK)?.filled);
    expect(handoff?.missing).toEqual(["volatility"]);
  });

  it("only takes a partner's age beside yours", () => {
    expect(read(LINK + "&age=60")?.ages).toEqual({ you: 60, partner: null });
    for (const partner of ["", "abc"]) expect(read(LINK + "&age=60&partner=" + partner)?.ages).toEqual({ you: 60, partner: null });
    for (const none of ["&partner=57", "&age=&partner=57", "&age=abc&partner=57"]) expect(read(LINK + none)?.ages).toBeNull();
  });

  it("brings income along, as part of the plan it opens", () => {
    const hash = LINK + "&inc=2480_6_f_Social+Security&inc=3100_1-4_f_Wages&inc=0_1_c_Pension&inc=nonsense";
    const incomes = [
      { name: "Social Security", monthly: 2_480, from: 6, to: null, rises: false },
      { name: "Wages", monthly: 3_100, from: 1, to: 4, rises: false }
    ];
    expect(read(hash)?.incomes).toEqual(incomes);
    const { extras } = openingSettings(readPlanLink("", hash).query, null);
    expect(extras.incomes.filter(income => income.monthly > 0)).toEqual(incomes);
    expect(extras.tax).toBe(0);
    expect(incomes.map(income => describePay(income, null))).toEqual(["$2,480/mo of Social Security from year 6", "$3,100/mo of Wages in years 1–4"]);
  });

  it("reports amounts its sliders can't show, and accepts the ends of the sliders as they are", () => {
    expect(read("#from=bracketwise&p=14000000&s=0&y=7")?.adjusted).toEqual([
      { key: "portfolio", given: 14_000_000, used: 10_000_000, end: "max" },
      { key: "spend", given: 0, used: 100, end: "min" },
      { key: "years", given: 7, used: 10, end: "min" }
    ]);
    expect(read("#from=bracketwise&p=100000&s=50000&r=0&i=10&y=80")?.adjusted).toEqual([]);
  });

  it("treats anything that isn't a sensible number as missing", () => {
    for (const bad of ["", "abc", "%20", "1,850,000", "Infinity", "NaN"]) {
      const handoff = read(`#from=bracketwise&p=${bad}&s=6400`);
      expect(handoff?.filled).toEqual(["spend"]);
      expect(handoff?.missing).toContain("portfolio");
    }
    expect(read("#from=bracketwise&p=abc")).toBeNull();
  });

  it("says the same as the plan it opens, whatever the link holds", () => {
    for (const p of ["", "abc", "-5", "0", "99999", "1850000", "10000001", "1e13", "1e999"]) {
      const hash = `#from=bracketwise&p=${p}&s=6400`;
      const handoff = read(hash);
      const { portfolio } = settingsFromUrl(readPlanLink("", hash).query).values;
      const adjusted = handoff?.adjusted.find(item => item.key === "portfolio");
      const said = handoff?.missing.includes("portfolio") ? defaults.portfolio : adjusted?.used ?? Number(p);
      expect(portfolio).toBe(said);
    }
  });

  it("is only recognised after the # and with its marker", () => {
    expect(readHandoff(readPlanLink("?" + LINK.slice(1), ""))).toBeNull();
    expect(read("#p=1850000&s=6400")).toBeNull();
    expect(read("#from=elsewhere&p=1850000")).toBeNull();
  });
});
