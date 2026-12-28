import { compactMoney, currency, type Basis, type YearPoint } from "../lib/projection";
import { formatSpan, formatSuccess, lastsUntil } from "../lib/format";

interface Props {
  target?:number;
  horizonYears: number;
  /** The years durations are told over, past the horizon. */
  shownYears: number;
  /** How old you are in year 1, or null while the plan goes by years. */
  age: number | null;
  basis: Basis;
  spend: number;
  /** The longest the money lasts in at least 9 in 10, 3 in 4 and half of the simulated markets, in months. */
  lasts: { most: number; many: number; half: number };
  /** The plan on one fixed path, with the same return every year. */
  steady: { fundedMonths: number; fullyFunded: boolean; rows: YearPoint[] };
  /** Whether that path opens with a stress test. */
  stressed: boolean;
  /** The deepest cut, and the share of simulated markets in which guardrails trim spending and cut it to the floor. Null when spending is fixed. */
  guardrails: { maxCut: number; trimmed: number; atFloor: number } | null;
  /** The optional parts of the plan that are on, as short phrases. */
  extras: string[];
  /** Whether spending changes partway through, so the guardrails' floor isn't one amount. */
  changesLater: boolean;
}

const allOf = new Intl.ListFormat("en-US", { type: "conjunction" });

/** What's behind the answer: less certain odds, steady markets, and what guardrails do. */
export function ResultDetails({ target=90, horizonYears, shownYears, age, basis, spend, lasts, steady, stressed, guardrails, extras, changesLater }: Props) {
  const until = (months: number) => lastsUntil(months, shownYears, age);
  const end = age === null ? `all ${horizonYears} years` : `until you’re ${age + horizonYears}`;

  let guardrailNote = "";
  if (guardrails) {
    const floor = changesLater
      ? `${guardrails.maxCut}% below what you’ve planned`
      : `${currency(Math.round(spend * (1 - guardrails.maxCut / 100)))}/mo in today’s dollars`;
    guardrailNote = guardrails.trimmed === 0
      ? "They never need to trim your spending in the simulated markets."
      : `They trim your spending in ${formatSuccess(guardrails.trimmed)} of the simulated markets` +
        (guardrails.atFloor > 0
          ? ` and cut it to the floor (${floor}) in ${formatSuccess(guardrails.atFloor)}.`
          : `, never down to the floor (${floor}).`);
  }

  return (
    <dl className="details">
      <div>
        <dt>In the simulated markets</dt>
        <dd>
          At least {target}% last <b>{until(lasts.most)}</b>, 3 in 4 last <b>{until(lasts.many)}</b> and half last <b>{until(lasts.half)}</b>.
        </dd>
      </div>
      <div>
        <dt>With the same return every year</dt>
        <dd>
          {stressed ? "After the stress test, your money" : "Your money"}{" "}
          {steady.fullyFunded
            ? <>lasts {end} and ends with <b>{compactMoney(steady.rows[steady.rows.length - 1].balance[basis])}</b> in {basis === "real" ? "today’s" : "future"} dollars.</>
            : steady.fundedMonths > 0
              ? <>runs out after <b>{formatSpan(steady.fundedMonths)}</b>{age !== null && `, when you’re ${age + Math.floor(steady.fundedMonths / 12)}`}.</>
              : "runs out right away."}{" "}
          Real markets swing, so count on the simulated ones instead.
        </dd>
      </div>
      {guardrails && (
        <div>
          <dt>Guardrails</dt>
          <dd>{guardrailNote}</dd>
        </div>
      )}
      {extras.length > 0 && (
        <div>
          <dt>What’s counted</dt>
          <dd>Besides your monthly spending: {allOf.format(extras)}.</dd>
        </div>
      )}
    </dl>
  );
}
