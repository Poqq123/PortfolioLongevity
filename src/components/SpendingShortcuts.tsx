import { useMemo } from "react";
import { ArrowRight, Check } from "lucide-react";
import { currency, shortcutSpends, type Assumptions, type Benchmarks, type FirstWithdrawal, type ScenarioDefinition } from "../lib/projection";
import { hasCashFlow, type Extras } from "../lib/extras";
import { spendLimitNote } from "../lib/outlook";
import { formatTargetRate, targetVerdict } from "../lib/format";

interface Props {
  values: Assumptions;
  /** Spend limits worked out for `scenario` and the spending rule. */
  benchmarks: Benchmarks;
  /** The 90% success shortcut's spend (`SUCCESS_TARGET`), in the same simulated markets and spending rule as the results. */
  successSpend: number;
  /** The success rate at any monthly spend in those markets. */
  oddsAt: (monthlySpend: number) => number;
  /** How many simulated markets the odds come from. */
  paths: number;
  scenario: ScenarioDefinition;
  /** Whether guardrails adjust the spending. */
  flexible: boolean;
  extras: Extras;
  /** How old you are in year 1, or null while the plan goes by years. */
  age: number | null;
  onChange: (spend: number) => void;
}

/** Monthly amounts to pick from: the most that's 90% sure, the usual rules, and the steady-return limits. */
export function SpendingShortcuts({ values, benchmarks, successSpend, oddsAt, paths: pathCount, scenario, flexible, extras, age, onChange }: Props) {
  const { capitalPreservingSpend } = benchmarks;
  const hasIncome = extras.incomes.some(income => income.monthly > 0);
  const moving = hasCashFlow(extras);
  const stress = scenario.key !== "steady";

  // Exactly what the shortcuts set. Their odds are only worked out again when an amount or the markets change, and not at
  // all while the fold around them is closed.
  const { rule3, rule4, preserve, max } = shortcutSpends(benchmarks);
  const odds = useMemo(
    () => new Map([successSpend, rule3, rule4, preserve, max].map(amount => [amount, oddsAt(amount)])),
    [oddsAt, successSpend, rule3, rule4, preserve, max]
  );
  const paths = pathCount.toLocaleString("en-US");
  const budget = flexible ? "starting monthly budget" : "monthly budget";
  const withGuardrails = flexible ? ", with guardrails adjusting it each year" : "";
  const thenSpend = flexible ? "then adjusted by the guardrails" : "raised with inflation";
  const beforeTax = extras.tax > 0 ? " before tax" : "";
  const onTop = hasIncome ? " on top of income that lasts" : "";
  const ruleTitle = (percent: 3 | 4, withdrawal: FirstWithdrawal | null) =>
    withdrawal && withdrawal.year > 1
      ? `Withdraw ${percent}% a year of what your savings grow to by ${age === null ? "year" : "age"} ${(age ?? 1) + withdrawal.year - 1}, when you first draw on them. It comes on top of income that lasts, and ${flexible ? "the guardrails adjust it each year" : "rises with inflation"}.`
      : `Withdraw ${percent}% a year (${currency(Math.round(values.portfolio * (percent / 100)))}${beforeTax} in year 1)${onTop}, ${thenSpend}.`;
  const targets: { id: string; name: string; note: string; value: number; unavailable: string | null; title: string }[] = [
    {
      id: "success",
      name: `${extras.target??90}% success`,
      note: stress ? `Meets goals in ${extras.target??90}% of simulations (${scenario.shortLabel})` : `Meets goals in ${extras.target??90}% of markets`,
      value: successSpend,
      unavailable: null,
      title: stress
        ? `The highest ${budget} that meets all goals over ${values.years} years in at least ${extras.target??90}% of the ${paths} simulated markets, each opening with the ${scenario.shortLabel} scenario${withGuardrails}.`
        : `The highest ${budget} that meets all goals over ${values.years} years in at least ${extras.target??90}% of the ${paths} simulated markets${withGuardrails}.`
    },
    {
      id: "rule3",
      name: "3% rule",
      note: "Conservative, built for 40+ years",
      value: rule3,
      unavailable: null,
      title: ruleTitle(3, benchmarks.rule3Withdrawal)
    },
    {
      id: "rule4",
      name: "4% rule",
      note: "The classic 30-year guideline",
      value: rule4,
      unavailable: null,
      title: ruleTitle(4, benchmarks.rule4Withdrawal)
    },
    {
      id: "preserve",
      name: "Keep buying power",
      note: stress ? `Ends with today’s buying power (${scenario.shortLabel})` : moving ? "Ends with today’s buying power, with steady returns" : "After-inflation gains only, with steady returns",
      value: preserve,
      unavailable: capitalPreservingSpend < 1
        ? (stress ? "Out of reach in this scenario" : "Out of reach with these returns")
        : null,
      title: stress
        ? `The highest ${budget} that still ends all ${values.years} years with your starting buying power, if markets follow the ${scenario.shortLabel} scenario${withGuardrails}.`
        : moving
          ? `The highest ${budget} that still ends all ${values.years} years with your starting buying power, under steady returns${withGuardrails}.`
          : `With steady returns, spends only post-inflation gains, so your starting buying power never shrinks${withGuardrails}.`
    },
    {
      id: "max",
      name: "Max sustainable",
      note: stress ? `Lasts exactly ${values.years} years (${scenario.shortLabel})` : `Lasts exactly ${values.years} years with steady returns`,
      value: max,
      unavailable: null,
      title: stress
        ? `The highest ${budget} that lasts all ${values.years} years if markets follow the ${scenario.shortLabel} scenario${withGuardrails}.`
        : `The highest ${budget} that lasts all ${values.years} years under steady returns${withGuardrails}.`
    }
  ];

  return (
    <div>
      <h4 className="block-title">{flexible ? "Pick what to start with" : "Pick an amount"}</h4>
      <p className="field-hint targets-hint">Sets your monthly spending above.</p>
      <ul className="target-list" aria-label="Monthly amounts to choose from">
        {targets.map(target => {
          // A shortcut outside the spend range is switched off rather than quietly clamped.
          const blocked = target.unavailable ?? spendLimitNote(target.value);
          const isCurrent = blocked === null && values.spend === target.value;
          // Each shortcut's odds in the same simulated markets, so the steady-return limits can't pass for safe.
          const rate = blocked === null ? odds.get(target.value) ?? null : null;
          return (
            <li key={target.id}>
              <button
                type="button"
                className={isCurrent ? "target is-current" : "target"}
                disabled={blocked !== null}
                title={target.title}
                onClick={() => onChange(target.value)}
              >
                <span className="target-text">
                  <span className="target-name">{target.name}</span>
                  <span className="target-note">{blocked ?? target.note}</span>
                </span>
                <span className="target-figures">
                  <span className="target-amount">
                    {currency(target.value)}
                    <small>/mo</small>
                  </span>
                  {rate !== null && (
                    <span className={`target-odds tone-${targetVerdict(rate,(extras.target??90)/100).tone}`}>{formatTargetRate(rate)} success</span>
                  )}
                </span>
                {isCurrent ? <Check size={15} aria-hidden="true" /> : <ArrowRight size={15} aria-hidden="true" />}
                {isCurrent && <span className="sr-only"> (current spend)</span>}
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
