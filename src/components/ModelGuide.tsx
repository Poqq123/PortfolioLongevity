import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { BookOpen, Calculator, CircleQuestionMark, X } from "lucide-react";
import { formatTargetRate } from "../lib/format";
import { MIXES } from "../lib/mix";
import { SIMULATION_PATHS } from "../lib/simulation";

export type GuideTab = "glossary" | "math";

const TABS: readonly { key: GuideTab; label: string; short: string; Icon: typeof BookOpen }[] = [
  { key: "glossary", label: "Plain-English glossary", short: "Glossary", Icon: CircleQuestionMark },
  { key: "math", label: "How the math works", short: "The math", Icon: Calculator }
];

const count = (simulations: number) => simulations.toLocaleString("en-US");
const paths = count(SIMULATION_PATHS);
/** How many of them the spending target takes. */


const allOf = new Intl.ListFormat("en-US", { type: "conjunction" });
/** What's forecast for each mix. */
const forecasts = allOf.format(MIXES.map(({ stocks, forecast }) => `${forecast.toFixed(1)}% for ${stocks}% stocks`));

interface Props {
  target?:number;
  onClose: () => void;
  initialTab?: GuideTab;
  /** Gets focus back when the guide closes (normally the button that opened it). */
  returnFocusTo?: HTMLElement | null;
}

