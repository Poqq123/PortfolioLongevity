import { useEffect, useId, useRef, useState } from "react";
import { compactMoney, currency, shortMoney, type Basis } from "../lib/projection";
import { capitalize, formatSuccess } from "../lib/format";
import type { BalanceBand } from "../lib/simulation";

/** Round y-axis steps (1, 1.2, 1.5, 2, 2.5 … × 10ⁿ) giving about five gridlines. */
function valueTicks(maximum: number) {
  const safeMax = Math.max(maximum, 1);
  const raw = safeMax / 5;
  const magnitude = 10 ** Math.floor(Math.log10(raw));
  const step = ([1, 1.2, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10].find(n => n >= raw / magnitude) ?? 10) * magnitude;
  return Array.from({ length: Math.ceil(safeMax / step) + 1 }, (_, i) => i * step);
}

/** Years to label, on round steps (1, 2, 5, 10, 20 …) so the labels never crowd. With an age, those are round ages. */
function yearTicks(last: number, maxTicks: number, age: number) {
  const step = [1, 2, 5, 10, 20, 25, 50].find(s => last / s <= maxTicks) ?? Math.ceil(last / maxTicks);
  const ticks: number[] = [];
  for (let year = (step - (age % step)) % step; year <= last; year += step) ticks.push(year);
  return ticks;
}

/** Moves labels apart, top to bottom, keeping them inside the plot. They arrive in that order. */
function spread(wanted: number[], gap: number, bottom: number) {
  const placed = [...wanted];
  for (let i = 1; i < placed.length; i++) placed[i] = Math.max(placed[i], placed[i - 1] + gap);
  for (let i = placed.length - 1, limit = bottom; i >= 0; i--, limit = placed[i + 1] - gap) placed[i] = Math.min(placed[i], limit);
  return placed;
}

const crisp = (value: number) => Math.round(value) + 0.5;
const TOOLTIP_WIDTH = 196;
/** How far above the typical line the axis goes before the luckiest markets are cut off, so that line stays readable. */
const HEADROOM = 3;

/** The simulated markets the chart shows, from best to worst. */
const MARKETS = [
  { key: "p90", name: "Good" },
  { key: "p50", name: "Typical" },
  { key: "p10", name: "Poor" }
] as const;

interface Props {
  /** Simulated 10th, 50th and 90th percentile balances at the end of each year, from year 0. */
  band: BalanceBand;
  /** The chance your money lasts to the end of each year, from year 0. */
  odds: readonly number[];
  /** The longest the money lasts in at least 9 in 10 simulated markets, in months. */
  lasts: number;
  basis: Basis;
  /** How old you are in year 1, or null while the plan goes by years. */
  age: number | null;
}

