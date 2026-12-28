import { useId,useState } from "react";
import { compactMoney, currency, type Basis } from "../lib/projection";
import { capitalize, formatTargetRate } from "../lib/format";
import type { ChartEvent } from "../lib/outlook";
import type { BalanceBand } from "../lib/simulation";
import { axisLabel, axisYears, crisp, pointName, tooltipLeft, usePlotWidth, useYearPicker, yearX } from "./yearChart";

/** Round y-axis steps (1, 1.2, 1.5, 2, 2.5 … × 10ⁿ) giving about five gridlines. */
function valueTicks(maximum: number) {
  const safeMax = Math.max(maximum, 1);
  const raw = safeMax / 5;
  const magnitude = 10 ** Math.floor(Math.log10(raw));
  const step = ([1, 1.2, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10].find(n => n >= raw / magnitude) ?? 10) * magnitude;
  return Array.from({ length: Math.ceil(safeMax / step) + 1 }, (_, i) => i * step);
}

/** Moves labels apart, top to bottom, keeping them inside the plot. They arrive in that order. */
function spread(wanted: number[], gap: number, bottom: number) {
  const placed = [...wanted];
  for (let i = 1; i < placed.length; i++) placed[i] = Math.max(placed[i], placed[i - 1] + gap);
  for (let i = placed.length - 1, limit = bottom; i >= 0; i--, limit = placed[i + 1] - gap) placed[i] = Math.min(placed[i], limit);
  return placed;
}

const balanceLabel = (amount: number) => compactMoney(amount, amount < 1_000_000 ? 0 : 2);
/** How far above the typical line the axis goes before the luckiest markets are cut off, so that line stays readable. */
const HEADROOM = 3;

/** The simulated markets the chart shows, from best to worst. */
const MARKETS = [
  { key: "p90", name: "90th percentile" },
  { key: "p50", name: "Median" },
  { key: "p10", name: "10th percentile" }
] as const;

interface Props {
  /** Simulated 10th, 50th and 90th percentile balances at the end of each year, from year 0. */
  band: BalanceBand;
  /** The chance your money lasts to the end of each year, from year 0. */
  odds: readonly number[];
  events?:ChartEvent[];
  event: ChartEvent | null;
  basis: Basis;
  /** How old you are in year 1, or null while the plan goes by years. */
  age: number | null;
}