export function ModelGuide({ target=90, onClose, initialTab = "glossary", returnFocusTo }: Props) {
  const TARGET_PATHS = Math.ceil(target * SIMULATION_PATHS/100);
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
              <dt>How long your money lasts</dt>
              <dd>
                The percentage at the top counts paths that fund every month and meet the ending reserve. Each account can have its own effective withdrawal tax rate. Extra income goes to the account you choose. The line underneath gives the exact count out of {paths} simulations. The end age is your age at the end of the last year. Without an age, the result shows years. Below that is how long savings last in at least {target}% of simulations. It can be longer than your plan, because the simulations go on past its end, to age 120 or for 80 years at most. A <b>New draw</b> of markets mostly moves it by a year or less. In <b>Overview</b>, the chart under <b>How long could savings last?</b> shows the chance your savings still last at each age. Open <b>The odds in detail</b> for the duration in 3 of 4 and in half of the simulations.
              </dd>
              <dt>If markets earn less</dt>
              <dd>
                Your market return is a guess, and the answer leans on it more than on almost anything else. So the page also shows how your plan does if markets earn <b>1 point a year less</b> than you assume. If that chance is a lot lower, leave yourself some room: spend a little less, or plan on a lower return. When the forecast is exactly 1 point below yours, it shows the same thing, so this is left out.
              </dd>
              <dt>At the forecast</dt>
              <dd>
                The next decades may not pay what the last ones did. Under <b>How long could savings last?</b>, your plan’s result has a second one beside it, at the return J.P. Morgan forecast in October 2026: <b>7.0%</b> a year for 60% stocks and 40% bonds, which earned 8.3% from 1928 to 2025. On the chart it’s the dashed line. It uses the forecast for the mix whose volatility is closest to yours, and leaves your inflation as it is. Nobody can predict markets, so treat it as a second opinion, not the truth.
              </dd>
              <dt>Your age and how long you’ll live</dt>
              <dd>
                Add <b>your age</b> and the whole plan goes by it: Social Security from 67, health insurance until 65. If you change it later, everything stays at the age you planned it for. The page then also shows the <b>chance your money lasts as long as you live</b>. Most people don’t live to the end of a long horizon, so this is often higher than the success rate, which needs the money to last to the very end. With a <b>partner’s age</b>, it has to last as long as either of you lives. From the year after the first death, that chance counts only the larger of your Social Security checks, and lower spending: 20% less unless you change <b>Spending for one</b>. Enter each check as its own income with Social Security in its name. Other income, such as a pension, keeps coming. It goes by the average American’s lifespan, and people with savings tend to live longer, so lean on the success rate if you expect a long life.
              </dd>
              <dt>Monthly spending</dt>
              <dd>
                In <b>Overview</b>, type the exact monthly amount, move the slider, or use the minus and plus buttons for $100 steps. On a phone, select <b>Edit plan</b> to see the other fields. Under <b>Spending rule</b>, Fixed raises the amount with inflation each year. Guardrails can also adjust spending in response to markets. The shortcuts use the selected rule.
              </dd>
              <dt>Standard 4% rule</dt>
              <dd>
                A popular rule of thumb from the Trinity Study: withdraw <b>4%</b> of your starting portfolio in year 1 ($10,000/month on a $3M portfolio), then raise that amount with inflation each year. Historically it funded most 30-year retirements.
              </dd>
              <dt>Conservative 3% rule</dt>
              <dd>
                A safer benchmark for long retirements (40–60+ years) and early retirees. Withdraw <b>3%</b> in year 1 ($7,500/month on a $3M portfolio) and adjust for inflation, leaving more invested to compound and ride out crashes.
              </dd>
              <dt>Today’s dollars (real) vs. future dollars (nominal)</dt>
              <dd>
                <b>Today’s dollars</b> remove inflation, so every amount shows what it could buy today. <b>Future dollars</b> show the unadjusted balance on a future statement, which looks much larger decades out because prices keep rising.
              </dd>
              <dt>Max sustainable spend and keeping buying power</dt>
              <dd>
                <b>Max sustainable</b> is the monthly budget that spends your portfolio down to exactly <b>$0</b> at the end of your horizon if returns arrive steadily. <b>Keep buying power</b> spends only the after-inflation gains, so with steady returns your starting portfolio never shrinks in real terms. With a stress test on, both are worked out for it, so a rough start lowers them, and keeping buying power means ending your horizon with at least your starting buying power, even if a downturn dips below it along the way. Both follow one fixed path through the markets, so when returns swing they run out far more often. Each shortcut shows its success rate in the simulated markets. With guardrails on, every shortcut is worked out with them.
              </dd>
              <dt>Spending at {target}% success</dt>
              <dd>
                The target budget is the highest starting monthly amount the model finds that funds spending and the selected reserve in at least {count(TARGET_PATHS)} of {paths} simulations. Use <b>Try</b> to test the change and <b>Undo</b> to go back. Editing the plan, changing tests or drawing new markets clears the trial. A saved plan only changes when you explicitly replace it.
              </dd>
              <dt>Ways to reach {target}%</dt>
              <dd>
                When your plan falls short of {target}%, the page works out the <b>smallest change of each kind</b> that gets it there: spending less, starting with more savings, working longer, or cutting back after bad markets with guardrails. Working longer means wages you select carry on for more years. If you haven’t entered any, or that’s never enough, it means earning what your other income doesn’t cover from the year you’d first draw on your savings, so they’re left to grow. Pick one and it’s filled in under <b>Your plan</b>, so the whole page shows the changed plan. Pick it again to take it out. Each one is worked out by itself, so doing some of each takes less of any one.
              </dd>
              <dt>Stocks in your mix</dt>
              <dd>
                Pick a mix and its <b>market return</b> and <b>volatility</b> are filled in with what it earned from 1928 to 2025, with the stocks in the S&amp;P 500 and the rest in 10-year US Treasury bonds. More stocks have grown faster but swung harder. You can still move either slider yourself. The past is only a guide, and the future may pay less.
              </dd>
              <dt>Market model</dt>
              <dd>
                How the simulated markets are made. <b>Inflation that varies</b>, the one we recommend, draws random returns and lets inflation run above or below yours for years at a time, as much as it has since 1947. <b>Real history, reshuffled</b> strings together real years from 1928 to 2025 in random order, so crashes and inflation come the way they did, but it leans on one country that did unusually well. <b>Steady inflation</b> keeps inflation at exactly your number every year. All three keep your market return and volatility. The Steady table keeps a constant return after stress years. Plans and links from before there was a choice stay on steady inflation, so their numbers don’t change until you pick another.
              </dd>
              <dt>Checking if you’re on track</dt>
              <dd>
                Save a plan, and about once a year open <b>Saved plans</b> and pick <b>Am I on track?</b> Enter what you have today. The page shows what the plan expected by now, and how likely your money is to last <b>from here</b>, with today’s savings and spending. <b>On track</b> means your savings are in the middle half of the simulated markets for this point; above that is ahead, and below is behind. Being on track isn’t the same as being safe, so look at the success rate too. Income and costs that rise with inflation are raised by your plan’s inflation. <b>Continue from today</b> makes what’s left your new plan.
              </dd>
              <dt>Combine changes</dt>
              <dd>Choose limits for work, savings, spending and guardrail cuts. The search tries a bounded set of combinations and verifies each result against the same markets. Only wages explicitly marked for extension can be prolonged. Enter a separate wage to test new employment.</dd>
              <dt>How it would have done in the past</dt>
              <dd>Your plan starts once in every year from 1928 that leaves enough years to finish it, and goes through what US stocks, bonds and prices really did from then on, in order. The portfolio rebalances once a year, and stress tests are left out. The periods share many of the same years, so the count is a record, not odds. <b>Look at one period</b> shows a single start year by year, and lets you change the mix of stocks and bonds.</dd>
              <dt>Keeping saved plans</dt>
              <dd>
                Saved plans live only in this browser, which can clear them: Safari does after 7 days of use without a visit here. Under <b>Saved plans</b>, <b>Download</b> puts them all in one file, and <b>Restore a backup</b> adds them back here or in another browser, leaving the plans already there as they are. <b>Remind me</b> makes a yearly calendar event for one plan. Its link opens the check with that plan, even if this browser has cleared it. Anyone with the file or the link can see the plans in it.
              </dd>
              <dt>Sharing a plan</dt>
              <dd>
                <b>Share</b> copies a link that opens this plan. The plan’s numbers are in the link itself, after the <b>#</b>, a part browsers never send to the web host. Anyone you give the link to can see them. Links from before still open, but they carry the plan where the host does get it, so share a new one instead. <b>Reset</b> starts over from the page’s own numbers, and <b>Undo reset</b> brings your plan back until you change something.
              </dd>
              <dt>Comparing saved plans</dt>
              <dd>
                Open <b>Saved plans</b> to save the current settings in this browser. In <b>Compare</b>, select up to three names to see them alongside the current plan. All columns use the same draws, so a saved plan’s numbers may differ slightly from its original draw. The table below compares the current plan with the 3% and 4% rules.
              </dd>
              <dt>Annual fee</dt>
              <dd>
                What your funds and any adviser charge, as a percentage of your balance each year. It comes out of every year’s return, good or bad, so a small fee adds up: on the plan this page starts with, 1% a year lowers the {target}% success budget by about a fifth. It starts at 0%; find it under <b>Taxes and fees</b>.
              </dd>
              <dt>Income</dt>
              <dd>
                Money from outside your portfolio, such as pay from work, Social Security or a pension, in the years you choose. It pays for your spending first, so you withdraw less, and anything over your spending is invested. Income that <b>rises with inflation</b> is in today’s dollars; a fixed pension pays the same number of dollars every year, so it buys less over time. If your savings run out, the plan counts as failed even though the income carries on, and the sentence at the top says how much of your spending it still covers.
              </dd>
              <dt>Withdrawal rate</dt>
              <dd>
                What your savings pay in a year, as a percentage of what you have. It’s measured in the <b>first year you draw on them</b>. If you’re still working, that’s the year your pay stops covering your spending, and it’s a share of what your savings have grown to by then with steady returns. It counts only income that’s there for the rest of the plan: income that stops, or starts later, still lowers your withdrawals in the years you have it, but it doesn’t lower the rate. The 4% and 3% rules are measured the same way, so they set what comes <b>out of your savings</b>, on top of the income that lasts.
              </dd>
              <dt>Tax rate</dt>
              <dd>
                Pooled savings use one rate on income and withdrawals. Separate accounts each use their own withdrawal rate, and the general rate applies only to income. With a tax rate, your monthly spend and your costs are what you pay <b>after tax</b>, so more has to come out of the portfolio to cover them, and the 4% and 3% rules spend what’s left of their withdrawals after tax. It’s a stand-in for your real tax bill: it doesn’t know about brackets, Roth or other account types, or how Social Security is taxed.
              </dd>
              <dt>Regular costs</dt>
              <dd>
                What you pay every month in only some years, on top of your monthly spend: a mortgage that ends, health insurance until Medicare, or care late in life. Leave them out of your monthly spend. One that <b>rises with inflation</b> is in today’s dollars; one that doesn’t, like most mortgages, stays the same number of dollars, so it weighs less every year. Guardrails and later spending don’t change them. The withdrawal rate includes the regular costs you have in the first year you draw on your savings, and so do the 4% and 3% rules, which leaves them less to spend. Costs that start after that are added when they come.
              </dd>
              <dt>Spending changes later and one-off costs</dt>
              <dd>
                <b>Later spending</b> moves your spending up or down by a percentage from a year you choose, for the rest of the plan. <b>One-off costs</b> are paid once, at the start of their year, on top of your monthly spend. Both are in today’s dollars, so they grow with inflation until then. The 4% and 3% rules get the same changes and the same costs. With guardrails on, the deepest cut is measured from what you’ve planned for each year.
              </dd>
              <dt>Guardrails (flexible spending)</dt>
              <dd>
                With <b>Guardrails</b> on, your spending responds to the markets instead of only rising with inflation. Once a year it compares your <b>withdrawal rate</b> (a year’s spending divided by what’s left) with where it started. If the rate has climbed more than 20% above its start, spending drops 10%; if it has fallen more than 20% below, spending rises 10%. After a year in which the markets lost money, the next inflation raise is skipped. The <b>deepest cut</b> sets a floor: spending never falls further than that below where it started, in today’s dollars. The success rate then counts the markets where the money lasts with spending at or above that floor, and <b>The odds in detail</b> says how often the guardrails trim your spending and how often they cut it all the way to the floor. Being willing to cut usually lets you start higher at the same success rate.
              </dd>
              <dt>Sequence-of-returns risk (stress tests)</dt>
              <dd>
                Below the chart, choose a test to see how a difficult start affects the whole plan. Each test uses the same random draws for the years outside its fixed scenario. <b>Base plan</b> removes the stress test. <b>New draw</b> changes the random markets for every test together.
              </dd>
              <dt>Volatility, success rate and the chart</dt>
              <dd>
                <b>Volatility</b> measures how much annual returns vary. The chart shows the median balance each year, with the middle 80% of simulations shaded. If the upper edge runs off the chart, a note appears below it. Point, tap or use the arrow keys on the chart to see the full amounts. The marker identifies the first upcoming change to income, costs or spending. An income starting in year 3 begins after two full years, at age 67 if you start at 65.
              </dd>
            </dl>
          ) : (
            <dl className="guide-list">
              <dt>Monthly compounding, end-of-month withdrawals</dt>
              <dd>
                Each month the balance grows by the monthly equivalent of the annual return, <code>(1 + r)^(1/12) − 1</code>. Your spending is withdrawn at the end of each month.
              </dd>
              <dt>Three projections in the yearly table</dt>
              <dd>
                <b>Year by year</b> opens with simulated percentiles and funding odds. Steady shows your plan and the 4% and 3% spending rules. All three projections use your chosen return and inflation each year after any initial stress test. These balances can differ from the simulated median in <b>Overview</b>. Only <b>Chance it lasts</b> uses the simulations. Choose today’s or future dollars and select <b>Export CSV</b> to download the table.
              </dd>
              <dt>Annual fee</dt>
              <dd>
                Each year’s growth is multiplied by <code>1 − fee</code> before it’s split into months: <code>(1 + r) × (1 − fee) − 1</code>. That applies to every strategy, to a stress scenario’s fixed years and to every simulated market.
              </dd>
              <dt>Income</dt>
              <dd>
                Each month withdraws <code>spending − income</code>, and a negative withdrawal is added to the balance. Income steps up at the start of each year if it rises with inflation. Every simulated market gets the same income. A path’s highest sustainable spend is then the lowest, over every month, of the portfolio plus the present value of income so far, divided by the present value of $1 a month so far. The rules spend <code>(rate × portfolio ÷ 12 + L) × (1 − t)</code>, less year 1’s regular costs, where <code>L</code> is the lasting income: the least you have in any year of the plan. If year 1’s income covers that, the rules look to the first year <code>y</code> that income doesn’t cover, and spend the most whose withdrawals then, counting only income that lasts from year <code>y</code>, are 4% (or 3%) of the balance at the start of year <code>y</code> with steady returns. With <b>guardrails</b>, the withdrawal rate is spending divided by the balance <b>plus what your remaining income is worth today</b> at your market return, so planned income doesn’t trigger a raise in the year it starts.
              </dd>
              <dt>Tax rate</dt>
              <dd>
                Income arrives as <code>income × (1 − t)</code>. If that doesn’t cover the month, the portfolio pays the rest divided by <code>1 − t</code>, so the tax on the withdrawal is covered too. If it’s more than enough, what’s left is invested. With both income and tax, the per-path formula no longer applies, so success rates come from running every path and the <b>{target}% success</b> shortcut from a search, as with guardrails.
              </dd>
              <dt>Costs and later spending</dt>
              <dd>
                From its first year, a change multiplies spending by <code>1 + change</code>. A regular cost is added to every monthly withdrawal in its years, after that change and any guardrails. It steps up at the start of each year if it rises with inflation. A one-off cost, raised with inflation to the start of its year, is added to that year’s first monthly withdrawal. In the per-path formula, costs count as negative income. Guardrails subtract what the remaining costs are worth today from the balance, and use the average planned level of spending over the years left, so a cost that starts or ends, or a planned change, doesn’t set them off by itself.
              </dd>
              <dt>Annual inflation step-ups</dt>
              <dd>
                Monthly spending is constant during year 1. At the start of each later year, all three strategies raise their withdrawal by that year’s inflation rate to keep the same buying power. With guardrails on, they can skip that raise or change the spending, as described below.
              </dd>
              <dt>Counting longevity</dt>
              <dd>
                The success rate counts paths that fund every month and meet any ending reserve. A plan with {count(TARGET_PATHS - 1)} of {paths} successful paths shows {formatTargetRate((TARGET_PATHS - 1) / SIMULATION_PATHS)}, just below the {target}% spending target. The same paths then run on past the plan’s end, to age 120 or for 80 years at most, with the same income and costs. After the end, guardrails make no more changes and spending keeps its buying power. The duration in <b>at least {target}% of simulations</b> counts every fully funded month, using the exact required path count. It measures funding only. Success also requires any ending reserve in today’s dollars, adjusted for each path’s inflation. The <b>Chance it lasts</b> column and the chart of how long savings could last show how many paths still cover all spending through each year.
              </dd>
              <dt>Simulated markets: Market return is the compound (geometric) average</dt>
              <dd>
                Except with real history, each simulation draws every year’s return from a lognormal distribution, <code>ln(1 + R) ~ Normal(ln(1 + r), σ²)</code>. So <b>Market return</b> <code>r</code> is the <b>geometric</b> (compound) average, not the arithmetic one. It is the median year, and the rate a typical path compounds at: the same rate the steady projection uses. <code>σ</code> is set so that yearly returns have exactly the standard deviation you enter as <b>Volatility</b> <code>v</code>: <code>e^σ² = (1 + √(1 + 4v² ÷ (1 + r)²)) ÷ 2</code>. The simple (arithmetic) average comes out higher: about 8.7% at an 8% market return and 12% volatility. At 0% volatility with steady inflation, every simulation matches the steady projection exactly.
              </dd>
              <dt>Success rate and percentile band</dt>
              <dd>
                Each of the {paths} paths runs through the same monthly loop as the projections above. With steady inflation, prices stay on your number. The other market models are described above. A stress scenario keeps its fixed years (for example −20% and −10% in an early crash) and draws only the remaining years. The <b>success rate</b> counts paths funding the full horizon and any requested reserve. All three strategies face the same paths. The chart’s shaded area runs from the 10th to the 90th percentile balance in each year, and the line is the 50th. Every withdrawal on a path scales with the monthly spend, so each path has a highest spend it can fund to the end: the portfolio divided by the present value of spending $1 a month, raised with inflation and discounted by that path’s own returns. The <b>{target}% success</b> shortcut is the highest whole-dollar spend that at least {count(TARGET_PATHS)} of the {paths} paths can fund, and each shortcut’s success rate counts the paths that can fund it. A seeded generator (mulberry32) makes the draws repeatable. The seed is saved in the page link, so a shared link shows the same numbers.
              </dd>
              <dt>If markets earn less</dt>
              <dd>
                The plan runs again through the same {paths} paths with <code>r</code> one point lower and the same volatility. A stress scenario’s fixed years stay as they are. Guardrails go on valuing future income at the return you entered, since you wouldn’t know in advance that markets will fall short.
              </dd>
              <dt>At the forecast</dt>
              <dd>
                The same as <b>If markets earn less</b>, with <code>r</code> at the forecast for the stock and bond mix whose volatility is closest to yours: {forecasts}. They’re compound returns before inflation, from J.P. Morgan’s 2027 Long-Term Capital Market Assumptions. The ones for 60% and 100% stocks are as published, for a 60/40 portfolio and for large US companies. The others are worked out from the yearly returns since 1928, with stocks moved to the published 7.5% and bonds to 4.6%, and rebalanced every year. That gives 6.9% for 60% stocks, close to what’s published. The forecast is for 10 to 15 years, and it’s used here for every year of the plan. Your number for inflation stays, though a forecaster may expect a different one.
              </dd>
              <dt>Inflation that varies</dt>
              <dd>
                Each year’s inflation is <code>ln(1 + i) + g</code>, where <code>i</code> is your number and the gap <code>g</code> carries over: <code>g = 0.65 × last year’s g + new surprise</code>, starting from 0. The surprises are normal and sized so that the gaps settle at a standard deviation of 2.7 points. Both numbers match US consumer prices from 1947 to 2025 (Bureau of Labor Statistics). Returns are drawn separately, since from 1928 to 2025 the same year’s inflation and the return of a 60/40 mix had almost nothing to do with each other (a correlation of 0.02). Spending, costs and income that rise with inflation follow each path’s own prices, and so do its balances in today’s dollars. Guardrails expect your number from wherever prices are by then. A stress scenario’s fixed years keep their inflation too.
              </dd>
              <dt>Real history, reshuffled</dt>
              <dd>
                Each path starts in a random year from 1928 to 2025 and goes on year by year, with a 1 in 10 chance each year of jumping to another. So strings of real years last 10 on average, and 2025 is followed by 1928. A year counts by how far its log return was from the average, in standard deviations, which then replaces the random surprise in <code>ln(1 + r) + σ × surprise</code>. It uses the stock and bond mix whose volatility is closest to yours. That year’s inflation counts by how far it was from the average, added to yours.
              </dd>
              <dt>Stocks in your mix</dt>
              <dd>
                Each mix is rebalanced every year. The return is the compound average of its yearly returns and the volatility is their standard deviation, before inflation and fees, worked out from the yearly returns Aswath Damodaran keeps at NYU Stern for the S&amp;P 500 with dividends and the 10-year US Treasury bond, 1928–2025.
              </dd>
              <dt>Ways to reach {target}%</dt>
              <dd>
                Each is the smallest change with which at least {count(TARGET_PATHS)} of the same {paths} paths last: to the dollar for spending, $1,000 for savings, a whole year for work and 5 points for the deepest cut. Spending and savings are found by bisection, checked against every path. Work and cuts are tried a step at a time, up to age 75 (20 more years if you haven’t given an age) and a 50% cut. Only wages explicitly marked for extension can continue. New pay is what the portfolio would have to pay, before tax, in the first year that income doesn’t cover, and it rises with inflation.
              </dd>
              <dt>Chance it lasts as long as you live</dt>
              <dd>
                This uses the same paths, run on past the end of your plan as described under <b>Counting longevity</b>, and with a younger partner until they’re 120. If the money on a path runs out after <code>m</code> months, that path counts against the plan by <code>S(m)</code>, the chance of still being alive then. The figure is 1 minus the average of those over every path. <code>S</code> comes from Social Security’s 2023 period life table, as used in the 2026 Trustees Report. It takes the average of a man’s and a woman’s chances and spreads deaths evenly over each year. For a couple, <code>S = 1 − (1 − S₁) × (1 − S₂)</code>, as if one life said nothing about the other. Each path is then run again with only one of you left, for each stretch of 3 years the first death could come in. It counts by the chance of that, times the chance the other is still alive when the money runs out. Taxes stay at your rates, though one person often pays more. The table describes how people of every age fared in 2023, so it doesn’t count on lifespans growing.
              </dd>
              <dt>Guardrails</dt>
              <dd>
                The Guyton–Klinger decision rules (2006), with a floor added. At the start of each year from year 2, the <b>withdrawal rate</b> is that year’s monthly spending times 12 divided by the balance, compared with the starting rate. In order: (1) if last year’s market return was negative and the rate is above its start, the inflation raise is skipped; (2) a rate more than <code>1.2×</code> its start cuts spending 10%, except in the final 15 years, and a rate below <code>0.8×</code> its start raises it 10%; (3) spending never falls below <code>(1 − deepest cut) × starting spend</code> in today’s dollars. All three strategies follow the same guardrails, in the steady projection, the stress scenarios and every simulated path. Each path’s spending then depends on its own balance, so the per-path formula above no longer applies. Instead, the <b>{target}% success</b> shortcut is found by bisection over the starting spend, checked against every path, and each shortcut’s success rate comes from running every path. Because cuts start at fixed thresholds, a slightly higher starting spend occasionally fares better on a path, so the success rate can wobble by a fraction of a point as spending changes.
              </dd>
            </dl>
          )}
        </div>

        <p className="guide-note">
          This is an educational planning model, not financial or tax advice. Taxes use effective rates. Brackets and required distributions are excluded.
        </p>
      </div>
    </dialog>
  );
}
