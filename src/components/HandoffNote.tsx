import { ArrowRightLeft, TriangleAlert, X } from "lucide-react";
import { describePay } from "../lib/extras";
import type { Handoff } from "../lib/handoff";
import { currency, defaults, formatInput, inputConfig, type InputKey } from "../lib/projection";

interface Props {
  handoff: Handoff;
  onDismiss: () => void;
}

const allOf = new Intl.ListFormat("en-US", { type: "conjunction" });
const noneOf = new Intl.ListFormat("en-US", { type: "disjunction" });

const inputName = (key: InputKey) => inputConfig(key).label.toLowerCase();

/** An amount as the link gave it, which may be off its slider: "-$500", "1 year". */
function formatGiven(key: InputKey, value: number): string {
  if (key === "portfolio" || key === "spend") return currency(value);
  if (key === "years") return `${value} ${value === 1 ? "year" : "years"}`;
  return `${value}%`;
}

/** Says what a hand-off from BracketWise filled in, what it had to change, and what its spending amount means. */
export function HandoffNote({ handoff: { filled, missing, adjusted, incomes, ages }, onDismiss }: Props) {
  const age = ages?.you ?? null;
  return (
    <section className="card handoff" aria-labelledby="handoff-title">
      <ArrowRightLeft size={18} aria-hidden="true" />
      <div className="handoff-text">
        <h2 id="handoff-title">Filled in from BracketWise</h2>
        <p>
          Your {allOf.format(filled.map(inputName))} came from your BracketWise plan.
          {missing.length > 0 && (
            <> It didn’t include {noneOf.format(missing.map(key => `${inputName(key)} (starting at ${formatInput(key, defaults[key])})`))}.</>
          )}
        </p>
        {ages && (
          <p>
            {ages.partner === null
              ? `Your age came along too: year 1 is when you’re ${ages.you}.`
              : `Your ages came along too: year 1 is when you’re ${ages.you} and your partner is ${ages.partner}. Wherever this page says when something happens, the age is yours.`}
          </p>
        )}
        {adjusted.map(({ key, given, used, end }) => (
          <p key={key} className="handoff-adjusted">
            <TriangleAlert size={14} aria-hidden="true" />
            <span>
              {inputConfig(key).label} was {formatGiven(key, given)} in BracketWise. The {end === "max" ? "most" : "least"} this
              page can show is {formatInput(key, used)}, so results use that instead.
            </span>
          </p>
        ))}
        {filled.includes("spend") && incomes.length > 0 && (
          <p>
            Your income came along: {allOf.format(incomes.map(income => describePay(income, age)))}. These amounts are what you keep after
            tax, and monthly spend already includes your other taxes, so leave the tax rate at 0%. Any other income in
            your BracketWise plan is already taken off monthly spend.
          </p>
        )}
        {filled.includes("spend") && incomes.length === 0 && (
          <p>
            Monthly spend is what leaves your savings in year 1. Taxes are already added and the income you have then is
            already taken off, so don’t enter either one again under <b>Income</b> or <b>Costs, taxes and fees</b>. Income that
            starts later, such as Social Security, isn’t counted yet: add what you’d keep of it after tax, with the{" "}
            {age === null ? "year" : "age"} it starts.
          </p>
        )}
      </div>
      <button type="button" className="icon-btn" aria-label="Dismiss the BracketWise note" onClick={onDismiss}>
        <X size={16} aria-hidden="true" />
      </button>
    </section>
  );
}
