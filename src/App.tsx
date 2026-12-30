import { lazy,Suspense,useCallback, useEffect, useMemo, useReducer, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { BookOpen, CalendarDays, Check, Columns2, Download, LayoutDashboard, Link2 } from "lucide-react";
import { editPlan } from "./lib/editor";
import {SimulatedTable} from "./components/SimulatedTable";
import {annualCsv,annualLabel} from "./lib/annual";
import {makeReport} from "./lib/report";
import {Optimizer} from "./components/Optimizer";
import {History,Failures} from "./components/History";
import {HISTORY_START,HISTORY_END} from "./lib/history";
import {closestMix} from "./lib/mix";
import { describeOutlook, firstChartEvent,chartEvents } from "./lib/outlook";
import { StressTests } from "./components/StressTests";
import { Fold } from "./components/Fold";
import { Inputs } from "./components/Inputs";
import { useNotices } from "./components/notices";
import { Outlook } from "./components/Outlook";
import { BalanceChart } from "./components/BalanceChart";
import { Forecast } from "./components/Forecast";
import { LastsChart } from "./components/LastsChart";
import { YearlyTable } from "./components/YearlyTable";
import { Comparison, type StrategyRow } from "./components/Comparison";
import { ModelGuide, type GuideTab } from "./components/ModelGuide";
import { MarketModels } from "./components/MarketModels";
import { HandoffNote } from "./components/HandoffNote";
import { PlanComparison } from "./components/PlanComparison";
import { ResultBar } from "./components/ResultBar";
import { ResultDetails } from "./components/ResultDetails";
import { SavedPlans } from "./components/SavedPlans";
import { TextSize } from "./components/TextSize";
import { TrackCheck } from "./components/TrackCheck";
import { Segmented } from "./components/Segmented";
import { SpendingShortcuts } from "./components/SpendingShortcuts";
import { Ways } from "./components/Ways";
import { WithdrawalRate } from "./components/WithdrawalRate";
import { showAddress } from "./lib/address";
import { arrive } from "./lib/arrive";
import { downloadFile } from "./lib/download";
import { readReminder } from "./lib/reminder";
import type { Ages } from "./lib/ages";
import { lifetimeFor } from "./lib/couple";
import { describeExtras, shiftYears, type Extras } from "./lib/extras";
import {
  calculateBenchmarks,
  clampInput,
  projectRuleComparison,
  rowsToCsv,
  scenarios,
  type Basis,
  type Guardrails
} from "./lib/projection";
import {
  balanceBand,
  drawNormals,
  hasPathFormula,
  lastsOn,
  medianLeft,
  oddsByYear,
  randomSeed,
  runSimulation,
  searchSpendForSuccess,
  simulateMarkets,
  SIMULATION_PATHS,
  spendForSuccess,
  spendingCuts,

  successAt,
  successRateOf,
  sustainableSpends
} from "./lib/simulation";
import { hasPrivatePlan, readHandoff, readPlanLink } from "./lib/handoff";
import { formatRate, formatSuccess, formatTargetRate, lastsUntil } from "./lib/format";
import { incomeAfterSavings, marketsAsForecast, marketsEarningLess, MAX_COMPARED, withLowerReturns, yearsCovered, yearsShown, type Outcome } from "./lib/outcome";
import {
  browserStorage,
  defaultSettings,
  loadSavedPlans,
  openingSettings,
  remembersLatest,
  samePlan,
  saveLatestPlan,
  settingsToPrivateUrl,
  type PlanSettings,
  type SavedPlan
} from "./lib/storage";

/** The dated parts of a plan, and how old you are in its year 1. */
interface PlanAtAge {
  age: number;
  extras: Extras;
}

const basisOptions = [
  { value: "real", label: "Today’s dollars", title: "Real: inflation removed, so amounts show today’s buying power" },
  { value: "nominal", label: "Future dollars", title: "Nominal: the unadjusted balances on future statements" }
] as const;

const views = [
  { label: "Overview", Icon: LayoutDashboard },
  { label: "Compare", Icon: Columns2 },
  { label: "Year by year", Icon: CalendarDays }
] as const;
type View = typeof views[number]["label"];

const scrollTo = (id: string, atOnce = false) => {
  const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const place = document.getElementById(id);
  place?.scrollIntoView({ behavior: atOnce || reduceMotion ? "auto" : "smooth", block: "start" });
  return place;
};

/** Goes to the yearly check, ready for what someone has today. */
const goToCheck = (atOnce = false) => {
  scrollTo("track-check", atOnce);
  document.getElementById("track-balance")?.focus({ preventScroll: true });
};

export default function App() {
  // This browser's storage (null when it's blocked) and the plan the page opens with: a link's if there is
  // one, else the latest plan kept in this browser, else the defaults. A yearly reminder's link brings back the plan to
  // check, or opens the one saved here if it's still kept, since that can be newer.
  const [{ storage, opening, link, reminded }] = useState(() => {
    if (typeof window === "undefined") return { storage: null, opening: defaultSettings, link: readPlanLink("", ""), reminded: null };
    const storage = browserStorage();
    const link = readPlanLink(window.location.search, window.location.hash);
    const carried = readReminder(link);
    const reminded = (carried && storage && loadSavedPlans(storage).find(plan => plan.id === carried.id)) ?? carried;
    return { storage, opening: reminded?.settings ?? openingSettings(link.query, storage), link, reminded };
  });
  // What BracketWise filled in, until the note about it is dismissed or another plan is opened.
  const [handoff, setHandoff] = useState(() => readHandoff(link));

  const [view, setView] = useState<View>("Overview");
  const plansButton = useRef<HTMLButtonElement>(null);
  const [{ settings, trial, replaced }, dispatch] = useReducer(editPlan, { settings: opening, trial: null, replaced: null });
  const { values, scenario, basis, seed, flexible, maxCut, extras, ages, model } = settings;
  const setBasis = (basis: Basis) => dispatch({ type: "basis", basis });
  const trySpending = (amount: number) => dispatch({ type: "spend", amount });
  const undo = () => dispatch({ type: "undo" });
  const tryingWay = trial?.way ? trial : null;
  const age = ages?.you ?? null;
  // The plan from before your age last changed, with what the new age left out and the age it all runs to, so trying
  // another age and going back brings back everything. Once an income or a cost is edited, the plan starts from there.
  const [moved, setMoved] = useState<{ before: PlanAtAge; after: PlanAtAge; over: string[]; end: number } | null>(null);
  const lastMove = moved && moved.after.extras === extras && moved.after.age === age ? moved : null;
  // Why boxes in the plan don't show what was typed into them, until another plan is opened.
  const notices = useNotices();
  const guardrails = useMemo<Guardrails | null>(() => (flexible ? { maxCut } : null), [flexible, maxCut]);
  const [guide, setGuide] = useState<{ tab: GuideTab; opener: HTMLElement } | null>(null);
  const [copied, setCopied] = useState(false);

  // The plans saved in this browser, and the ones shown side by side with the plan on screen, in the order they were picked.
  const [sync,setSync]=useState(false);
  const [plans, setPlans] = useState<SavedPlan[]>(() => (storage ? loadSavedPlans(storage) : []));
  const [comparedIds, setComparedIds] = useState<readonly string[]>([]);
  const compared = useMemo(
    () => comparedIds.flatMap(id => plans.find(plan => plan.id === id) ?? []),
    [comparedIds, plans]
  );
  const toggleCompared = (id: string) =>
    setComparedIds(ids => {
      const active = ids.filter(item => plans.some(plan => plan.id === item));
      if (active.includes(id)) return active.filter(item => item !== id);
      return active.length >= MAX_COMPARED ? active : [...active, id];
    });

  // The saved plan being checked against what someone has today.
  const [checkedId, setCheckedId] = useState<string | null>(reminded?.id ?? null);
  const checked = plans.find(plan => plan.id === checkedId) ?? (reminded?.id === checkedId ? reminded : null);
  const startCheck = (id: string) => {
    // Shown before going there, so there's somewhere to go.
    flushSync(() => {
      setView("Overview");
      setCheckedId(id);
    });
    goToCheck();
  };
  // A reminder's link goes straight to the check.
  useEffect(() => (reminded ? arrive(() => goToCheck(true)) : undefined), [reminded]);

  // The plan's own link, for the address and for sharing. The plan goes after "#", out of what the browser sends to the
  // web host, also when it arrived in an older link that didn't. A hand-off keeps its own link until it's changed, so
  // reloading the page brings its note back.
  const planLink = handoff && samePlan(settings, opening)
    ? "#" + link.query
    : settingsToPrivateUrl(settings);

  // A reminder's link stays in the address until its check is closed or the plan is changed, so reloading the page brings
  // the check back. Share leaves the check out.
  const address = reminded && checkedId === reminded.id && samePlan(settings, opening) ? "#" + link.query : planLink;

  // Keep the address in step with the plan.
  useEffect(() => {
    const showPlan = () => showAddress(window.location.pathname + address);
    showPlan();

    // Going to a new "#" doesn't reload the page by itself: open the plan if it carries one. A jump to
    // a place on the page replaces the plan in the address, so put that back.
    const handleHashChange = () => {
      if (hasPrivatePlan(window.location.hash)) window.location.reload();
      else showPlan();
    };
    window.addEventListener("hashchange", handleHashChange);
    return () => window.removeEventListener("hashchange", handleHashChange);
  }, [address]);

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
  // They run past the plan's end, so one run shows how the plan comes out and how long the money really lasts.
  const { portfolio, spend, rate, volatility, inflation, years } = values;
  const target=(extras.target??90)/100;
  const covered = yearsCovered(settings);
  const shown = yearsShown(settings);
  const draws = useMemo(() => drawNormals(seed), [seed]);
  const markets = useMemo(
    () => simulateMarkets(draws, { rate, volatility, inflation, years: covered }, scenario, extras, years, model),
    [draws, rate, volatility, inflation, covered, years, scenario, extras, model]
  );
  const planRun = useMemo(
    () => runSimulation(markets, portfolio, spend, { recordBalances: true, guardrails }),
    [markets, portfolio, spend, guardrails]
  );
  const planBand = useMemo(() => balanceBand(planRun, basis), [planRun, basis]);
  const planLeft = useMemo(() => medianLeft(planRun), [planRun]);
  const planLasts = useMemo(
    () => ({ most: lastsOn(planRun, target), many: lastsOn(planRun, 0.75), half: lastsOn(planRun, 0.5) }),
    [planRun,target]
  );
  const planOdds = useMemo(() => oddsByYear(planRun), [planRun]);
  const lowerMarkets = useMemo(
    () => marketsEarningLess(markets, { rate, volatility }, { scenario, extras, model }, draws),
    [markets, rate, volatility, scenario, extras, model, draws]
  );
  const lower = useMemo(
    () => lowerMarkets && withLowerReturns(lowerMarkets, { portfolio, spend }, guardrails),
    [lowerMarkets, portfolio, spend, guardrails]
  );
  const forecastMarkets = useMemo(
    () => marketsAsForecast(markets, { rate, volatility }, { scenario, extras, model }, draws),
    [markets, rate, volatility, scenario, extras, model, draws]
  );
  const forecast = useMemo(
    () => forecastMarkets && withLowerReturns(forecastMarkets, { portfolio, spend }, guardrails),
    [forecastMarkets, portfolio, spend, guardrails]
  );
  const lifetime = useMemo(
    () => lifetimeFor({ values: { portfolio, spend, rate }, extras, ages }, markets, planRun, guardrails),
    [portfolio, spend, rate, extras, ages, markets, planRun, guardrails]
  );
  const cuts = useMemo(() => (guardrails ? spendingCuts(planRun, guardrails) : null), [planRun, guardrails]);
  // Only Compare shows how the 4% and 3% rules come out, so they wait until it's open.
  const comparing = view === "Compare";
  const ruleRuns = useMemo(() => {
    if (!comparing) return null;
    const outcome = (monthlySpend: number) => {
      const run = runSimulation(markets, portfolio, monthlySpend, { recordBalances: true, guardrails });
      return { successRate: run.successRate, lasts: lastsOn(run, target), left: medianLeft(run) };
    };
    return { rule4: outcome(rule4MonthlySpend), rule3: outcome(rule3MonthlySpend) };
  }, [target, comparing, markets, portfolio, rule4MonthlySpend, rule3MonthlySpend, guardrails]);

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
        ? spendForSuccess(sustainable, target)
        : searchSpendForSuccess(markets, portfolio, target, guardrails),
    [target,sustainable, markets, portfolio, guardrails]
  );
  /** The success rate at any other spend, for the shortcuts to show beside theirs. */
  const oddsAt = useCallback(
    (amount: number) => (sustainable ? successAt(sustainable, amount) : successRateOf(markets, portfolio, amount, guardrails)),
    [sustainable, markets, portfolio, guardrails]
  );

  const { rows } = projection;
  const activeScenario = scenarios.find(item => item.key === scenario) ?? scenarios[0];

  const incomeAfter = incomeAfterSavings(settings, markets, planLasts.most, basis);

  const outcome: Outcome = {
    fundingRate:planRun.fundingRate,
    lasts: planLasts.most,
    successRate: planRun.successRate,
    lifetime,
    successSpend,
    left: planLeft
  };

  const strategies: StrategyRow[] = ruleRuns === null ? [] : [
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
      // Not read from the address, which can be a moment behind the plan.
      await navigator.clipboard.writeText(window.location.origin + window.location.pathname + planLink);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2200);
    } catch {
      setCopied(false);
    }
  };

  const [steady,setSteady]=useState(false);
  const [history,setHistory]=useState<{stocks:number;start:number}|null>(null);
  const stocks=history?.stocks??closestMix(volatility).stocks;
  const start=Math.min(history?.start??HISTORY_START,HISTORY_END-years+1);
  const annual=annualLabel(settings,steady);
  const [reportState,setReportState]=useState<"idle"|"busy"|"error">("idle");
  async function report(){
    setReportState("busy");
    try{
      const data=await makeReport({settings,outcome,band:planBand,rows,odds:planOdds,run:planRun,draws,compared,history:{stocks,start},date:new Date().toLocaleDateString("en-US"),name:plans.find(p=>samePlan(settings,p.settings))?.name});
      downloadFile("longview-report.pdf",new Uint8Array(data),"application/pdf");
      setReportState("idle");
    }catch{setReportState("error")}
  }
  const handleDownloadCsv = () => {
    const csv=annualCsv(annual,planBand,planOdds,age,steady?rowsToCsv(rows, basis, rule4.rows, rule3.rows, planOdds, age):undefined);
    downloadFile(`longview-${steady?"steady":"simulated"}-${scenario}-${basis}.csv`, csv, "text/csv");
  };

  const applySettings = (next: PlanSettings) => {
    setHandoff(null);
    dispatch({ type: "open", settings: next });
    setMoved(null);
    notices.clearNotices();
  };

  // A new age leaves everything at the age it was planned for, so the plan years move instead.
  const changeAges = (next: Ages | null) => {
    if (age === null || !next || next.you === age) {
      dispatch({ type: "edit", patch: { ages: next } });
      return;
    }
    const before = lastMove?.before ?? { age, extras };
    const { extras: shifted, over } = shiftYears(before.extras, before.age - next.you);
    // The plan runs to the same age too, or as near as the horizon can get.
    const end = moved && clampInput("years", moved.end - age) === years ? moved.end : age + years;
    dispatch({ type: "edit", patch: { ages: next, extras: shifted, values: { years: clampInput("years", end - next.you) } } });
    setMoved({ before, after: { age: next.you, extras: shifted }, over, end });
  };

  // A reset puts away what else belongs to the plan, so undoing it brings that back too.
  const [putAway, setPutAway] = useState<{ handoff: typeof handoff; moved: typeof moved } | null>(null);
  const handleReset = () => {
    setPutAway({ handoff, moved });
    setHandoff(null);
    setMoved(null);
    notices.clearNotices();
    dispatch({ type: "reset" });
  };
  const undoReset = () => {
    setHandoff(putAway?.handoff ?? null);
    setMoved(putAway?.moved ?? null);
    setPutAway(null);
    notices.clearNotices();
    dispatch({ type: "undoReset" });
  };

  const summary = describeOutlook(planRun.successRate, years, age, scenario, target);
  const selectView = (next: View, focusId?: string) => {
    flushSync(() => setView(next));
    if (focusId) scrollTo(focusId)?.focus({ preventScroll: true });
    else window.scrollTo({ top: 0 });
  };
  const basisPicker = (
    <Segmented className="segmented-basis" label="Show amounts in" value={basis} onChange={setBasis} options={basisOptions} />
  );

  return (
    <>
      <header className="app-header">
        <div className="header-inner">
          <button type="button" className="brand" onClick={() => selectView("Overview")} aria-label="Longview, portfolio longevity simulator">
            <img src={import.meta.env.BASE_URL + "favicon.svg"} alt="" width="34" height="34" />
            Longview
          </button>
          <nav aria-label="Plan views">
            {views.map(({ label, Icon }) => (
              <button key={label} type="button" aria-current={view === label ? "page" : undefined} onClick={() => selectView(label)}>
                <Icon size={17} aria-hidden="true" />{label}
                {label === "Compare" && compared.length > 0 && <span className="compare-count">{compared.length}</span>}
              </button>
            ))}
          </nav>
          <div className="header-actions">
            <TextSize storage={storage} />
            <button type="button" className="btn btn-ghost" onClick={event => setGuide({ tab: "glossary", opener: event.currentTarget })} aria-label="Open the plain-English guide">
              <BookOpen size={18} aria-hidden="true" />
              <span className="btn-label">Guide</span>
            </button>
            <button type="button" className="btn btn-outline" onClick={handleCopyLink} title="Copy a link to this exact scenario">
              {copied ? <Check size={16} aria-hidden="true" /> : <Link2 size={16} aria-hidden="true" />}
              <span className="btn-label">{copied ? "Link copied" : "Share"}</span>
            </button>
            <span className="sr-only" aria-live="polite">{copied ? "Link copied to clipboard" : ""}</span>
            <SavedPlans
              toggleRef={plansButton}
              storage={storage}
              plans={plans}
              onPlansChange={setPlans}
              current={settings}
              onOpen={applySettings}
              compared={compared}
              onCompare={toggleCompared}
              onShowComparison={() => selectView("Compare", "plan-comparison-title")}
              onSync={cloudEnabled?()=>setSync(true):undefined}
              onCheck={startCheck}
            />
          </div>
        </div>
      </header>

      <main id="main" className="workspace">
        {handoff && <HandoffNote handoff={handoff} onDismiss={() => setHandoff(null)} />}

        <Outlook
          plan={settings}
          outcome={outcome}
          summary={summary}
          incomeAfter={incomeAfter}
          paths={planRun.paths}
          onTry={trySpending}
          onUndo={trial ? undo : null}
          onShowWays={() => selectView("Overview", "ways")}
        />

        <div hidden={view !== "Overview"}>
          {checked && (
            <TrackCheck
              key={`${checked.id}-${checked.savedAt}`}
              plan={checked}
              current={settings}
              onOpen={applySettings}
              onClose={() => setCheckedId(null)}
            />
          )}

          <div className="layout">
            <Inputs assumption={model+" · "+activeScenario.shortLabel+" · Seed "+seed} convert={(spend,extras)=>{setHandoff(null);dispatch({type:"edit",patch:{values:{spend},extras}})}}
              values={values}
              flexible={flexible}
              maxCut={maxCut}
              extras={extras}
              ages={ages}
              over={lastMove?.over ?? []}
              notices={notices}
              onExtrasChange={extras => dispatch({ type: "edit", patch: { extras } })}
              onAgesChange={changeAges}
              onFlexibleChange={flexible => dispatch({ type: "edit", patch: { flexible } })}
              onMaxCutChange={maxCut => dispatch({ type: "edit", patch: { maxCut } })}
              onChange={(key, value) => dispatch({ type: "edit", patch: { values: { [key]: value } } })}
              onReset={handleReset}
              onUndoReset={replaced ? undoReset : null}
              models={<MarketModels plan={settings} draws={draws} onChange={model => dispatch({ type: "edit", patch: { model } })} />}
              shortcuts={
                <SpendingShortcuts
                  values={values}
                  benchmarks={benchmarks}
                  successSpend={successSpend}
                  oddsAt={oddsAt}
                  paths={SIMULATION_PATHS}
                  scenario={activeScenario}
                  flexible={flexible}
                  extras={extras}
                  age={age}
                  onChange={trySpending}
                />
              }
            />

            <div className="results">
              <section className="card chart-card" aria-labelledby="projection-title">
                <div className="chart-top">
                  <h2 id="projection-title">Savings over time</h2>
                  {basisPicker}
                </div>
                <div className="legend">
                  <span><i className="median-key" />Median balance</span>
                  <span><i className="range-key" />Middle 80% of simulations</span>
                </div>
                <BalanceChart band={planBand} odds={planOdds} basis={basis} age={age} events={chartEvents(extras,years)} event={firstChartEvent(extras, years)} />
                <StressTests
                  plan={settings}
                  draws={draws}
                  guardrails={guardrails}
                  successRate={planRun.successRate}
                  lasts={planLasts.most}
                  summary={summary}
                  onSelect={scenario => dispatch({ type: "edit", patch: { scenario } })}
                  onRedraw={() => dispatch({ type: "edit", patch: { seed: randomSeed() } })}
                />
              </section>

              <section className="card coverage">
                <h2>How long could savings last?</h2>
                <Forecast target={extras.target??90} values={values} shown={shown} age={age} lasts={planLasts.most} successRate={planRun.fundingRate??planRun.successRate} forecast={forecast} />
                <LastsChart target={extras.target??90} odds={planOdds.slice(0, shown + 1)} forecast={forecast && forecast.odds.slice(0, shown + 1)} horizon={years} lasts={planLasts.most} age={age} partner={ages?.partner ?? null} />
                {cuts && <p>Guardrails trim spending in {formatSuccess(cuts.trimmed)} of simulations, with cuts limited to {maxCut}%.</p>}
              </section>

              <Ways
                plan={tryingWay?.before ?? settings}
                fallsShort={tryingWay !== null || !summary.reached}
                draws={draws}
                trying={tryingWay?.way ?? null}
                onTry={(way, plan) => dispatch({ type: "way", way, plan })}
                onUndo={undo}
              />

              <section className="card folds" aria-label="More about your plan">
                {import.meta.env.VITE_LONGVIEW_OPTIMIZER!=="false"&&<Fold title="Combine changes" summary="Work, save or adjust spending">
                  <Optimizer key={JSON.stringify(settings)} plan={settings} rate={planRun.successRate} apply={plan=>dispatch({type:"combine",plan})}/>
                </Fold>}
                {import.meta.env.VITE_LONGVIEW_REPLAY!=="false"&&<Fold title="Historical replay" summary={start+"–"+(start+years-1)+" · "+stocks+"% stocks"}>
                  <History plan={settings} stocks={stocks} start={start} select={(stocks,start)=>setHistory({stocks,start})}/>
                </Fold>}
                <Fold title="When spending falls short" summary={Math.round((1-(planRun.fundingRate??planRun.successRate))*planRun.paths).toLocaleString("en-US")+" runs"}>
                  <Failures run={planRun} markets={markets} basis={basis}/>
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
                {/* A forecast a point below the plan's return has said the same already. */}
                {lower && lower.rate !== forecast?.rate && (
                  <Fold title="If markets earn less" summary={`${formatTargetRate(lower.successRate)} success`}>
                    <p className="more-text">
                      At {lower.rate.toFixed(1)}% a year instead of {(lower.rate + lower.points).toFixed(1)}%, the chance of meeting your goals over{" "}
                      {age === null ? `all ${years} years` : `until you’re ${age + years}`} is <b>{formatTargetRate(lower.successRate)}</b>, and in at least {extras.target??90}% of
                      those markets it lasts {lastsUntil(lower.lasts, shown, age)}.
                    </p>
                  </Fold>
                )}
                <Fold title="The odds in detail" summary={`Half last ${lastsUntil(planLasts.half, shown, age)}`}>
                  <ResultDetails target={extras.target??90}
                    horizonYears={years}
                    shownYears={shown}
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
              </section>
            </div>
          </div>
        </div>

        {view === "Compare" && (
          <div className="results">
            <section className="card compare-intro">
              <h2>Compare saved plans</h2>
              {!storage ? (
                <p>Browser storage is blocked. You can still compare spending rules below.</p>
              ) : plans.length === 0 ? (
                <button type="button" className="btn btn-outline" onClick={() => plansButton.current?.click()}>Save a plan to compare</button>
              ) : (
                <>
                  <p>Choose up to {MAX_COMPARED} plans to compare with the plan on screen.</p>
                  <div className="filters">
                    {plans.map(plan => {
                      const selected = compared.includes(plan);
                      return (
                        <button type="button" key={plan.id} aria-pressed={selected} disabled={!selected && compared.length >= MAX_COMPARED}
                          onClick={() => toggleCompared(plan.id)}>
                          {selected && <Check size={16} aria-hidden="true" />}{plan.name}
                        </button>
                      );
                    })}
                  </div>
                </>
              )}
            </section>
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
            <section className="card rule-table">
              <h2>Compare spending rules</h2>
              <Comparison target={extras.target??90} rows={strategies} horizonYears={years} shownYears={shown} age={age} basis={basis} guardrails={guardrails} />
            </section>
          </div>
        )}

        {view === "Year by year" && (
          <section className="card rule-table">
            <div className="chart-top">
              <h2>Year by year</h2>
              {basisPicker}
            </div>
            <div className="filters modes">{["Simulated","Steady"].map((name,i)=><button type="button" key={name} aria-pressed={steady===(i===1)} onClick={()=>setSteady(i===1)}>{name}</button>)}</div>
            <div className="table-head">
              <p className="more-text">{annual}. {steady?"Balances follow a fixed return after any stress years. Funding odds use the simulated markets.":"Each year shows the distribution behind the Overview chart. Funding odds exclude the ending reserve."}</p>
              <button type="button" className="btn btn-outline btn-sm" disabled={reportState==="busy"} onClick={report}>{reportState==="busy"?"Preparing…":"Download PDF"}</button>
              {reportState==="error"&&<p role="alert">Could not create the report. Retry or export CSV.</p>}
              <button type="button" className="btn btn-outline btn-sm" onClick={handleDownloadCsv}>
                <Download size={16} aria-hidden="true" />Export CSV
              </button>
            </div>
            {!steady?<SimulatedTable band={planBand} odds={planOdds} age={age}/>:<YearlyTable rows={rows} rule4Rows={rule4.rows} rule3Rows={rule3.rows} odds={planOdds} basis={basis} age={age} />}
          </section>
        )}

        <ResultBar
          summary={summary}
          onShowAnswer={() => {
            scrollTo("results");
            document.getElementById("outlook-title")?.focus({ preventScroll: true });
          }}
        />

        <footer className="app-footer">
          <p>Educational model, not financial or tax advice. Tax estimates use your effective rates. Brackets and required distributions are excluded.</p>
          <button type="button" className="link-btn" onClick={event => setGuide({ tab: "math", opener: event.currentTarget })}>
            How the math works
          </button>
        </footer>
      </main>

      {sync&&storage&&cloudEnabled&&<Suspense fallback={<p role="status">Opening cloud sync…</p>}><Cloud storage={storage} plans={plans} change={setPlans} url={cloudUrl} apiKey={publicKey} close={()=>setSync(false)}/></Suspense>}
      {guide && <ModelGuide target={extras.target??90} initialTab={guide.tab} returnFocusTo={guide.opener} onClose={() => setGuide(null)} />}
    </>
  );
}

const cloudUrl=import.meta.env.VITE_SUPABASE_URL??"";
const publicKey=import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY??"";
const cloudEnabled=import.meta.env.VITE_LONGVIEW_SYNC==="true"&&/^https:\/\/[a-z0-9-]+\.supabase\.co$/i.test(cloudUrl)&&publicKey.startsWith("sb_publishable_");
const Cloud=lazy(()=>import("./components/Cloud"));
