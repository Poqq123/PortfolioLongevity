import { useEffect, useId, useRef, useState } from "react";
import { compactMoney, currency, type Basis } from "../lib/projection";
import { capitalize, formatTargetRate } from "../lib/format";
import type { ChartEvent } from "../lib/outlook";
import { windowBox } from "../lib/scale";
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
const TOOLTIP_WIDTH = 220;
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
  event: ChartEvent | null;
  basis: Basis;
  /** How old you are in year 1, or null while the plan goes by years. */
  age: number | null;
}

/** The savings over time in the simulated markets: a line for the typical one, and a range around it for 8 in 10. */
export function BalanceChart({ band, odds, event: milestone, basis, age }: Props) {
  const wrap = useRef<HTMLDivElement>(null);
  const descriptionId = useId();
  const clipId = "plot-clip-" + useId().replace(/[^a-zA-Z0-9_-]/g, "");
  const [width, setWidth] = useState(760);
  const [active, setActive] = useState<number | null>(null);

  useEffect(() => {
    const element = wrap.current;
    if (!element) return;
    const observer = new ResizeObserver(([entry]) => {
      // Preserve the measured plot while Overview is hidden.
      if (entry.contentRect.width > 0) setWidth(entry.contentRect.width);
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  const last = band.p50.length - 1;
  const ticks = valueTicks(Math.max(1, Math.min(Math.max(...band.p90), HEADROOM * Math.max(...band.p50))));
  const topTick = ticks[ticks.length - 1] || 1;

  const compact = width < 560;
  const height = compact ? 228 : 269;
  const left = Math.max(compact ? 46 : 54, 9 * Math.max(...ticks.map(v => compactMoney(v, 1).length)) + 10);
  const right = Math.max(left + 40, width - (compact ? 18 : 135));
  const top = 14;
  const bottom = height - 36;
  const x = (year: number) => left + (year / Math.max(1, last)) * (right - left);
  const y = (value: number) => bottom - (value / topTick) * (bottom - top);
  const line = (series: number[]) => series.map((value, year) => `${year ? "L" : "M"}${x(year).toFixed(2)},${y(value).toFixed(2)}`).join(" ");
  const area = `${line(band.p90)} ${band.p10.map((value, year) => `L${x(year).toFixed(2)},${y(value).toFixed(2)}`).reverse().join(" ")} Z`;

  const interior = yearTicks(last, Math.max(2, Math.floor((right - left) / 57)), age ?? 0)
    .filter(year => x(year) - left >= 70 && right - x(year) >= 44);
  const years = [0, ...interior, last];
  /** A point on the chart in words. The end of year 8 is "year 8", or with an age the birthday that ends it. */
  const point = (year: number) => (age === null ? `year ${year}` : `age ${age + year}`);
  const index = active === null ? null : Math.min(last, Math.max(0, active));
  const selected = index ?? last;

  const labelled = spread(MARKETS.map(({ key }) => Math.max(top, y(band[key][last]))), 44, bottom - 8);
  const ends = MARKETS.map(({ key, name }, i) => ({ key, name, value: band[key][last], y: labelled[i], cut: band[key][last] > topTick }));

  const clipped = band.p90.some(value => value > topTick);
  const markerX = x(milestone?.offset ?? 0);
  const leftAligned = markerX <= (left + right) / 2;
  const when = milestone && (age === null ? `start of year ${milestone.offset + 1}` : point(milestone.offset));
  const eventLabel = milestone ? `${milestone.labels.join(" · ")} · ${when}` : "";
  // Keep long and coincident events legible outside the plot instead of truncating names.
  const inline = !compact && eventLabel.length * 9 < Math.max(right - markerX, markerX - left) - 16;

  const pickYear = (clientX: number, target: SVGSVGElement) => {
    // The chart can be drawn bigger or smaller than its own units (see lib/scale.ts).
    const drawn = windowBox(target);
    const pointer = (clientX - drawn.left) * (width / (drawn.width || width));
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
          aria-describedby={descriptionId}
          aria-valuemin={0}
          aria-valuemax={last}
          aria-valuenow={selected}
          aria-valuetext={`${selected === 0 ? "Today" : capitalize(point(selected))}: ${MARKETS
            .map(({ key, name }) => `${name} ${currency(band[key][selected])}`)
            .join(", ")}${selected > 0 ? `. Your money lasts this long in ${formatTargetRate(odds[selected] ?? 0)} of simulated markets` : ""}`}
          onFocus={() => setActive(current => current ?? last)}
          onBlur={() => setActive(null)}
          onPointerDown={event => setActive(pickYear(event.clientX, event.currentTarget))}
          onPointerMove={event => setActive(pickYear(event.clientX, event.currentTarget))}
          onPointerLeave={event => {
            if (event.pointerType === "mouse") setActive(null);
          }}
          onPointerCancel={() => setActive(null)}
          onKeyDown={event => {
            if (event.key === "Escape") { setActive(null); return; }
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
            <text key={year} className="tick" x={x(year)} y={bottom + 19} textAnchor={year === 0 ? "start" : compact && year === last ? "end" : "middle"}>
              {year === 0 ? (age === null ? "Today" : `Age ${age}`) : (age ?? 0) + year}
            </text>
          ))}

          <g clipPath={`url(#${clipId})`}>
            <path className="band-area" d={area} />
            <path className="band-edge" d={line(band.p90)} />
            <path className="band-edge" d={line(band.p10)} />
          </g>
          <path className="series-line" d={line(band.p50)} />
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

          {index !== null && <line className="crosshair" x1={crisp(x(index))} x2={crisp(x(index))} y1={top} y2={bottom} />}
          <circle className="series-dot" cx={x(selected)} cy={y(band.p50[selected])} r={index === null ? 4 : 4.5} />

          {!compact && ends.map(({ key, name, value, y: labelY, cut }) => (
            <g key={key}>
              <line className="band-edge" x1={right} y1={Math.max(top, y(value))} x2={right + 12} y2={labelY} />
              <text className="end-label" x={right + 18} y={labelY}>{cut && "↑ "}{balanceLabel(value)}</text>
              <text className="tick" x={right + 18} y={labelY + 17}>{name}</text>
            </g>
          ))}
        </svg>

        {index !== null && (
          <div className="chart-tooltip" style={{ left: tooltipLeft, top }} aria-hidden="true">
            <div className="tooltip-title">{age !== null ? `Age ${age + index}` : index === 0 ? "Start" : `Year ${index}`}</div>
            <div className="tooltip-rows">
              {MARKETS.map(({ key, name }) => (
                <div className="tooltip-row" key={key}>
                  <span>{name}</span>
                  <b>{balanceLabel(band[key][index])}</b>
                </div>
              ))}
            </div>
            {index > 0 && (
              <div className="tooltip-foot">
                Lasts this long in <b>{formatTargetRate(odds[index] ?? 0)}</b> of simulated markets
              </div>
            )}
          </div>
        )}
      </div>
      {compact && (
        <dl className="end-values" aria-label={`At ${point(last)}`}>
          {ends.map(({ key, name, value, cut }) => (
            <div key={key}><dt>{name}</dt><dd title={currency(value)}>{cut && "↑ "}{balanceLabel(value)}</dd></div>
          ))}
        </dl>
      )}
      <div id={descriptionId}>
        {age === null && <p className="axis-caption">Years from today</p>}
        {milestone && <p className={inline ? "sr-only" : "event-caption"}>{eventLabel}</p>}
        {clipped && <p className="clip-note">The upper range extends above the chart. Select a year to see its full value.</p>}
      </div>
    </div>
  );
}