/** The savings over time in the simulated markets: a line for the typical one, and a range around it for 8 in 10. */
export function BalanceChart({ band, odds, event: milestone, events=[], basis, age }: Props) {
  const [full,setFull]=useState(false);
  const [wrap, width] = usePlotWidth();
  const descriptionId = useId();
  const clipId = "plot-clip-" + useId().replace(/[^a-zA-Z0-9_-]/g, "");

  const last = band.p50.length - 1;
  const ticks = valueTicks(Math.max(1, full?Math.max(...band.p90):Math.min(Math.max(...band.p90), HEADROOM * Math.max(...band.p50))));
  const topTick = ticks[ticks.length - 1] || 1;

  const compact = width < 560;
  const height = compact ? 228 : 269;
  const left = Math.max(compact ? 46 : 54, 9 * Math.max(...ticks.map(v => compactMoney(v, 1).length)) + 10);
  const right = Math.max(left + 40, width - (compact ? 18 : 135));
  const top = 14;
  const bottom = height - 36;
  const plot = { left, right, width, last };
  const x = (year: number) => yearX(plot, year);
  const y = (value: number) => bottom - (value / topTick) * (bottom - top);
  const line = (series: number[]) => series.map((value, year) => `${year ? "L" : "M"}${x(year).toFixed(2)},${y(value).toFixed(2)}`).join(" ");
  const area = `${line(band.p90)} ${band.p10.map((value, year) => `L${x(year).toFixed(2)},${y(value).toFixed(2)}`).reverse().join(" ")} Z`;

  const { picked, spoken, slider } = useYearPicker(plot, last);

  const labelled = spread(MARKETS.map(({ key }) => Math.max(top, y(band[key][last]))), 44, bottom - 8);
  const ends = MARKETS.map(({ key, name }, i) => ({ key, name, value: band[key][last], y: labelled[i], cut: band[key][last] > topTick }));

  const clipped = band.p90.some(value => value > topTick);
  const markerX = x(milestone?.offset ?? 0);
  const leftAligned = markerX <= (left + right) / 2;
  const when = milestone && (age === null ? `start of year ${milestone.offset + 1}` : pointName(milestone.offset, age));
  const eventLabel = milestone ? `${milestone.labels.join(" · ")} · ${when}` : "";
  // Keep long and coincident events legible outside the plot instead of truncating names.
  const inline = !compact && eventLabel.length * 9 < Math.max(right - markerX, markerX - left) - 16;

  return (
    <div className="chart">
      <div className="filters modes">{["Focus","Full range"].map((name,i)=><button key={name} type="button" aria-pressed={full===(i===1)} onClick={()=>setFull(i===1)}>{name}</button>)}</div>
      <div ref={wrap} className="chart-plot">
        <svg
          className="chart-svg"
          width="100%"
          height={height}
          viewBox={`0 0 ${width} ${height}`}
          {...slider}
          aria-label={`Your savings by ${age === null ? "year" : "age"}, in ${basis === "real" ? "today’s" : "future"} dollars. Use the arrow keys to move between years.`}
          aria-describedby={descriptionId}
          aria-valuetext={`${spoken === 0 ? "Today" : capitalize(pointName(spoken, age))}: ${MARKETS
            .map(({ key, name }) => `${name} ${currency(band[key][spoken])}`)
            .join(", ")}${spoken > 0 ? `. Your money lasts this long in ${formatTargetRate(odds[spoken] ?? 0)} of simulated markets` : ""}`}
        >
          <defs>
            <clipPath id={clipId}>
              <rect x={left} y={top} width={right - left} height={bottom - top + 1} />
            </clipPath>
          </defs>

          {ticks.map(value => (
            <g key={value}>
              <line className={value === 0 ? "axis-line" : "grid-line"} x1={left} x2={right} y1={crisp(y(value))} y2={crisp(y(value))} />
              <text className="tick" x={left - 8} y={y(value) + 4} textAnchor="end">
                {value === 0 ? "$0" : compactMoney(value, 1)}
              </text>
            </g>
          ))}
          {axisYears(plot, age).map(year => (
            <text key={year} className="tick" x={x(year)} y={bottom + 19} textAnchor={year === 0 ? "start" : compact && year === last ? "end" : "middle"}>
              {axisLabel(year, age)}
            </text>
          ))}

          <g clipPath={`url(#${clipId})`}>
            <path className="band-area" d={area} />
            <path className="band-edge" d={line(band.p90)} />
            <path className="band-edge" d={line(band.p10)} />
          </g>
          <path className="series-line" d={line(band.p50)} />
          {events.slice(1).map(e=><g key={e.offset}>
            <line className="event-line" x1={x(e.offset)} x2={x(e.offset)} y1={top} y2={bottom}/>
            <circle className="event-dot" cx={x(e.offset)} cy={y(band.p50[e.offset])} r={4}/>
          </g>)}
          {milestone && (
            <g>
              <line className="event-line" x1={markerX} x2={markerX} y1={top} y2={bottom} />
              <circle className="event-dot" cx={markerX} cy={y(band.p50[milestone.offset])} r={5} />
              {inline && (
                <text className="event-label" x={markerX + (leftAligned ? 9 : -9)} y={top + 18} textAnchor={leftAligned ? "start" : "end"}>
                  {eventLabel}
                </text>
              )}
            </g>
          )}

          {picked !== null && <line className="crosshair" x1={crisp(x(picked))} x2={crisp(x(picked))} y1={top} y2={bottom} />}
          <circle className="series-dot" cx={x(spoken)} cy={y(band.p50[spoken])} r={picked === null ? 4 : 4.5} />

          {!compact && ends.map(({ key, name, value, y: labelY, cut }) => (
            <g key={key}>
              <line className="band-edge" x1={right} y1={Math.max(top, y(value))} x2={right + 12} y2={labelY} />
              <text className="end-label" x={right + 18} y={labelY}>{cut && "↑ "}{balanceLabel(value)}</text>
              <text className="tick" x={right + 18} y={labelY + 17}>{name}</text>
            </g>
          ))}
        </svg>

        {picked !== null && (
          <div className="chart-tooltip" style={{ left: tooltipLeft(plot, picked), top }} aria-hidden="true">
            <div className="tooltip-title">{age === null && picked === 0 ? "Start" : capitalize(pointName(picked, age))}</div>
            <div className="tooltip-rows">
              {MARKETS.map(({ key, name }) => (
                <div className="tooltip-row" key={key}>
                  <span>{name}</span>
                  <b>{balanceLabel(band[key][picked])}</b>
                </div>
              ))}
            </div>
            {picked > 0 && (
              <div className="tooltip-foot">
                Lasts this long in <b>{formatTargetRate(odds[picked] ?? 0)}</b> of simulated markets
              </div>
            )}
          </div>
        )}
      </div>
      {compact && (
        <dl className="end-values" aria-label={`At ${pointName(last, age)}`}>
          {ends.map(({ key, name, value, cut }) => (
            <div key={key}><dt>{name}</dt><dd title={currency(value)}>{cut && "↑ "}{balanceLabel(value)}</dd></div>
          ))}
        </dl>
      )}
      {events.length>0&&<details className="tools"><summary>Timeline · {events.length} {events.length===1?"change year":"change years"}</summary>
        <ol>{events.map(e=><li key={e.offset} tabIndex={0}><b>Year {e.offset+1}{age===null?"":" · Age "+(age+e.offset)}</b> {e.labels.join(" · ")} · Median {currency(band.p50[e.offset])}</li>)}</ol>
      </details>}
      <div id={descriptionId}>
        {age === null && <p className="axis-caption">Years from today</p>}
        {milestone && <p className={inline ? "sr-only" : "event-caption"}>{eventLabel}</p>}
        {clipped && <p className="clip-note">The upper range extends above the chart. Select a year to see its full value.</p>}
      </div>
    </div>
  );
}
