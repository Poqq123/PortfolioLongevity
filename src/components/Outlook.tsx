import { useState, type CSSProperties, type ReactNode } from "react";
import { CalendarDays, CircleHelp, Coins, HeartPulse, Undo2, Wallet } from "lucide-react";
import { describeBenefits } from "../lib/couple";
import { aloneLess } from "../lib/extras";
import { formatLasts, formatSuccess, formatTargetRate } from "../lib/format";
import { compactMoney, currency, inputConfig } from "../lib/projection";
import { yearsShown, type IncomeAfter, type Outcome } from "../lib/outcome";
import type { PlanSettings } from "../lib/storage";
import { describeDuration, spendLimitNote, type OutlookSummary } from "../lib/outlook";
import { toneIcon } from "./toneIcon";

interface Props {
  summary: OutlookSummary;
  outcome: Outcome;
  plan: PlanSettings;
  paths: number;
  incomeAfter: IncomeAfter | null;
  onTry: (spend: number) => void;
  onUndo: (() => void) | null;
  onShowWays: () => void;
}

type Topic = "target" | "median" | "duration";

interface CardProps extends Props {
  /** The "?" beside a figure. */
  help: (topic: Topic, label: string) => ReactNode;
  titleId?: string;
}

function Card({ summary, outcome, plan, paths, incomeAfter, onTry, onUndo, onShowWays, help, titleId }: CardProps) {
  const { percent, endAge, reached, status, tone, horizon } = summary;
  const { successRate, successSpend, lifetime, lasts, left } = outcome;
  const { values: { years, spend }, ages, basis, scenario, flexible } = plan;
  const shown = yearsShown(plan);
  const duration = describeDuration(lasts, { years, shown, age: ages?.you ?? null });
  const partner = ages?.partner ?? null;
  const couple = partner !== null;
  const diff = successSpend - spend;
  const blocked = spendLimitNote(successSpend);
  const Icon = toneIcon[tone];

  return (
    <>
      <div className={`ridge is-${tone}`} style={{ "--mountain": `url("${import.meta.env.BASE_URL}alpine-engraving.jpg")` } as CSSProperties}>
        <div className="eyeline">
          <span>Retirement outlook</span>
          {scenario !== "steady" && <strong>{summary.scenario}</strong>}
          <strong><Icon size={17} aria-hidden="true" />{status} {plan.extras.target??90}% target</strong>
        </div>
        <div aria-live="polite" aria-atomic="true">
          <h1 id={titleId} tabIndex={-1}><em>{percent}</em> {plan.extras.reserve ? "chance of meeting both goals" : "chance your savings last"} {plan.extras.reserve && endAge===null?"over ":""}{horizon}</h1>
          <p>
            {scenario !== "steady" && <span className="sr-only">{summary.scenario}. </span>}
            {flexible ? "Starting at" : "At"} <strong>{currency(spend)} a month</strong>, {Math.round(successRate * paths).toLocaleString("en-US")} of{" "}
            {paths.toLocaleString("en-US")} simulations funded all {years} years{plan.extras.reserve ? ` and kept ${currency(plan.extras.reserve)} in today’s dollars. Spending alone was funded in ${formatTargetRate(outcome.fundingRate??successRate)} of runs` : ""}{flexible ? " with guardrails" : ""}.
            {couple && ` At the end, you’re ${endAge} and your partner is ${partner + years}.`}
          </p>
        </div>
        <div className="short-plan">
          <span>In at least {plan.extras.target??90}% of simulations, savings last {duration.lasts}.</span>{" "}
          {!reached && <button type="button" onClick={onShowWays}>See options</button>}
        </div>
        {incomeAfter && (
          <p>If savings run out then, income covers {incomeAfter.covers >= incomeAfter.spending ? "all monthly spending" :
            `${currency(incomeAfter.covers)} of ${currency(incomeAfter.spending)} in monthly spending`}.</p>
        )}
      </div>

      <dl className="stats">
        <div className="datum">
          <dt><Wallet size={17} aria-hidden="true" />{flexible ? "Starting spend" : "Spending"} at {plan.extras.target??90}% success{help("target", "About the spending target")}</dt>
          <dd>
            {successSpend > 0 ? <b>{currency(successSpend)}<small>/mo</small></b> : <b>Unavailable</b>}
            {onUndo ? (
              <button className="pick" type="button" aria-label="Undo trial and restore the previous plan" onClick={onUndo}><Undo2 size={16} aria-hidden="true" />Undo</button>
            ) : blocked ? (
              <span>{blocked}</span>
            ) : diff === 0 ? (
              <span>Current spending</span>
            ) : (
              <button className="pick" type="button" onClick={() => onTry(successSpend)}
                aria-label={`Try ${currency(Math.abs(diff))} ${diff > 0 ? "more" : "less"}, ${currency(successSpend)} a month`}>
                Try {diff > 0 ? "+" : "−"}{currency(Math.abs(diff))}
              </button>
            )}
          </dd>
        </div>
        <div className="datum">
          <dt><Coins size={17} aria-hidden="true" />Median savings {endAge === null ? "at the end" : `at age ${endAge}`}{help("median", "About the median balance")}</dt>
          <dd><b title={currency(left[basis])}>{compactMoney(left[basis], left[basis] >= 1e6 ? 2 : 0)}</b><span>in {basis === "real" ? "today’s" : "future"} dollars</span></dd>
        </div>
        <div className="datum">
          <dt>
            {lifetime === null ? <CalendarDays size={17} aria-hidden="true" /> : <HeartPulse size={17} aria-hidden="true" />}
            {lifetime === null ? `Duration in ${plan.extras.target??90}% of runs` : couple ? "Chance savings outlast both of you" : "Chance savings last for life"}
            {help("duration", "About this estimate")}
          </dt>
          <dd>
            <b>{lifetime === null ? formatLasts(lasts, shown) : formatSuccess(lifetime)}</b>
            <span>{lifetime !== null ? "using life tables" : lasts > years * 12 ? `past your ${years}-year plan` : `of ${years} years`}</span>
          </dd>
        </div>
      </dl>
    </>
  );
}

