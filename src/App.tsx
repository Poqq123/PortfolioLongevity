import { useEffect, useMemo, useState, type CSSProperties } from "react";
import {
  Activity,
  BookOpen,
  ChartNoAxesCombined,
  CircleCheck,
  CircleAlert,
  Download,
  Hourglass,
  Info,
  Link2,
  Check,
  RotateCcw,
  ShieldAlert,
  Table2,
  TrendingUp,
  Wallet,
  BanknoteArrowDown
} from "lucide-react";
import { Inputs } from "./components/Inputs";
import { BalanceChart } from "./components/BalanceChart";
import { ModelGuide } from "./components/ModelGuide";
import {
  buildUrlSearch,
  calculateBenchmarks,
  compactMoney,
  currency,
  defaults,
  parseUrlState,
  project,
  rowsToCsv,
  scenarios,
  type Assumptions,
  type Basis,
  type ScenarioKey
} from "./lib/projection";

const views = [
  { key: "overview", label: "Simulator", icon: Activity },
  { key: "annual", label: "Yearly breakdown", icon: Table2 }
] as const;

export default function App() {
  const initialUrlState = useMemo(
    () => (typeof window !== "undefined" ? parseUrlState(window.location.search) : { values: defaults }),
    []
  );

  const [values, setValues] = useState<Assumptions>(initialUrlState.values);
  const [basis, setBasis] = useState<Basis>(initialUrlState.basis ?? "nominal");
  const [scenario, setScenario] = useState<ScenarioKey>(initialUrlState.scenario ?? "steady");
  const [view, setView] = useState<"overview" | "annual">("overview");
  const [guide, setGuide] = useState(false);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const search = buildUrlSearch(values, basis, scenario);
    window.history.replaceState(null, "", window.location.pathname + search);
  }, [values, basis, scenario]);

  const projection = useMemo(() => project(values, scenario), [values, scenario]);
  const baselineProjection = useMemo(
    () => (scenario === "steady" ? projection : project(values, "steady")),
    [values, scenario, projection]
  );
  const benchmarks = useMemo(() => calculateBenchmarks(values), [values]);

  const { fundedMonths, fullyFunded, rows, total, totalGrowth, depletionYear, depletionMonthInYear } = projection;
  const years = Math.floor(fundedMonths / 12);
  const months = fundedMonths % 12;
  const final = rows[rows.length - 1].balance[basis];
  const StatusIcon = fullyFunded ? CircleCheck : CircleAlert;

  const activeScenario = scenarios.find(item => item.key === scenario) ?? scenarios[0];
  const lostMonthsVsBaseline = Math.max(0, baselineProjection.fundedMonths - fundedMonths);
  const lostYears = Math.floor(lostMonthsVsBaseline / 12);
  const lostRemMonths = lostMonthsVsBaseline % 12;

  const displayStats = [
    {
      label: "Ending balance",
      sub: basis === "real" ? "In today’s buying power" : "In future face-value dollars",
      value: final,
      icon: Wallet
    },
    {
      label: "Total withdrawals",
      sub: "Cumulative spending paid out",
      value: total[basis],
      icon: BanknoteArrowDown
    },
    {
      label: "Total investment growth",
      sub: "Net market earnings generated",
      value: totalGrowth[basis],
      icon: TrendingUp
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
    const csv = rowsToCsv(rows, basis);
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `longview-projection-${scenario}-${basis}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  };

  const handleReset = () => {
    setValues(defaults);
    setScenario("steady");
    setBasis("nominal");
  };

  return (
    <>
      <header className="topbar">
        <div className="topbar-inner">
          <a
            className="brand"
            href="#main"
            onClick={() => setView("overview")}
            aria-label="Longview simulator"
          >
            <img src={import.meta.env.BASE_URL + "favicon.svg"} alt="" width="37" height="37" />
            <span>Longview</span>
          </a>
          <nav className="main-nav" aria-label="Simulator views">
            {views.map(({ key, label, icon: Icon }) => (
              <button
                key={key}
                aria-current={view === key ? "page" : undefined}
                onClick={() => setView(key)}
              >
                <Icon size={16} />
                {label}
              </button>
            ))}
          </nav>
          <button className="guide-btn" onClick={() => setGuide(true)}>
            <BookOpen size={17} />
            <span>Plain-English guide</span>
          </button>
        </div>
      </header>

      <main id="main" className="workspace">
        <div className="page-heading">
          <div>
            <h1>Portfolio Longevity Simulator</h1>
            <p>Explore how monthly spending, market returns, inflation, and early market downturns shape the life of your portfolio.</p>
          </div>
          <div className="heading-actions">
            <button className="reset-btn" onClick={handleCopyLink} title="Copy a shareable link to this exact scenario">
              {copied ? <Check size={15} /> : <Link2 size={15} />}
              {copied ? "Copied link" : "Share scenario"}
            </button>
            <button className="reset-btn" onClick={handleReset}>
              <RotateCcw size={15} />
              Reset inputs
            </button>
          </div>
        </div>

        <div className="workspace-grid">
          <Inputs
            values={values}
            benchmarks={benchmarks}
            onChange={(key, value) => setValues(current => ({ ...current, [key]: value }))}
          />

          <div className="results">
            <section
              className="outlook"
              aria-labelledby="outlook-title"
              style={{ "--outlook-bg": `url("${import.meta.env.BASE_URL}alpine-engraving.jpg")` } as CSSProperties}
            >
              <div className="outlook-contents">
                <div className="outlook-top">
                  <div>
                    <h2 id="outlook-title"><Hourglass size={16} />Projected portfolio longevity</h2>
                    <div className="longevity" aria-live="polite" aria-atomic="true">
                      {years > 0 && <><b>{years}</b><span>{years === 1 ? "year" : "years"}</span></>}
                      {(months > 0 || years === 0) && <><b>{months}</b><span>{months === 1 ? "month" : "months"}</span></>}
                    </div>
                  </div>

                  <div className="outlook-badges">
                    <div className={"outlook-status" + (fullyFunded ? "" : " shortfall")}>
                      <StatusIcon size={15} />
                      {fullyFunded
                        ? `Full ${values.years}-year horizon funded`
                        : `Runs out in Year ${depletionYear ?? years}${depletionMonthInYear ? `, Month ${depletionMonthInYear}` : ""}`}
                    </div>
                    {scenario !== "steady" && lostMonthsVsBaseline > 0 && (
                      <div className="outlook-impact">
                        <ShieldAlert size={14} />
                        Early shock shortens longevity by{" "}
                        {lostYears > 0 ? `${lostYears} yr${lostYears > 1 ? "s" : ""} ` : ""}
                        {lostRemMonths > 0 ? `${lostRemMonths} mo` : ""}
                      </div>
                    )}
                  </div>
                </div>

                <p className="outlook-plain">
                  {fullyFunded
                    ? `Your portfolio covers all ${values.years} years of inflation-adjusted spending and leaves ${compactMoney(final)} (${basis === "real" ? "in today’s buying power" : "in future dollars"}).`
                    : `To last the full ${values.years} years under steady returns, reduce initial monthly spending by ${currency(Math.max(0, Math.round(values.spend - benchmarks.maxSustainableSpend)))} to ${currency(Math.round(benchmarks.maxSustainableSpend))}/mo.`}
                </p>
              </div>
            </section>

            <section className="card scenario-bar" aria-label="Market stress test scenarios">
              <div className="scenario-header">
                <span className="scenario-label">
                  <ShieldAlert size={16} />
                  <strong>Market stress test</strong>
                  <span className="scenario-tag">Sequence-of-returns risk</span>
                </span>
                <div className="scenario-pills" role="group" aria-label="Choose market scenario">
                  {scenarios.map(item => (
                    <button
                      key={item.key}
                      type="button"
                      aria-pressed={scenario === item.key}
                      onClick={() => setScenario(item.key)}
                    >
                      {item.shortLabel}
                    </button>
                  ))}
                </div>
              </div>
              <p className="scenario-explainer">
                <Info size={14} />
                <span><b>{activeScenario.label}:</b> {activeScenario.summary}</span>
              </p>
            </section>

            <section className="card projection-card" aria-labelledby="projection-title">
              <div className="chart-heading">
                <div className="chart-title">
                  <span className="icon-tile">
                    {view === "overview" ? <ChartNoAxesCombined size={19} /> : <Table2 size={18} />}
                  </span>
                  <div>
                    <h2 id="projection-title">
                      {view === "overview" ? "Balance projection" : "Yearly cash-flow breakdown"}
                    </h2>
                    <p className="basis-explainer">
                      {basis === "real"
                        ? "Showing Today’s Buying Power (Real): inflation is stripped out so every dollar reflects what it could buy today."
                        : "Showing Future Dollars (Nominal): actual future bank balances before discounting for rising prices."}
                    </p>
                  </div>
                </div>

                <div className="chart-controls">
                  {view === "annual" && (
                    <button type="button" className="csv-btn" onClick={handleDownloadCsv}>
                      <Download size={14} />
                      Export CSV
                    </button>
                  )}
                  <div className="basis-switch" role="group" aria-label="Dollar basis">
                    <button
                      aria-pressed={basis === "nominal"}
                      onClick={() => setBasis("nominal")}
                      title="Show future unadjusted dollar amounts"
                    >
                      Future dollars (Nominal)
                    </button>
                    <button
                      aria-pressed={basis === "real"}
                      onClick={() => setBasis("real")}
                      title="Show amounts in today's purchasing power after inflation"
                    >
                      Today’s buying power (Real)
                    </button>
                  </div>
                </div>
              </div>

              {view === "overview" ? (
                <div className="graph-body">
                  <div className="legend">
                    <span><i className="key-line" />{scenario === "steady" ? "Portfolio balance" : activeScenario.shortLabel}</span>
                    {scenario !== "steady" && (
                      <span><i className="key-baseline" />Steady returns baseline</span>
                    )}
                    <span><i className="key-dash" />Starting portfolio ({compactMoney(values.portfolio)})</span>
                    {depletionYear !== null && (
                      <span><i className="key-dot" />Depletion point (Year {depletionYear})</span>
                    )}
                  </div>
                  <BalanceChart
                    rows={rows}
                    baselineRows={scenario === "steady" ? undefined : baselineProjection.rows}
                    basis={basis}
                    depletionYear={depletionYear}
                    depletionMonthInYear={depletionMonthInYear}
                  />
                </div>
              ) : (
                <div className="table-wrap" tabIndex={0} aria-label="Scroll yearly balances, growth, and withdrawals">
                  <table>
                    <caption className="sr-only">
                      Yearly starting balances, monthly spend, investment growth, withdrawals, and ending balances in {basis === "real" ? "today’s" : "nominal"} dollars
                    </caption>
                    <thead>
                      <tr>
                        <th>Year</th>
                        <th>Starting balance</th>
                        <th>Monthly spend</th>
                        <th>Investment growth</th>
                        <th>Annual withdrawn</th>
                        <th>Ending balance</th>
                      </tr>
                    </thead>
                    <tbody>
                      {rows.map(row => {
                        const isDepletionRow = row.depletedMonth !== null;
                        return (
                          <tr key={row.year} className={isDepletionRow ? "depletion-row" : undefined}>
                            <th scope="row">
                              {row.year === 0 ? "Start" : `Year ${row.year}`}
                              {isDepletionRow && (
                                <span className="table-badge">Runs out Mo {row.depletedMonth}</span>
                              )}
                            </th>
                            <td>{currency(row.startBalance[basis])}</td>
                            <td>{currency(row.monthlySpend[basis])}/mo</td>
                            <td className={row.growth[basis] < 0 ? "neg-val" : "pos-val"}>
                              {row.year === 0 ? "—" : `${row.growth[basis] >= 0 ? "+" : ""}${currency(row.growth[basis])}`}
                            </td>
                            <td>{row.year === 0 ? "—" : currency(row.withdrawn[basis])}</td>
                            <td><strong>{currency(row.balance[basis])}</strong></td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}

              <div className="stat-row">
                {displayStats.map(({ label, sub, value, icon: Icon }) => (
                  <div className="stat" key={label}>
                    <span className="stat-label"><Icon size={15} />{label}</span>
                    <strong title={currency(value)}>{compactMoney(value)}</strong>
                    <span className="stat-sub">{sub}</span>
                  </div>
                ))}
              </div>
            </section>
          </div>
        </div>

        <footer>
          <span className="footer-mark" aria-hidden="true" />
          <span>
            Educational simulator · Click <b>Plain-English guide</b> above for simple explanations of financial terms.
          </span>
        </footer>
      </main>

      {guide && <ModelGuide onClose={() => setGuide(false)} />}
    </>
  );
}
