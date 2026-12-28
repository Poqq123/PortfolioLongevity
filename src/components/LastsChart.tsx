import { capitalize, countYears, formatTargetRate, lastsUntil, outlastsAll } from "../lib/format";
import { axisLabel, axisYears, crisp, pointName, tooltipLeft, usePlotWidth, useYearPicker, yearX } from "./yearChart";

interface Props {
  target?:number;
  /** The chance savings last to the end of each year, from year 0 and on past the plan's end. */
  odds: readonly number[];
  /** The same at a lower forecast return, for a second line. */
  forecast?: readonly number[] | null;
  /** The plan's last year. */
  horizon: number;
  /** How long savings last in about 9 in 10 simulations, in months. */
  lasts: number;
  /** How old you are in year 1, or null while the plan goes by years. */
  age: number | null;
  partner: number | null;
}

const CHANCES = [0, 0.25, 0.5, 0.75, 1];

/** About how wide a label is drawn, to see where it fits. */
const labelWidth = (text: string) => text.length * 6.8;

/** The chance savings still last at each age, during the plan and past its end. */
export function LastsChart({ target=90, odds, forecast = null, horizon, lasts, age, partner }: Props) {
  const [wrap, width] = usePlotWidth();
  const last = odds.length - 1;

  const height = width < 560 ? 210 : 236;
  const left = 46;
  const right = Math.max(left + 40, width - 20);
  // Leaves room for the label on the plan's end.
  const top = 26;
  const bottom = height - 30;
  const plot = { left, right, width, last };
  const x = (year: number) => yearX(plot, year);
  const y = (chance: number) => bottom - chance * (bottom - top);
  const line = (from: number, to: number, chances = odds) =>
    chances.slice(from, to + 1).map((chance, i) => `${i ? "L" : "M"}${x(from + i).toFixed(2)},${y(chance).toFixed(2)}`).join(" ");
  const area = (from: number, to: number) => `${line(from, to)} L${x(to).toFixed(2)},${bottom} L${x(from).toFixed(2)},${bottom} Z`;

  const { picked, spoken, slider } = useYearPicker(plot, Math.min(last, Math.floor(lasts / 12)));

  // Where the line comes down to 9 in 10, unless that's past the last year.
  let mark: { x: number; y: number; label: string; over: "plan" | "past" | null } | null = null;
  if (!outlastsAll(lasts, last)) {
    const year = Math.floor(lasts / 12);
    const chance = odds[year] + (lasts / 12 - year) * (odds[year + 1] - odds[year]);
    const markX = x(lasts / 12);
    // The line only falls, so its label goes above it to the right, or else below it to the left. A narrow chart has
    // no room for all of it on either side.
    const fitsAfter = (label: string) => markX + 10 + labelWidth(label) <= width;
    const portion=target===90?"9 in 10":target+"%";
    const whole = `${portion} last ${lastsUntil(lasts, last, age)}`;
    // Below it to the left is where a forecast's line runs, so then the short label goes above, and the age is said over the chart.
    const label = fitsAfter(whole) || (!(forecast && fitsAfter(portion)) && markX - 10 - labelWidth(whole) >= left) ? whole : portion;
    // Below the line it's over the area, whose shade its outline has to match.
    const middle = markX - 10 - labelWidth(label) / 2;
    mark = { x: markX, y: y(chance), label, over: fitsAfter(label) ? null : middle < x(horizon) ? "plan" : "past" };
  }

  const endLabel = `Plan ends at ${age === null ? `year ${horizon}` : age + horizon}`;
  const endX = Math.min(width - labelWidth(endLabel) / 2, Math.max(left + labelWidth(endLabel) / 2, x(horizon)));
  const name = (year: number) => (year === 0 && age === null ? "Today" : capitalize(pointName(year, age)));
  const beside = (year: number) => (year === horizon ? "The end of your plan" : `${countYears(year - horizon)} past your plan`);
  // The line only falls, so the tooltip keeps clear of it below and to the left while it's high, then above and to the right.
  const high = picked !== null && odds[picked] >= 0.5;

  return (
    <div className="chart lasts-chart">
      <h3 className="block-title">Chance your savings still last {age === null ? "after each year" : "at each age"}</h3>
      <div ref={wrap} className="chart-plot">
        <svg
          className="chart-svg"
          width="100%"
          height={height}
          viewBox={`0 0 ${width} ${height}`}
          {...slider}
          aria-label={`Chance your savings still last, by ${age === null ? "year" : "age"}. Use the arrow keys to move between years.`}
          aria-valuetext={`${name(spoken)}: savings last this long in ${formatTargetRate(odds[spoken])} of simulations${forecast ? `, or ${formatTargetRate(forecast[spoken])} at the forecast return` : ""}${spoken > horizon ? `, ${beside(spoken)}` : ""}`}
        >
          {CHANCES.map(chance => (
            <g key={chance}>
              <line className={chance === 0 ? "axis-line" : "grid-line"} x1={left} x2={right} y1={crisp(y(chance))} y2={crisp(y(chance))} />
              <text className="tick" x={left - 8} y={y(chance) + 4} textAnchor="end">{chance * 100}%</text>
            </g>
          ))}
          {axisYears(plot, age).map(year => (
            <text key={year} className="tick" x={x(year)} y={bottom + 19} textAnchor={year === 0 ? "start" : "middle"}>
              {axisLabel(year, age)}
            </text>
          ))}

          <path className="band-area" d={area(0, horizon)} />
          {horizon < last && <path className="band-area is-past" d={area(horizon, last)} />}
          <line className="plan-end" x1={crisp(x(horizon))} x2={crisp(x(horizon))} y1={top - 5} y2={bottom} />
          <text className="plan-end-label" x={endX} y={top - 11} textAnchor="middle">{endLabel}</text>
          {mark && (
            <text className={mark.over ? `mark-label is-over-${mark.over}` : "mark-label"} x={mark.x + (mark.over ? -10 : 10)} y={mark.y + (mark.over ? 20 : -5)} textAnchor={mark.over ? "end" : "start"}>
              {mark.label}
            </text>
          )}
          {forecast && <path className="forecast-line" d={line(0, last, forecast)} />}
          <path className="series-line" d={line(0, last)} />
          {mark && <circle className="series-dot" cx={mark.x} cy={mark.y} r={4.5} />}
          {picked !== null && (
            <g>
              <line className="crosshair" x1={crisp(x(picked))} x2={crisp(x(picked))} y1={top} y2={bottom} />
              {forecast && <circle className="forecast-dot" cx={x(picked)} cy={y(forecast[picked])} r={4.5} />}
              <circle className="series-dot" cx={x(picked)} cy={y(odds[picked])} r={4.5} />
            </g>
          )}
        </svg>

        {picked !== null && (
          <div className="chart-tooltip" aria-hidden="true"
            style={{ left: tooltipLeft(plot, picked, high ? "before" : "after"), ...(high ? { bottom: height - bottom + 8 } : { top }) }}>
            <div className="tooltip-title">{name(picked)}</div>
            <div className="tooltip-row"><span>Savings still last</span><b>{formatTargetRate(odds[picked])}</b></div>
            {forecast && <div className="tooltip-row"><span>At the forecast</span><b>{formatTargetRate(forecast[picked])}</b></div>}
            {picked >= horizon && <div className="tooltip-foot">{beside(picked)}</div>}
          </div>
        )}
      </div>
      {age === null ? (
        <p className="axis-caption">Years from today. Add your age to the plan to see this by age.</p>
      ) : partner !== null && partner !== age && (
        <p className="axis-caption">By your age. Your partner is {countYears(Math.abs(partner - age))} {partner < age ? "younger" : "older"}.</p>
      )}
    </div>
  );
}
