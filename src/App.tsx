import { useEffect, useMemo, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { BookOpen, Check, Dices, Download, Info, Link2 } from "lucide-react";
import { Fold } from "./components/Fold";
import { Inputs } from "./components/Inputs";
import { Outlook } from "./components/Outlook";
import { BalanceChart } from "./components/BalanceChart";
import { YearlyTable } from "./components/YearlyTable";
import { Comparison, type StrategyRow } from "./components/Comparison";
import { ModelGuide, type GuideTab } from "./components/ModelGuide";
import { MarketModels } from "./components/MarketModels";
import { HandoffNote } from "./components/HandoffNote";
import { PlanComparison } from "./components/PlanComparison";
import { ResultBar } from "./components/ResultBar";
import { ResultDetails } from "./components/ResultDetails";
import { SavedPlans } from "./components/SavedPlans";
import { TrackCheck } from "./components/TrackCheck";
import { Segmented } from "./components/Segmented";
import { SpendingShortcuts } from "./components/SpendingShortcuts";
import { Ways } from "./components/Ways";
import { WithdrawalRate } from "./components/WithdrawalRate";
import type { Ages } from "./lib/ages";
import { describeExtras, shiftYears, type Extras } from "./lib/extras";
import {
  buildUrlSearch,
  calculateBenchmarks,
  clampInput,
  projectRuleComparison,
  rowsToCsv,
  scenarios,
  shortcutSpends,
  type Assumptions,
  type Basis,
  type Guardrails,
  type ScenarioKey
} from "./lib/projection";
import {
  balanceBands,
  drawNormals,
  hasPathFormula,
  lastsOn,
  oddsByYear,
  randomSeed,
  runSimulation,
  searchSpendForSuccess,
  simulateMarkets,
  SIMULATION_PATHS,
  spendForSuccess,
  spendingCuts,
  SUCCESS_TARGET,
  successAt,
  sustainableSpends
} from "./lib/simulation";
import { hasPrivatePlan, readHandoff, readPlanLink } from "./lib/handoff";
import { formatLasts, formatRate, formatSpan, formatSuccess, isFullHorizon, lastsUntil, successVerdict } from "./lib/format";
import { lifetimeChance, withLowerReturns, type Outcome } from "./lib/outcome";
import {
  browserStorage,
  defaultSettings,
  loadSavedPlans,
  openingSettings,
  remembersLatest,
  sameOdds,
  samePlan,
  saveLatestPlan,
  type OddsPlan,
  type PlanSettings,
  type SavedPlan
} from "./lib/storage";
import { modelDefinition, type MarketModel } from "./lib/models";
import type { Way } from "./lib/ways";

/** The dated parts of a plan, and how old you are in its year 1. */
interface PlanAtAge {
  age: number;
  extras: Extras;
}

const basisOptions = [
  { value: "real", label: "Today’s dollars", title: "Real: inflation removed, so amounts show today’s buying power" },
  { value: "nominal", label: "Future dollars", title: "Nominal: the unadjusted balances on future statements" }
] as const;

const scenarioOptions = scenarios.map(item => ({ value: item.key, label: item.shortLabel, title: item.label }));

export default function App() {
  // This browser's storage (null when it's blocked) and the plan the page opens with: a link's if there is
  // one, else the latest plan kept in this browser, else the defaults.
  const [{ storage, opening, link }] = useState(() => {
    if (typeof window === "undefined") return { storage: null, opening: defaultSettings, link: readPlanLink("", "") };
    const storage = browserStorage();
    const link = readPlanLink(window.location.search, window.location.hash);
    return { storage, opening: openingSettings(link.query, storage), link };
  });
  // What BracketWise filled in, until the note about it is dismissed or another plan is opened.
  const [handoff, setHandoff] = useState(() => readHandoff(link));

  const [values, setValues] = useState<Assumptions>(opening.values);
  const [basis, setBasis] = useState<Basis>(opening.basis);
  const [scenario, setScenario] = useState<ScenarioKey>(opening.scenario);
  const [seed, setSeed] = useState<number>(opening.seed);
  // The deepest cut is kept while guardrails are off, so switching them back on restores it.
  const [flexible, setFlexible] = useState(opening.flexible);
  const [maxCut, setMaxCut] = useState<number>(opening.maxCut);
  const [extras, setExtras] = useState<Extras>(opening.extras);
  const [ages, setAges] = useState<Ages | null>(opening.ages);
  const [model, setModel] = useState<MarketModel>(opening.model);
  const age = ages?.you ?? null;
  // The plan from before your age last changed, with what the new age left out and the age it all runs to, so trying
  // another age and going back brings back everything. Once an income or a cost is edited, the plan starts from there.
  const [moved, setMoved] = useState<{ before: PlanAtAge; after: PlanAtAge; over: string[]; end: number } | null>(null);
  const lastMove = moved && moved.after.extras === extras && moved.after.age === age ? moved : null;
  const guardrails = useMemo<Guardrails | null>(() => (flexible ? { maxCut } : null), [flexible, maxCut]);
  const [guide, setGuide] = useState<{ tab: GuideTab; opener: HTMLElement } | null>(null);
  const [copied, setCopied] = useState(false);

  const settings = useMemo<PlanSettings>(
    () => ({ values, basis, scenario, seed, flexible, maxCut, extras, ages, model }),
    [values, basis, scenario, seed, flexible, maxCut, extras, ages, model]
  );

  // A way to 90% that's been put in the plan, which one click takes out again until anything else about the plan changes.
  const [tried, setTried] = useState<{ key: Way["key"]; before: OddsPlan; after: OddsPlan; seed: number } | null>(null);
  const trying = tried && tried.seed === seed && sameOdds(tried.after, settings) ? tried : null;

  // The plans saved in this browser, and the ones shown side by side with the plan on screen, in the order they were picked.
  const [plans, setPlans] = useState<SavedPlan[]>(() => (storage ? loadSavedPlans(storage) : []));
  const [comparedIds, setComparedIds] = useState<readonly string[]>([]);
  const compared = useMemo(
    () => comparedIds.flatMap(id => plans.find(plan => plan.id === id) ?? []),
    [comparedIds, plans]
  );
  const toggleCompared = (id: string) =>
    setComparedIds(ids => (ids.includes(id) ? ids.filter(item => item !== id) : [...ids, id]));

  // The saved plan being checked against what someone has today.
  const [checkedId, setCheckedId] = useState<string | null>(null);
  const checked = plans.find(plan => plan.id === checkedId);
  const startCheck = (id: string) => {
    // Shown before going there, so there's somewhere to go.
    flushSync(() => setCheckedId(id));
    scrollTo("track-check");
    document.getElementById("track-balance")?.focus({ preventScroll: true });
  };

  // Keep the address in step with the plan. A plan that arrived after "#" stays there, out of what the
  // browser sends to the web host, and a hand-off keeps its own link until it's changed, so reloading
  // the page brings its note back.
  useEffect(() => {
    const plan = handoff && samePlan(settings, opening)
      ? "#" + link.query
      : buildUrlSearch(values, basis, scenario, seed, guardrails, extras, ages, model).replace("?", link.isPrivate ? "#" : "?");
    const showPlan = () => window.history.replaceState(null, "", window.location.pathname + plan);
    showPlan();

    // Going to a new "#" doesn't reload the page by itself: open the plan if it carries one. A jump to
    // a place on the page replaces a private plan in the address, so put that back.
    const handleHashChange = () => {
      if (hasPrivatePlan(window.location.hash)) window.location.reload();
      else if (link.isPrivate) showPlan();
    };
    window.addEventListener("hashchange", handleHashChange);
    return () => window.removeEventListener("hashchange", handleHashChange);
  }, [values, basis, scenario, seed, guardrails, extras, ages, model, settings, opening, link, handoff]);

  // Keep the latest plan in this browser, starting from the first change: just opening a link shouldn't
  // replace the plan kept from last time.
  const changed = useRef(false);
  useEffect(() => {
    if (!storage) return;
    if (!changed.current) {
      if (samePlan(settings, opening)) return;
      changed.current = true;
    }
    // Asked afresh each time, since another tab can turn remembering off.
    if (remembersLatest(storage)) saveLatestPlan(storage, settings);
  }, [storage, opening, settings]);

  const comparison = useMemo(
    () => projectRuleComparison(values, scenario, guardrails, extras),
    [values, scenario, guardrails, extras]
  );
  const { custom: projection, rule4, rule3, rule4MonthlySpend, rule3MonthlySpend } = comparison;
  const benchmarks = useMemo(
    () => calculateBenchmarks(values, scenario, guardrails, extras),
    [values, scenario, guardrails, extras]
  );

  // Simulations, memoized in layers so a slider only redoes the steps that depend on it:
  // the draws change with the seed, the markets with returns, inflation, horizon, scenario or extras,
  // and the runs with the spending. Dragging the spend slider leaves the 4% and 3% rules alone.
  const { portfolio, spend, rate, volatility, inflation, years } = values;
  const draws = useMemo(() => drawNormals(seed), [seed]);
  const markets = useMemo(
    () => simulateMarkets(draws, { rate, volatility, inflation, years }, scenario, extras, years, model),
    [draws, rate, volatility, inflation, years, scenario, extras, model]
  );
  const planRun = useMemo(
    () => runSimulation(markets, portfolio, spend, { recordBalances: true, guardrails }),
    [markets, portfolio, spend, guardrails]
  );
  const planBands = useMemo(() => balanceBands(planRun), [planRun]);
  const planLasts = useMemo(
    () => ({ most: lastsOn(planRun, 0.9), many: lastsOn(planRun, 0.75), half: lastsOn(planRun, 0.5) }),
    [planRun]
  );
  const planOdds = useMemo(() => oddsByYear(planRun), [planRun]);
  // The same markets without the stress scenario, to say what it costs.
  const lastsUnstressed = useMemo(() => {
    if (scenario === "steady") return null;
    const unstressed = simulateMarkets(draws, { rate, volatility, inflation, years }, "steady", extras, years, model);
    return lastsOn(runSimulation(unstressed, portfolio, spend, { guardrails }), 0.9);
  }, [draws, rate, volatility, inflation, years, scenario, extras, model, portfolio, spend, guardrails]);
  const lower = useMemo(
    () => withLowerReturns({ values, scenario, extras, flexible, maxCut, model }, draws),
    [values, scenario, extras, flexible, maxCut, model, draws]
  );
  const lifetime = useMemo(
    () => ages && { odds: lifetimeChance({ values, scenario, extras, flexible, maxCut, model }, ages, draws), couple: ages.partner !== null },
    [ages, values, scenario, extras, flexible, maxCut, model, draws]
  );
  const cuts = useMemo(() => (guardrails ? spendingCuts(planRun, guardrails) : null), [planRun, guardrails]);
  const ruleRuns = useMemo(() => {
    const outcome = (monthlySpend: number) => {
      const run = runSimulation(markets, portfolio, monthlySpend, { recordBalances: true, guardrails });
      const { nominal, real } = balanceBands(run);
      return { successRate: run.successRate, lasts: lastsOn(run, 0.9), left: { nominal: nominal.p50[years], real: real.p50[years] } };
    };
    return { rule4: outcome(rule4MonthlySpend), rule3: outcome(rule3MonthlySpend) };
  }, [markets, portfolio, years, rule4MonthlySpend, rule3MonthlySpend, guardrails]);

  // With fixed spending, each path's highest sustainable spend (ascending) gives any spend's odds at once.
  // Guardrails make every path's spending depend on its own balance, and tax on top of income breaks the
  // formula too, so then the paths are run instead.
  const sustainable = useMemo(
    () => (guardrails || !hasPathFormula(markets) ? null : sustainableSpends(markets, portfolio).sort()),
    [guardrails, markets, portfolio]
  );
  const successSpend = useMemo(
    () =>
      sustainable
        ? spendForSuccess(sustainable, SUCCESS_TARGET)
        : searchSpendForSuccess(markets, portfolio, SUCCESS_TARGET, guardrails),
    [sustainable, markets, portfolio, guardrails]
  );
  // The odds beside each spend shortcut, worked out only when a shortcut's amount changes.
  const { rule3: rule3Shortcut, rule4: rule4Shortcut, preserve: preserveShortcut, max: maxShortcut } = shortcutSpends(benchmarks);
  const shortcutOdds = useMemo(() => {
    const odds = (amount: number) =>
      sustainable ? successAt(sustainable, amount) : runSimulation(markets, portfolio, amount, { guardrails }).successRate;
    const amounts = [successSpend, rule3Shortcut, rule4Shortcut, preserveShortcut, maxShortcut];
    return new Map(amounts.map(amount => [amount, odds(amount)]));
  }, [sustainable, markets, portfolio, guardrails, successSpend, rule3Shortcut, rule4Shortcut, preserveShortcut, maxShortcut]);

  const { rows } = projection;
  const activeScenario = scenarios.find(item => item.key === scenario) ?? scenarios[0];

  // Income keeps arriving after the savings are gone. When they don't last, this is what it covers in the first whole
  // year without them, of the spending planned for then.
  const { flow, priceLevel } = markets;
  const yearAfter = Math.min(Math.floor(planLasts.most / 12) + 2, years);
  const startPrice = priceLevel[(yearAfter - 1) * 12];
  const shownPrice = basis === "real" ? startPrice : 1;
  const incomeAfter = flow && planLasts.most < years * 12 && flow.income[yearAfter - 1] > 0
    ? {
        covers: (flow.income[yearAfter - 1] * flow.keeps) / shownPrice,
        spending: (spend * startPrice * flow.share[yearAfter - 1] + flow.bill[yearAfter - 1]) / shownPrice
      }
    : null;

  const outcome: Outcome = {
    lasts: planLasts.most,
    successRate: planRun.successRate,
    lifetime: lifetime && lifetime.odds,
    successSpend,
    left: { nominal: planBands.nominal.p50[years], real: planBands.real.p50[years] }
  };

  const strategies: StrategyRow[] = [
    {
      key: "custom",
      name: "Your plan",
      monthlySpend: values.spend,
      withdrawal: benchmarks.firstWithdrawal,
      endingBalance: outcome.left[basis],
      lasts: outcome.lasts,
      successRate: outcome.successRate
    },
    {
      key: "rule4",
      name: "4% rule",
      monthlySpend: rule4MonthlySpend,
      withdrawal: benchmarks.rule4Withdrawal,
      endingBalance: ruleRuns.rule4.left[basis],
      lasts: ruleRuns.rule4.lasts,
      successRate: ruleRuns.rule4.successRate
    },
    {
      key: "rule3",
      name: "3% rule",
      monthlySpend: rule3MonthlySpend,
      withdrawal: benchmarks.rule3Withdrawal,
      endingBalance: ruleRuns.rule3.left[basis],
      lasts: ruleRuns.rule3.lasts,
      successRate: ruleRuns.rule3.successRate
    }
  ];

  const handleCopyLink = async () => {
    if (typeof window === "undefined") return;
    try {
      await navigator.clipboard.writeText(window.location.href);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2200);
    } catch {
      setCopied(false);
    }
  };

  const handleDownloadCsv = () => {
    const csv = rowsToCsv(rows, basis, rule4.rows, rule3.rows, planOdds, age);
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `longview-projection-${scenario}-${basis}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  };

  const applySettings = (next: PlanSettings) => {
    setHandoff(null);
    setValues(next.values);
    setBasis(next.basis);
    setScenario(next.scenario);
    setSeed(next.seed);
    setFlexible(next.flexible);
    setMaxCut(next.maxCut);
    setExtras(next.extras);
    setAges(next.ages);
    setModel(next.model);
    setMoved(null);
  };

  // A new age leaves everything at the age it was planned for, so the plan years move instead.
  const changeAges = (next: Ages | null) => {
    setAges(next);
    if (age === null || !next || next.you === age) return;
    const before = lastMove?.before ?? { age, extras };
    const { extras: shifted, over } = shiftYears(before.extras, before.age - next.you);
    setExtras(shifted);
    // The plan runs to the same age too, or as near as the horizon can get.
    const end = moved && clampInput("years", moved.end - age) === years ? moved.end : age + years;
    setValues(current => ({ ...current, years: clampInput("years", end - next.you) }));
    setMoved({ before, after: { age: next.you, extras: shifted }, over, end });
  };

  const handleReset = () => applySettings(defaultSettings);

  const applyWay = (plan: OddsPlan) => {
    setValues(plan.values);
    setExtras(plan.extras);
    setFlexible(plan.flexible);
    setMaxCut(plan.maxCut);
  };

  const scrollTo = (id: string) => {
    const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const place = document.getElementById(id);
    place?.scrollIntoView({ behavior: reduceMotion ? "auto" : "smooth", block: "start" });
    return place;
  };

  const verdict = successVerdict(planRun.successRate);
  // What the stress test does to the answer.
  const lostMonths = lastsUnstressed === null ? 0 : Math.max(0, lastsUnstressed - planLasts.most);
  const stressCost = lostMonths > 0
    ? `It cuts how long your money lasts from ${formatLasts(lastsUnstressed ?? 0, years)} to ${formatSpan(planLasts.most)}.`
    : isFullHorizon(planLasts.most, years) ? "Your money lasts all the same." : "";

  return (
    <>
      <header className="app-header">
        <div className="header-inner">
          <a className="brand" href="#main" aria-label="Longview, portfolio longevity simulator">
            <img src={import.meta.env.BASE_URL + "favicon.svg"} alt="" width="30" height="30" />
            <span>Longview</span>
          </a>
          <h1 className="tagline">Portfolio longevity simulator</h1>
          <div className="header-actions">
            <button type="button" className="btn btn-ghost" onClick={event => setGuide({ tab: "glossary", opener: event.currentTarget })} aria-label="Open the plain-English guide">
              <BookOpen size={16} aria-hidden="true" />
              <span className="btn-label">Guide</span>
            </button>
            <SavedPlans
              storage={storage}
              plans={plans}
              onPlansChange={setPlans}
              current={settings}
              onOpen={applySettings}
              compared={compared}
              onCompare={toggleCompared}
              onShowComparison={() => scrollTo("plan-comparison")?.focus({ preventScroll: true })}
              onCheck={startCheck}
            />
            <button type="button" className="btn btn-outline" onClick={handleCopyLink} title="Copy a link to this exact scenario">
              {copied ? <Check size={16} aria-hidden="true" /> : <Link2 size={16} aria-hidden="true" />}
              <span className="btn-label">{copied ? "Link copied" : "Share"}</span>
            </button>
            <span className="sr-only" aria-live="polite">{copied ? "Link copied to clipboard" : ""}</span>
          </div>
        </div>
      </header>

      <main id="main" className="workspace">
        {handoff && <HandoffNote handoff={handoff} onDismiss={() => setHandoff(null)} />}

        <div className="layout">
          <div className="answer" id="results">
            <Outlook
              outcome={outcome}
              spend={spend}
              horizonYears={years}
              age={age}
              couple={lifetime?.couple ?? false}
              basis={basis}
              scenario={activeScenario}
              flexible={flexible}
              incomeAfter={incomeAfter}
              paths={SIMULATION_PATHS}
              onShowWays={verdict.tone === "good" ? null : () => scrollTo("ways")}
            />

            {checked && (
              <TrackCheck
                key={`${checked.id}-${checked.savedAt}`}
                plan={checked}
                current={settings}
                onOpen={applySettings}
                onClose={() => setCheckedId(null)}
              />
            )}

            {compared.length > 0 && (
              <PlanComparison
                current={settings}
                outcome={outcome}
                saved={compared}
                draws={draws}
                basis={basis}
                paths={SIMULATION_PATHS}
                onRemove={toggleCompared}
              />
            )}
          </div>

          <Inputs
            values={values}
            flexible={flexible}
            maxCut={maxCut}
            extras={extras}
            ages={ages}
            over={lastMove?.over ?? []}
            onExtrasChange={setExtras}
            onAgesChange={changeAges}
            onFlexibleChange={setFlexible}
            onMaxCutChange={setMaxCut}
            onChange={(key, value) => setValues(current => ({ ...current, [key]: value }))}
            onReset={handleReset}
            models={<MarketModels plan={settings} draws={draws} onChange={setModel} />}
            shortcuts={
              <SpendingShortcuts
                values={values}
                benchmarks={benchmarks}
                successSpend={successSpend}
                odds={shortcutOdds}
                paths={SIMULATION_PATHS}
                scenario={activeScenario}
                flexible={flexible}
                extras={extras}
                age={age}
                onChange={next => setValues(current => ({ ...current, spend: next }))}
              />
            }
          />

          <div className="results">
            <section className="card chart-card" aria-labelledby="projection-title">
              <div className="card-head">
                <div>
                  <h2 id="projection-title">Your savings over time</h2>
                  <p className="card-sub">The shaded area holds 8 of 10 simulated markets.</p>
                </div>
                <Segmented className="segmented-basis" label="Show amounts in" value={basis} onChange={setBasis} options={basisOptions} />
              </div>
              <div className="stress">
                <span className="stress-label" id="stress-caption">Stress test</span>
                <Segmented className="segmented-scenario" labelledBy="stress-caption" value={scenario} onChange={setScenario} options={scenarioOptions} />
              </div>
              {scenario !== "steady" && (
                <p className="scenario-note">
                  <Info size={15} aria-hidden="true" />
                  <span><b>{activeScenario.label}.</b> {activeScenario.summary} {stressCost}</span>
                </p>
              )}
              <BalanceChart band={planBands[basis]} odds={planOdds} lasts={planLasts.most} basis={basis} age={age} />
              <div className="chart-foot">
                <span>
                  {SIMULATION_PATHS.toLocaleString("en-US")} simulated markets · {volatility.toFixed(1)}% volatility{modelDefinition(model).caption && ` · ${modelDefinition(model).caption}`}
                </span>
                <button type="button" className="btn btn-outline btn-sm" onClick={() => setSeed(randomSeed())} title={`Simulate ${SIMULATION_PATHS.toLocaleString("en-US")} new random markets`}>
                  <Dices size={14} aria-hidden="true" />
                  New draw
                </button>
              </div>
            </section>

            <Ways
              plan={trying ? trying.before : settings}
              fallsShort={trying !== null || verdict.tone !== "good"}
              draws={draws}
              trying={trying && trying.key}
              onTry={(key, after) => {
                setTried({ key, before: trying ? trying.before : settings, after, seed });
                applyWay(after);
              }}
              onUndo={() => trying && applyWay(trying.before)}
            />

            <section className="card folds" aria-label="More about your plan">
              <Fold title="Compare with the 4% and 3% rules" summary={`${formatSuccess(ruleRuns.rule4.successRate)} and ${formatSuccess(ruleRuns.rule3.successRate)} success`}>
                <Comparison rows={strategies} horizonYears={years} age={age} basis={basis} guardrails={guardrails} />
              </Fold>
              <Fold title="Withdrawal rate" summary={`${formatRate(benchmarks.initialWithdrawalRate)} a year`}>
                <WithdrawalRate
                  values={values}
                  benchmarks={benchmarks}
                  successRate={planRun.successRate}
                  scenario={activeScenario}
                  flexible={flexible}
                  extras={extras}
                  age={age}
                />
              </Fold>
              {lower && (
                <Fold title="If markets earn less" summary={`${formatSuccess(lower.successRate)} success`}>
                  <p className="more-text">
                    At {lower.rate.toFixed(1)}% a year instead of {(lower.rate + lower.points).toFixed(1)}%, the chance your money lasts{" "}
                    {age === null ? `all ${years} years` : `until you’re ${age + years}`} is <b>{formatSuccess(lower.successRate)}</b>, and in 9 of 10 of
                    those markets it lasts {lastsUntil(lower.lasts, years, age)}. If that’s a lot worse, leave yourself some room: spend a little less, or plan on a lower return.
                  </p>
                </Fold>
              )}
              <Fold title="The odds in detail" summary={`Half last ${lastsUntil(planLasts.half, years, age)}`}>
                <ResultDetails
                  horizonYears={years}
                  age={age}
                  basis={basis}
                  spend={spend}
                  lasts={planLasts}
                  steady={projection}
                  stressed={scenario !== "steady"}
                  guardrails={guardrails && cuts ? { maxCut: guardrails.maxCut, ...cuts } : null}
                  extras={describeExtras(extras, age)}
                  changesLater={extras.change !== null}
                />
              </Fold>
              <Fold title="Year by year" summary="Table">
                <div className="table-head">
                  <p className="more-text">
                    With the same return every year{scenario !== "steady" && " after the stress test"}, so these balances differ from the chart’s typical line. The chance it lasts
                    comes from the simulated markets. In {basis === "real" ? "today’s" : "future"} dollars.
                  </p>
                  <button type="button" className="btn btn-outline btn-sm" onClick={handleDownloadCsv}>
                    <Download size={14} aria-hidden="true" />
                    Export CSV
                  </button>
                </div>
                <YearlyTable rows={rows} rule4Rows={rule4.rows} rule3Rows={rule3.rows} odds={planOdds} basis={basis} age={age} />
              </Fold>
            </section>
          </div>
        </div>

        <ResultBar successRate={planRun.successRate} lasts={planLasts.most} horizonYears={years} age={age} answerId="outlook-title" onShowAnswer={() => scrollTo("results")} />

        <footer className="app-footer">
          <p>Educational model, not financial or tax advice. Taxes are one overall rate you set, not brackets or account types.</p>
          <button type="button" className="link-btn" onClick={event => setGuide({ tab: "math", opener: event.currentTarget })}>
            How the math works
          </button>
        </footer>
      </main>

      {guide && <ModelGuide initialTab={guide.tab} returnFocusTo={guide.opener} onClose={() => setGuide(null)} />}
    </>
  );
}
