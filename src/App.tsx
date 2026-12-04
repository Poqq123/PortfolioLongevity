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
  Wallet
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
  projectRuleComparison,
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
  const [basis, setBasis] = useState<Basis>(initialUrlState.basis ?? "real");
  const [scenario, setScenario] = useState<ScenarioKey>(initialUrlState.scenario ?? "steady");
  const [view, setView] = useState<"overview" | "annual">("overview");
  const [guide, setGuide] = useState(false);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const search = buildUrlSearch(values, basis, scenario);
    window.history.replaceState(null, "", window.location.pathname + search);
  }, [values, basis, scenario]);

  const comparison = useMemo(() => projectRuleComparison(values, scenario), [values, scenario]);
  const { custom: projection, rule4, rule3, rule4MonthlySpend, rule3MonthlySpend } = comparison;

  const baselineProjection = useMemo(
    () => (scenario === "steady" ? projection : project(values, "steady")),
    [values, scenario, projection]
  );
  const benchmarks = useMemo(() => calculateBenchmarks(values), [values]);

  const { fundedMonths, fullyFunded, rows, depletionYear, depletionMonthInYear } = projection;
  const years = Math.floor(fundedMonths / 12);
  const months = fundedMonths % 12;
  const finalCustom = rows[rows.length - 1].balance[basis];
  const finalRule4 = rule4.rows[rule4.rows.length - 1].balance[basis];
  const finalRule3 = rule3.rows[rule3.rows.length - 1].balance[basis];
  const StatusIcon = fullyFunded ? CircleCheck : CircleAlert;

  const activeScenario = scenarios.find(item => item.key === scenario) ?? scenarios[0];
  const lostMonthsVsBaseline = Math.max(0, baselineProjection.fundedMonths - fundedMonths);
  const lostYears = Math.floor(lostMonthsVsBaseline / 12);
  const lostRemMonths = lostMonthsVsBaseline % 12;

  const formatLongevity = (totalMonths: number) => {
    const yrs = Math.floor(totalMonths / 12);
    const mos = totalMonths % 12;
    if (yrs === values.years && mos === 0) return `${yrs}+ yrs (Full horizon)`;
    return `${yrs}y ${mos}m`;
  };

  const displayStats = [
    {
      label: "Custom Spend ending balance",
      sub: `${currency(values.spend)}/mo (${benchmarks.initialWithdrawalRate.toFixed(1)}%/yr) · Lasts ${formatLongevity(fundedMonths)}`,
      value: finalCustom,
      swatch: "swatch-custom"
    },
    {
      label: "Standard 4% Rule ending balance",
      sub: `${currency(Math.round(rule4MonthlySpend))}/mo (4.0%/yr) · Lasts ${formatLongevity(rule4.fundedMonths)}`,
      value: finalRule4,
      swatch: "swatch-rule4"
    },
    {
      label: "Conservative 3% Rule ending balance",
      sub: `${currency(Math.round(rule3MonthlySpend))}/mo (3.0%/yr) · Lasts ${formatLongevity(rule3.fundedMonths)}`,
      value: finalRule3,
      swatch: "swatch-rule3"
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
    const csv = rowsToCsv(rows, basis, rule4.rows, rule3.rows);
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
    setBasis("real");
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
            <p>Compare your custom monthly spending against the Standard 4% Rule and Conservative 3% Rule across market conditions.</p>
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
                    <h2 id="outlook-title"><Hourglass size={16} />Projected custom spend longevity</h2>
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
                    ? `At ${currency(values.spend)}/mo (${benchmarks.initialWithdrawalRate.toFixed(2)}%/yr), your portfolio funds all ${values.years} years and ends at ${compactMoney(finalCustom)} (${basis === "real" ? "in today’s buying power" : "in future dollars"}) — compared to ${compactMoney(finalRule4)} under the 4% Rule and ${compactMoney(finalRule3)} under the 3% Rule.`
                    : `Your custom spend runs out early. Switching to the Standard 4% Rule (${currency(Math.round(rule4MonthlySpend))}/mo) lasts ${formatLongevity(rule4.fundedMonths)}, while the Conservative 3% Rule (${currency(Math.round(rule3MonthlySpend))}/mo) lasts ${formatLongevity(rule3.fundedMonths)}.`}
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
                      {view === "overview" ? "Balance projection: Custom vs. 4% & 3% Rules" : "Yearly cash-flow & rule comparison"}
                    </h2>
                    <p className="basis-explainer">
                      {basis === "real"
                        ? "Showing Today’s Dollars (Real buying power): inflation is removed so every dollar reflects what it can buy today."
                        : "Showing Future Dollars (Nominal): unadjusted future bank statement balances inflated by rising prices."}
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
                      aria-pressed={basis === "real"}
                      onClick={() => setBasis("real")}
                      title="Show amounts in today's purchasing power after inflation"
                    >
                      Today’s dollars (Real)
                    </button>
                    <button
                      aria-pressed={basis === "nominal"}
                      onClick={() => setBasis("nominal")}
                      title="Show future unadjusted dollar amounts"
                    >
                      Future dollars (Nominal)
                    </button>
                  </div>
                </div>
              </div>

              {view === "overview" ? (
                <div className="graph-body">
                  <BalanceChart
                    rows={rows}
                    rule4Rows={rule4.rows}
                    rule3Rows={rule3.rows}
                    baselineRows={scenario === "steady" ? undefined : baselineProjection.rows}
                    basis={basis}
                    depletionYear={depletionYear}
                    depletionMonthInYear={depletionMonthInYear}
                    customMonthlySpend={values.spend}
                    rule4MonthlySpend={rule4MonthlySpend}
                    rule3MonthlySpend={rule3MonthlySpend}
                  />
                </div>
              ) : (
                <div className="table-wrap" tabIndex={0} aria-label="Scroll yearly balances, growth, withdrawals, and 4%/3% rule comparisons">
                  <table>
                    <caption className="sr-only">
                      Yearly balances and withdrawals comparing Custom Spend, Standard 4% Rule, and Conservative 3% Rule in {basis === "real" ? "today’s" : "nominal"} dollars
                    </caption>
                    <thead>
                      <tr>
                        <th>Year</th>
                        <th>Custom monthly</th>
                        <th>Custom growth</th>
                        <th>Custom withdrawn</th>
                        <th>Custom balance</th>
                        <th>4% Rule balance</th>
                        <th>3% Rule balance</th>
                      </tr>
                    </thead>
                    <tbody>
                      {rows.map((row, index) => {
                        const isDepletionRow = row.depletedMonth !== null;
                        const r4Balance = rule4.rows[index]?.balance[basis] ?? 0;
                        const r3Balance = rule3.rows[index]?.balance[basis] ?? 0;
                        return (
                          <tr key={row.year} className={isDepletionRow ? "depletion-row" : undefined}>
                            <th scope="row">
                              {row.year === 0 ? "Start" : `Year ${row.year}`}
                              {isDepletionRow && (
                                <span className="table-badge">Runs out Mo {row.depletedMonth}</span>
                              )}
                            </th>
                            <td>{currency(row.monthlySpend[basis])}/mo</td>
                            <td className={row.growth[basis] < 0 ? "neg-val" : "pos-val"}>
                              {row.year === 0 ? "—" : `${row.growth[basis] >= 0 ? "+" : ""}${currency(row.growth[basis])}`}
                            </td>
                            <td>{row.year === 0 ? "—" : currency(row.withdrawn[basis])}</td>
                            <td><strong className="col-custom">{currency(row.balance[basis])}</strong></td>
                            <td className="col-rule4">{currency(r4Balance)}</td>
                            <td className="col-rule3">{currency(r3Balance)}</td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}

              <div className="stat-row">
                {displayStats.map(({ label, sub, value, swatch }) => (
                  <div className="stat" key={label}>
                    <span className="stat-label">
                      <i className={`swatch ${swatch}`} />
                      <Wallet size={14} />
                      {label}
                    </span>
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
            Educational simulator · Click <b>Plain-English guide</b> above for simple explanations of the 4% Rule, 3% Rule, and other terms.
          </span>
        </footer>
      </main>

      {guide && <ModelGuide onClose={() => setGuide(false)} />}
    </>
  );
}