/** The savings over time in the simulated markets: a line for the typical one, and a range around it for 8 in 10. */
export function BalanceChart({ band, odds, lasts, basis, age }: Props) {
  const wrap = useRef<HTMLDivElement>(null);
  const clipId = "plot-clip-" + useId().replace(/[^a-zA-Z0-9_-]/g, "");
  const [width, setWidth] = useState(760);
  const [active, setActive] = useState<number | null>(null);

  useEffect(() => {
    const element = wrap.current;
    if (!element) return;
    const observer = new ResizeObserver(([entry]) => setWidth(Math.max(1, entry.contentRect.width)));
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  const last = band.p50.length - 1;
  const ticks = valueTicks(Math.max(1, Math.min(Math.max(...band.p90), HEADROOM * Math.max(...band.p50))));
  const topTick = ticks[ticks.length - 1] || 1;

  const compact = width < 560;
  const height = compact ? 250 : 290;
  const left = compact ? 44 : 52;
  const right = Math.max(left + 40, width - (compact ? 68 : 108));
  const top = 14;
  const bottom = height - 28;
  const x = (year: number) => left + (year / Math.max(1, last)) * (right - left);
  const y = (value: number) => bottom - (value / topTick) * (bottom - top);
  const line = (series: number[]) => series.map((value, year) => `${year ? "L" : "M"}${x(year).toFixed(2)},${y(value).toFixed(2)}`).join(" ");
  const area = `${line(band.p90)} ${band.p10.map((value, year) => `L${x(year).toFixed(2)},${y(value).toFixed(2)}`).reverse().join(" ")} Z`;

  const years = yearTicks(last, width < 420 ? 4 : width < 640 ? 6 : 10, age ?? 0);
  /** A point on the chart in words. The end of year 8 is "year 8", or with an age the birthday that ends it. */
  const point = (year: number) => (age === null ? `year ${year}` : `age ${age + year}`);
  const index = active === null ? null : Math.min(last, Math.max(0, active));
  const selected = index ?? last;

  const labelled = spread(MARKETS.map(({ key }) => Math.max(top, y(band[key][last]))), 34, bottom - 10);
  const ends = MARKETS.map(({ key, name }, i) => ({ key, name: compact ? name : `${name} markets`, value: band[key][last], y: labelled[i], cut: band[key][last] > topTick }));

  // Where the headline's answer falls on the chart, when it's short of the horizon.
  const lastsAt = lasts / 12 < last ? lasts / 12 : null;
  const lastsX = x(lastsAt ?? 0);
  const lastsAnchor = lastsX > right - 70 ? "end" : lastsX < left + 70 ? "start" : "middle";

  const pickYear = (clientX: number, target: SVGSVGElement) => {
    const pointer = clientX - target.getBoundingClientRect().left;
    return Math.min(last, Math.max(0, Math.round(((pointer - left) / (right - left)) * last)));
  };

  let tooltipLeft = 0;
  if (index !== null) {
    const anchorX = x(index);
    const preferred = anchorX + 14 + TOOLTIP_WIDTH > width ? anchorX - 14 - TOOLTIP_WIDTH : anchorX + 14;
    tooltipLeft = Math.max(0, Math.min(width - TOOLTIP_WIDTH, preferred));
  }

  return (
    <div className="chart">
      <div ref={wrap} className="chart-plot">
        <svg
          className="chart-svg"
          width="100%"
          height={height}
          viewBox={`0 0 ${width} ${height}`}
          role="slider"
          tabIndex={0}
          aria-label={`Your savings by ${age === null ? "year" : "age"}, in ${basis === "real" ? "today’s" : "future"} dollars. Use the arrow keys to move between years.`}
          aria-valuemin={0}
          aria-valuemax={last}
          aria-valuenow={selected}
          aria-valuetext={`${selected === 0 ? "Today" : capitalize(point(selected))}: ${MARKETS
            .map(({ key, name }) => `${name} markets ${currency(band[key][selected])}`)
            .join(", ")}${selected > 0 ? `. Your money lasts this long in ${formatSuccess(odds[selected] ?? 0)} of simulated markets` : ""}`}
          onFocus={() => setActive(current => current ?? last)}
          onBlur={() => setActive(null)}
          onPointerDown={event => setActive(pickYear(event.clientX, event.currentTarget))}
          onPointerMove={event => setActive(pickYear(event.clientX, event.currentTarget))}
          onPointerLeave={event => {
            if (event.pointerType === "mouse") setActive(null);
          }}
          onPointerCancel={() => setActive(null)}
          onKeyDown={event => {
            const moves: Record<string, number> = {
              ArrowLeft: selected - 1,
              ArrowDown: selected - 1,
              ArrowRight: selected + 1,
              ArrowUp: selected + 1,
              PageDown: selected - 5,
              PageUp: selected + 5,
              Home: 0,
              End: last
            };
            if (event.key in moves) {
              event.preventDefault();
              setActive(Math.min(last, Math.max(0, moves[event.key])));
            }
          }}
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
          {years.map(year => (
            <text key={year} className="tick" x={x(year)} y={bottom + 19} textAnchor="middle">
              {(age ?? 0) + year}
            </text>
          ))}

          <path className="band-area" d={area} clipPath={`url(#${clipId})`} />
          <path className="series-line" d={line(band.p50)} />

          {lastsAt !== null && (
            <g>
              <line className="depletion-line" x1={crisp(lastsX)} x2={crisp(lastsX)} y1={top + 12} y2={bottom} />
              <circle className="depletion-dot" cx={lastsX} cy={bottom} r={5} />
              <text className="depletion-label" x={lastsX} y={top + 4} textAnchor={lastsAnchor}>
                {age === null ? `9 in 10 last to year ${Math.floor(lastsAt)}` : `9 in 10 last to ${age + Math.floor(lastsAt)}`}
              </text>
            </g>
          )}

          {index !== null && <line className="crosshair" x1={crisp(x(index))} x2={crisp(x(index))} y1={top} y2={bottom} />}
          <circle className="series-dot" cx={x(selected)} cy={y(band.p50[selected])} r={index === null ? 4 : 4.5} />

          {ends.map(({ key, name, value, y: labelY, cut }) => (
            <g key={key}>
              <text className="end-label" x={right + 10} y={labelY}>{cut && "↑ "}{shortMoney(value)}</text>
              <text className="tick" x={right + 10} y={labelY + 14}>{name}</text>
            </g>
          ))}
        </svg>

        {index !== null && (
          <div className="chart-tooltip" style={{ left: tooltipLeft, top }} aria-hidden="true">
            <div className="tooltip-title">{age !== null ? `Age ${age + index}` : index === 0 ? "Start" : `Year ${index}`}</div>
            <div className="tooltip-rows">
              {MARKETS.map(({ key, name }) => (
                <div className="tooltip-row" key={key}>
                  <span>{name} markets</span>
                  <b>{shortMoney(band[key][index])}</b>
                </div>
              ))}
            </div>
            {index > 0 && (
              <div className="tooltip-foot">
                Lasts this long in <b>{formatSuccess(odds[index] ?? 0)}</b> of simulated markets
              </div>
            )}
          </div>
        )}
      </div>
      <div className="x-caption">{age === null ? "Years from today" : "Your age"}</div>
    </div>
  );
}
