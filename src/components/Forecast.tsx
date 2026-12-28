import { formatTargetRate } from "../lib/format";
import { closestMix, mixOf } from "../lib/mix";
import type { LowerReturns } from "../lib/outcome";
import { describeDuration } from "../lib/outlook";
import type { Assumptions } from "../lib/projection";

interface Props {
  target?:number;
  values: Pick<Assumptions, "rate" | "volatility" | "years">;
  /** The years durations are told over, past the horizon. */
  shown: number;
  /** How old you are in year 1, or null while the plan goes by years. */
  age: number | null;
  lasts: number;
  successRate: number;
  /** The same plan at the forecast return, or null when it already expects no more than that. */
  forecast: LowerReturns | null;
}

/** How long savings last at the plan's own return, and beside it at the lower one that's forecast. */
export function Forecast({ target=90, values, shown, age, lasts, successRate, forecast }: Props) {
  const { rate, volatility, years } = values;
  const mix = closestMix(volatility);
  // A plan can take its return from a mix, or have it set some other way. Then the forecast is for the closest mix.
  const isMix = mixOf(values) !== undefined;
  const planned = describeDuration(lasts, { years, shown, age });
  const like = `${mix.stocks}% stocks${isMix ? "" : `, the mix closest to your ${volatility}% volatility`}`;

  if (!forecast) {
    return (
      <>
        <p>In at least {target}% of simulations, savings last <b>{planned.lasts}</b>, {planned.beside}.</p>
        <p>
          Your {rate.toFixed(1)}% return is already {rate < mix.forecast ? "below" : "the same as"} J.P. Morgan’s 2027 forecast of{" "}
          {mix.forecast.toFixed(1)}% a year for {like}.
        </p>
      </>
    );
  }

  const results = [
    { key: "plan", name: isMix ? `${rate.toFixed(1)}%, earned since 1928` : `Your ${rate.toFixed(1)}% return`, ...planned, successRate },
    {
      key: "forecast",
      name: `${forecast.rate.toFixed(1)}%, the forecast`,
      ...describeDuration(forecast.lasts, { years, shown, age }),
      successRate: forecast.fundingRate??forecast.successRate
    }
  ];
  return (
    <>
      <p>In at least {target}% of simulations, savings last:</p>
      <dl className="returns">
        {results.map(({ key, name, lasts, beside, successRate }) => (
          <div key={key}>
            <dt><i className={`${key}-key`} aria-hidden="true" />{name}</dt>
            <dd>
              <b>{lasts}</b>
              <span>{beside}</span>
              <span>{formatTargetRate(successRate)} chance of lasting {age === null ? `${years} years` : `to age ${age + years}`}</span>
            </dd>
          </div>
        ))}
      </dl>
      <p className="returns-note">
        J.P. Morgan’s 2027 forecast comes to {forecast.rate.toFixed(1)}% a year for {like}. From 1928 to 2025 that mix earned {mix.rate.toFixed(1)}%.
        The forecast covers the next 10 to 15 years, and here it’s used for the whole plan.
      </p>
    </>
  );
}