/** The same plan with the longest wording a monthly amount can give its result, unless savings are gone within a month. */
function withLongestWording({ summary, outcome: { successSpend, lifetime }, plan, ...rest }: Props): Props {
  const { values, extras } = plan;
  const spend = inputConfig("spend").max;
  return {
    ...rest,
    plan: { ...plan, values: { ...values, spend } },
    // The widest there are in the page's fonts: an 8 is wider than a 9, and “Above” than “Meets” or “Below”.
    summary: { ...summary, percent: "89.8%", status: "Above", tone: "warn", reached: false },
    outcome: {
      successSpend,
      successRate: 0.8888,
      lasts: values.years * 12 + 11,
      lifetime: lifetime === null ? null : 1,
      left: { real: 1e8, nominal: 1e8 }
    },
    incomeAfter: extras.incomes.some(({ monthly }) => monthly > 0) ? { covers: spend - 1, spending: spend } : null,
    onUndo: null
  };
}

export function Outlook(props: Props) {
  const { outcome: { lifetime }, plan: { ages } } = props;
  const couple = ages !== null && ages.partner !== null;
  const explanations: Record<Topic, string> = {
    target: `The highest starting budget the model finds that meets all goals in at least ${props.plan.extras.target??90}% of simulations. It depends on the spending rule, assumptions and stress test you choose.`,
    median: "The middle balance at the end of the plan, including simulations that ran out of savings. Half the balances are at or below this amount and half are at or above it.",
    duration: lifetime === null
      ? "This is how long the savings cover spending in the chosen share of simulations, even past the end of your plan. Add your age to see a lifetime estimate."
      : `The model combines simulated savings with life-table probabilities${couple ? " for the longer of your two lifetimes" : ""}. This estimate can extend past your selected end age.${couple
        ? ` After the first death, one of you spends ${aloneLess(props.plan.extras)}% less. ${describeBenefits(props.plan.extras) ?? ""} The ${props.plan.values.years}-year result above has you both living to the end.` : ""}`
  };
  const [open, setOpen] = useState<Topic | null>(null);
  const help = (topic: Topic, label: string) => (
    <button type="button" aria-label={label} aria-expanded={open === topic} aria-controls="outlook-help"
      onClick={() => setOpen(open === topic ? null : topic)}>
      <CircleHelp size={16} aria-hidden="true" />
    </button>
  );

  return (
    <section className="outlook" id="results" aria-labelledby="outlook-title">
      {/* The unseen copy keeps the card at one height while the monthly amount changes, so the plan below stays put. */}
      <div className="same-height">
        <div><Card {...props} help={help} titleId="outlook-title" /></div>
        <div aria-hidden="true"><Card {...withLongestWording(props)} help={help} /></div>
      </div>
      <p id="outlook-help" className="explanation" hidden={!open}>{open && explanations[open]}</p>
    </section>
  );
}
