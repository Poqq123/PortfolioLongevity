import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { BookOpen, Calculator, CircleQuestionMark, X } from "lucide-react";

export type GuideTab = "glossary" | "math";

const TABS: readonly { key: GuideTab; label: string; short: string; Icon: typeof BookOpen }[] = [
  { key: "glossary", label: "Plain-English glossary", short: "Glossary", Icon: CircleQuestionMark },
  { key: "math", label: "How the math works", short: "The math", Icon: Calculator }
];

interface Props {
  onClose: () => void;
  initialTab?: GuideTab;
  /** Gets focus back when the guide closes (normally the button that opened it). */
  returnFocusTo?: HTMLElement | null;
}

export function ModelGuide({ onClose, initialTab = "glossary", returnFocusTo }: Props) {
  const ref = useRef<HTMLDialogElement>(null);
  const tabRefs = useRef<Record<GuideTab, HTMLButtonElement | null>>({ glossary: null, math: null });
  const [tab, setTab] = useState<GuideTab>(initialTab);

  useEffect(() => {
    const dialog = ref.current;
    dialog?.showModal();
    return () => {
      dialog?.close();
      // The dialog unmounts while still open, so the browser can't restore focus on its own.
      returnFocusTo?.focus();
    };
  }, [returnFocusTo]);

  const onTabKey = (event: KeyboardEvent<HTMLButtonElement>) => {
    if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
    event.preventDefault();
    const next = tab === "glossary" ? "math" : "glossary";
    setTab(next);
    tabRefs.current[next]?.focus();
  };

  return (
    <dialog
      ref={ref}
      className="guide-dialog"
      aria-labelledby="guide-title"
      onCancel={onClose}
      onClick={event => {
        if (event.target === ref.current) onClose();
      }}
    >
      <div className="guide-inner">
        <div className="guide-head">
          <span className="icon-tile"><BookOpen size={18} aria-hidden="true" /></span>
          <div>
            <h2 id="guide-title">Plain-English guide</h2>
            <p className="guide-sub">What each term means and how the simulator does its math.</p>
          </div>
          <button type="button" className="icon-btn" aria-label="Close the guide" onClick={onClose}>
            <X size={18} aria-hidden="true" />
          </button>
        </div>

        <div className="segmented guide-tabs" role="tablist" aria-label="Guide sections">
          {TABS.map(({ key, label, short, Icon }) => (
            <button
              key={key}
              ref={element => {
                tabRefs.current[key] = element;
              }}
              id={`guide-tab-${key}`}
              type="button"
              role="tab"
              aria-selected={tab === key}
              aria-controls="guide-panel"
              tabIndex={tab === key ? 0 : -1}
              onClick={() => setTab(key)}
              onKeyDown={onTabKey}
            >
              <Icon size={15} aria-hidden="true" />
              <span className="tab-full">{label}</span>
              <span className="tab-short">{short}</span>
            </button>
          ))}
        </div>

        <div id="guide-panel" role="tabpanel" aria-labelledby={`guide-tab-${tab}`}>
          {tab === "glossary" ? (
            <dl className="guide-list">
              <dt><i className="key key-custom" aria-hidden="true" />Your plan (blue line)</dt>
              <dd>
                Your own monthly spending from the inputs. It stays fixed through year 1, then rises with inflation every year so your lifestyle keeps the same buying power.
              </dd>
              <dt><i className="key key-rule4" aria-hidden="true" />Standard 4% rule (teal line)</dt>
              <dd>
                A popular rule of thumb from the Trinity Study: withdraw <b>4%</b> of your starting portfolio in year 1 ($10,000/month on a $3M portfolio), then raise that amount with inflation each year. Historically it funded most 30-year retirements.
              </dd>
              <dt><i className="key key-rule3" aria-hidden="true" />Conservative 3% rule (gold line)</dt>
              <dd>
                A safer benchmark for long retirements (40–60+ years) and early retirees. Withdraw <b>3%</b> in year 1 ($7,500/month on a $3M portfolio) and adjust for inflation, leaving more invested to compound and ride out crashes.
              </dd>
              <dt>Today’s dollars (real) vs. future dollars (nominal)</dt>
              <dd>
                <b>Today’s dollars</b> remove inflation, so every amount shows what it could buy today. <b>Future dollars</b> show the unadjusted balance on a future statement, which looks much larger decades out because prices keep rising.
              </dd>
              <dt>Max sustainable spend and keeping buying power</dt>
              <dd>
                <b>Max sustainable</b> is the monthly budget that spends your portfolio down to exactly <b>$0</b> at the end of your horizon if returns arrive steadily. <b>Keep buying power</b> spends only the after-inflation gains, so with steady returns your starting portfolio never shrinks in real terms. With a market scenario selected, both are worked out for that scenario, so a rough start lowers them, and keeping buying power means ending your horizon with at least your starting buying power, even if a downturn dips below it along the way. Both follow one fixed path through the markets, so when returns swing they run out far more often. Each shortcut shows its success rate in the simulated markets.
              </dd>
              <dt>90% success</dt>
              <dd>
                The highest monthly budget that lasts your whole horizon in at least <b>9 of every 10</b> simulated markets. It allows for good and bad years, so it usually sits well below max sustainable, and it shifts a little with each <b>New draw</b>.
              </dd>
              <dt>Sequence-of-returns risk (market scenarios)</dt>
              <dd>
                Even if markets average 8% a year over the long run, a crash in <b>years 1–2</b> hurts far more than one later on. Selling while prices are down permanently reduces the shares left to recover.
              </dd>
              <dt><i className="key key-band" aria-hidden="true" />Volatility, success rate and the shaded band</dt>
              <dd>
                Real markets don’t return the same amount every year. <b>Volatility</b> is how far yearly returns typically swing from the average. The simulator replays your plan through <b>1,000 random markets</b> with that volatility. The <b>success rate</b> is the share of them in which the money lasts your whole horizon. The badge at the top of your results reads <b>low risk</b> at 90% or more, <b>some risk</b> at 75–89% and <b>high risk</b> below 75%. On the chart, the shaded band covers the middle 80% of those balances each year, and the dotted line is the median. When the luckiest markets push the top of the band past the chart, it’s cut off so the lines stay readable; point at the chart to see the full range. Use <b>New draw</b> to try a different set of random markets.
              </dd>
            </dl>
          ) : (
            <dl className="guide-list">
              <dt>Monthly compounding, end-of-month withdrawals</dt>
              <dd>
                Each month the balance grows by the monthly equivalent of the annual return, <code>(1 + r)^(1/12) − 1</code>. Your spending is withdrawn at the end of each month.
              </dd>
              <dt>Three projections side by side</dt>
              <dd>
                The simulator runs three monthly cash-flow projections with the same return, inflation and market scenario: <b>your plan</b>, the <b>4% rule</b> (<code>0.04 × portfolio ÷ 12</code> in year 1) and the <b>3% rule</b> (<code>0.03 × portfolio ÷ 12</code> in year 1).
              </dd>
              <dt>Annual inflation step-ups</dt>
              <dd>
                Monthly spending is constant during year 1. At the start of each later year, all three strategies raise their withdrawal by that year’s inflation rate to keep the same buying power.
              </dd>
              <dt>Counting longevity</dt>
              <dd>
                Longevity counts the months in which your full withdrawal is covered. When the balance can no longer cover a month, the simulator pays out what’s left and marks that year and month as the point the money runs out.
              </dd>
              <dt>Simulated markets: Market return is the compound (geometric) average</dt>
              <dd>
                Each simulation draws every year’s return from a lognormal distribution, <code>ln(1 + R) ~ Normal(ln(1 + r), σ²)</code>. So <b>Market return</b> <code>r</code> is the <b>geometric</b> (compound) average, not the arithmetic one. It is the median year, and the rate a typical path compounds at: the same rate the steady projection uses. <code>σ</code> is set so that yearly returns have exactly the standard deviation you enter as <b>Volatility</b> <code>v</code>: <code>e^σ² = (1 + √(1 + 4v² ÷ (1 + r)²)) ÷ 2</code>. The simple (arithmetic) average comes out higher: about 8.7% at an 8% market return and 12% volatility. At 0% volatility, every simulation matches the steady projection exactly.
              </dd>
              <dt>Success rate and percentile band</dt>
              <dd>
                Each of the 1,000 paths runs through the same monthly loop as the projections above. Inflation stays at your input. A stress scenario keeps its fixed years (for example −20% and −10% in an early crash) and draws only the remaining years. The <b>success rate</b> counts the paths that fund every month of the horizon. All three strategies face the same paths. The band shows the 10th and 90th percentile balance in each year, and the dotted line shows the 50th. Every withdrawal on a path scales with the monthly spend, so each path has a highest spend it can fund to the end: the portfolio divided by the present value of spending $1 a month, raised with inflation and discounted by that path’s own returns. The <b>90% success</b> shortcut is the highest whole-dollar spend that at least 900 of the 1,000 paths can fund, and each shortcut’s success rate counts the paths that can fund it. A seeded generator (mulberry32) makes the draws repeatable. The seed is saved in the page link, so a shared link shows the same numbers.
              </dd>
            </dl>
          )}
        </div>

        <p className="guide-note">
          This is an educational planning model, not financial advice. It leaves out taxes, advisory fees and other income such as Social Security or pensions.
        </p>
      </div>
    </dialog>
  );
}
