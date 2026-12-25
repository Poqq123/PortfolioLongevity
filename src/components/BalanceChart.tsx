import { useEffect, useId, useRef, useState } from "react";
import { compactMoney, currency, otherCosts, type Basis, type YearPoint } from "../lib/projection";
import { capitalize, formatSuccess, inYear } from "../lib/format";
import type { BalanceBand } from "../lib/simulation";

type SeriesKey = "custom" | "rule4" | "rule3";

const SERIES: readonly { key: SeriesKey; name: string }[] = [
  { key: "custom", name: "Your plan" },
  { key: "rule4", name: "4% rule" },
  { key: "rule3", name: "3% rule" }
];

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

/** When the money runs out, in years from today, or null if it lasts. */
function emptyFrom(rows: YearPoint[]): number | null {
  const row = rows.find(({ depletedMonth }) => depletedMonth !== null);
  return row ? row.year - 1 + ((row.depletedMonth ?? 1) - 1) / 12 : null;
}

const crisp = (value: number) => Math.round(value) + 0.5;
const TOOLTIP_WIDTH = 228;

interface Props {
  rows: YearPoint[];
  rule4Rows: YearPoint[];
  rule3Rows: YearPoint[];
  baselineRows?: YearPoint[];
  /** Simulated 10th, 50th and 90th percentile balances for your plan, in the same basis. */
  band?: BalanceBand;
  /** The chance your money lasts to the end of each year, from year 0. */
  odds: readonly number[];
  basis: Basis;
  /** How old you are in year 1, or null while the plan goes by years. */
  age: number | null;
  customMonthlySpend: number;
  rule4MonthlySpend: number;
  rule3MonthlySpend: number;
}

export function BalanceChart({
  rows,
  rule4Rows,
  rule3Rows,
  baselineRows,
  band,
  odds,
  basis,
  age,
  customMonthlySpend,
  rule4MonthlySpend,
  rule3MonthlySpend
}: Props) {
  const wrap = useRef<HTMLDivElement>(null);
  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, "");
  const gradientId = "plan-fill-" + uid;
  const clipId = "plot-clip-" + uid;
  const [width, setWidth] = useState(760);
  const [active, setActive] = useState<number | null>(null);
  const [visible, setVisible] = useState<Record<SeriesKey, boolean>>({ custom: true, rule4: true, rule3: true });
  const [bandOn, setBandOn] = useState(true);

  useEffect(() => {
    const element = wrap.current;
    if (!element) return;
    const observer = new ResizeObserver(([entry]) => setWidth(Math.max(1, entry.contentRect.width)));
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  const toggleSeries = (key: SeriesKey) => {
    setVisible(current => {
      const next = !current[key];
      const shownCount = Number(current.custom) + Number(current.rule4) + Number(current.rule3);
      if (!next && shownCount <= 1) return current;
      return { ...current, [key]: next };
    });
  };

  const last = rows.length - 1;
  const values: Record<SeriesKey, number[]> = {
    custom: rows.map(row => row.balance[basis]),
    rule4: rule4Rows.map(row => row.balance[basis]),
    rule3: rule3Rows.map(row => row.balance[basis])
  };
  const empty: Record<SeriesKey, number | null> = {
    custom: emptyFrom(rows),
    rule4: emptyFrom(rule4Rows),
    rule3: emptyFrom(rule3Rows)
  };
  const spends: Record<SeriesKey, number> = {
    custom: customMonthlySpend,
    rule4: rule4MonthlySpend,
    rule3: rule3MonthlySpend
  };
  const baseline = baselineRows ? baselineRows.map(row => row.balance[basis]) : null;
  const showBaseline = visible.custom && baseline !== null;
  // The band belongs to your plan, so it hides along with that line.
  const shownBand = visible.custom && bandOn && band ? band : null;
  const shown = SERIES.filter(series => visible[series.key]);

  // The axis fits the lines and the simulated median. The top of the band (the luckiest tenth of markets)
  // can climb far above them, so it's clipped at the top instead of squashing the rest to the bottom.
  const maxValue = Math.max(
    1,
    ...shown.flatMap(series => values[series.key]),
    ...(showBaseline && baseline ? baseline : []),
    ...(shownBand ? shownBand.p50 : [])
  );
  const ticks = valueTicks(maxValue);
  const topTick = ticks[ticks.length - 1] || 1;

  const compact = width < 560;
  const showEndLabels = !compact;
  const height = compact ? 240 : 300;
  const left = compact ? 46 : 58;
  const right = Math.max(left + 40, width - (showEndLabels ? 64 : 10));
  const top = 14;
  const bottom = height - 28;
  const x = (year: number) => left + (year / Math.max(1, last)) * (right - left);
  const y = (value: number) => bottom - (value / topTick) * (bottom - top);
  /** A line through each year's balance. One that runs out reaches zero in that month, not at the end of the year. */
  const toPath = (series: number[], runsOut: number | null = null) =>
    series
      .map((value, year) => {
        const reachesZero = runsOut !== null && year > runsOut && year - 1 <= runsOut ? `L${x(runsOut).toFixed(2)},${y(0).toFixed(2)} ` : "";
        return `${reachesZero}${year ? "L" : "M"}${x(year).toFixed(2)},${y(value).toFixed(2)}`;
      })
      .join(" ");
  /** A closed shape along the upper edge, then back along the lower edge. */
  const toArea = (upper: number[], lower: number[]) =>
    `${toPath(upper)} ${lower
      .map((value, year) => `L${x(year).toFixed(2)},${y(value).toFixed(2)}`)
      .reverse()
      .join(" ")} Z`;

  const years = yearTicks(last, width < 420 ? 4 : width < 640 ? 6 : 10, age ?? 0);
  /** A point on the chart in words. The end of year 8 is "year 8", or with an age the birthday that ends it. */
  const point = (year: number) => (age === null ? `year ${year}` : `age ${age + year}`);
  const index = active === null ? null : Math.min(last, Math.max(0, active));
  const selected = index ?? last;

  // Direct end labels, highest-priority series first; a label that would collide is dropped.
  const endLabels: { key: SeriesKey; y: number; value: number }[] = [];
  if (showEndLabels) {
    for (const series of shown) {
      const value = values[series.key][last];
      const labelY = y(value);
      if (endLabels.every(label => Math.abs(label.y - labelY) >= 15)) {
        endLabels.push({ key: series.key, y: labelY, value });
      }
    }
  }
  // Where a clipped band finishes, pinned to the top of the axis, unless a line's label is already there.
  const bandEnd =
    showEndLabels && shownBand && shownBand.p90[last] > topTick && endLabels.every(label => Math.abs(label.y - top) >= 15)
      ? shownBand.p90[last]
      : null;

  const depletion =
    visible.custom && empty.custom !== null
      ? {
          x: x(empty.custom),
          anchor: x(empty.custom) > right - 120 ? "end" : x(empty.custom) < left + 120 ? "start" : "middle",
          text: `Runs out ${inYear(Math.floor(empty.custom) + 1, age)}`
        } as const
      : null;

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
  const activeRow = index !== null ? rows[index] : null;

  return (
    <div className="chart">
      <div className="chart-top">
        <span className="axis-caption">
          Portfolio balance · {basis === "real" ? "today’s dollars" : "future dollars"}
        </span>
        <div className="legend" role="group" aria-label="Show or hide lines">
          {SERIES.map(series => (
            <button
              key={series.key}
              type="button"
              className={visible[series.key] ? "legend-item" : "legend-item is-off"}
              aria-pressed={visible[series.key]}
              onClick={() => toggleSeries(series.key)}
              title={visible[series.key] ? `Hide the ${series.name} line` : `Show the ${series.name} line`}
            >
              <i className={`key key-${series.key}`} aria-hidden="true" />
              <span className="legend-name">{series.name}</span>
              <span className="legend-amount">{currency(Math.round(spends[series.key]))}/mo</span>
            </button>
          ))}
          {band && visible.custom && (
            <button
              type="button"
              className={bandOn ? "legend-item" : "legend-item is-off"}
              aria-pressed={bandOn}
              onClick={() => setBandOn(on => !on)}
              title={
                bandOn
                  ? "Hide the simulated range"
                  : "Show the simulated range: the middle 80% of simulated balances for your plan, with the median dotted"
              }
            >
              <i className="key key-band" aria-hidden="true" />
              <span className="legend-name">Simulated range</span>
              <span className="legend-amount">10th–90th</span>
            </button>
          )}
          {showBaseline && (
            <span className="legend-static">
              <i className="key key-baseline" aria-hidden="true" />
              Your plan, steady markets
            </span>
          )}
        </div>
      </div>

      <div ref={wrap} className="chart-plot">
        <svg
          className="chart-svg"
          width="100%"
          height={height}
          viewBox={`0 0 ${width} ${height}`}
          role="slider"
          tabIndex={0}
          aria-label="Projected balances by year. Use the arrow keys to move between years."
          aria-valuemin={0}
          aria-valuemax={last}
          aria-valuenow={selected}
          aria-valuetext={`${selected === 0 ? "Today" : capitalize(point(selected))}: ${shown
            .map(series => `${series.name} ${currency(values[series.key][selected])}`)
            .join(", ")}${
            shownBand
              ? `. Simulations: median ${currency(shownBand.p50[selected])}, middle 80% from ${currency(shownBand.p10[selected])} to ${currency(shownBand.p90[selected])}`
              : ""
          }${visible.custom && selected > 0 ? `. Your money lasts this long in ${formatSuccess(odds[selected] ?? 0)} of simulations` : ""}`}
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
            <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" className="area-stop" stopOpacity="0.16" />
              <stop offset="100%" className="area-stop" stopOpacity="0.02" />
            </linearGradient>
            <clipPath id={clipId}>
              <rect x={left} y={top} width={right - left} height={bottom - top} />
            </clipPath>
          </defs>

          {ticks.map(value => (
            <g key={value}>
              <line
                className={value === 0 ? "axis-line" : "grid-line"}
                x1={left}
                x2={right}
                y1={crisp(y(value))}
                y2={crisp(y(value))}
              />
              <text className="tick" x={left - 10} y={y(value) + 4} textAnchor="end">
                {value === 0 ? "$0" : compactMoney(value, 1)}
              </text>
            </g>
          ))}

          {years.map(year => (
            <text key={year} className="tick" x={x(year)} y={bottom + 19} textAnchor="middle">
              {(age ?? 0) + year}
            </text>
          ))}

          {shownBand ? (
            <>
              <path className="band-area" d={toArea(shownBand.p90, shownBand.p10)} clipPath={`url(#${clipId})`} />
              <path className="series-line series-median" d={toPath(shownBand.p50)} />
            </>
          ) : (
            visible.custom && (
              <path
                d={`${toPath(values.custom, empty.custom)} L${x(last).toFixed(2)},${bottom} L${left},${bottom} Z`}
                fill={`url(#${gradientId})`}
              />
            )
          )}
          {showBaseline && baseline && <path className="series-line series-baseline" d={toPath(baseline, emptyFrom(baselineRows ?? []))} />}
          {[...shown].reverse().map(series => (
            <path key={series.key} className={`series-line series-${series.key}`} d={toPath(values[series.key], empty[series.key])} />
          ))}

          {depletion && (
            <g>
              <line className="depletion-line" x1={crisp(depletion.x)} x2={crisp(depletion.x)} y1={top + 14} y2={bottom} />
              <circle className="depletion-dot" cx={depletion.x} cy={bottom} r={5} />
              <text className="depletion-label" x={depletion.x} y={top + 6} textAnchor={depletion.anchor}>
                {depletion.text}
              </text>
            </g>
          )}

          {[...shown].reverse().map(series => (
            <circle
              key={series.key}
              className={`series-dot dot-${series.key}`}
              cx={x(last)}
              cy={y(values[series.key][last])}
              r={4}
            />
          ))}
          {endLabels.map(label => (
            <text key={label.key} className="end-label" x={right + 10} y={label.y + 4}>
              {compactMoney(label.value, 1)}
            </text>
          ))}
          {bandEnd !== null && (
            <text className="end-label band-end" x={right + 10} y={top + 4}>
              <title>{`Top of the simulated range (90th percentile) ${age === null ? "in" : "at"} ${point(last)}: ${currency(bandEnd)}, above the chart`}</title>
              ↑ {compactMoney(bandEnd, 1)}
            </text>
          )}

          {index !== null && (
            <g>
              <line className="crosshair" x1={crisp(x(index))} x2={crisp(x(index))} y1={top} y2={bottom} />
              {[...shown].reverse().map(series => (
                <circle
                  key={series.key}
                  className={`series-dot dot-${series.key}`}
                  cx={x(index)}
                  cy={y(values[series.key][index])}
                  r={4.5}
                />
              ))}
            </g>
          )}
        </svg>

        {index !== null && activeRow && (
          <div className="chart-tooltip" style={{ left: tooltipLeft, top }} aria-hidden="true">
            <div className="tooltip-title">
              <span>{age !== null ? `Age ${age + index}` : index === 0 ? "Start" : `Year ${index}`}</span>
              {visible.custom && activeRow.depletedMonth !== null && (
                <span className="tooltip-flag">
                  {age === null ? `Runs out · mo ${activeRow.depletedMonth}` : `Ran out at ${age + index - 1}`}
                </span>
              )}
            </div>
            <div className="tooltip-rows">
              {shown.map(series => (
                <div className="tooltip-row" key={series.key}>
                  <i className={`key key-${series.key}`} />
                  <span className="tooltip-name">{series.name}</span>
                  <span className="tooltip-value">{currency(values[series.key][index])}</span>
                </div>
              ))}
              {showBaseline && baseline && (
                <div className="tooltip-row">
                  <i className="key key-baseline" />
                  <span className="tooltip-name">Steady markets</span>
                  <span className="tooltip-value is-muted">{currency(baseline[index])}</span>
                </div>
              )}
              {shownBand && (
                <>
                  <div className="tooltip-row">
                    <i className="key key-median" />
                    <span className="tooltip-name">Median</span>
                    <span className="tooltip-value is-muted">{currency(shownBand.p50[index])}</span>
                  </div>
                  <div className="tooltip-row">
                    <i className="key key-band" />
                    <span className="tooltip-name">10th–90th</span>
                    <span className="tooltip-value is-muted">
                      {compactMoney(shownBand.p10[index], 1)}–{compactMoney(shownBand.p90[index], 1)}
                    </span>
                  </div>
                </>
              )}
            </div>
            {visible.custom && index > 0 && (
              <div className="tooltip-foot">
                <span>
                  Lasts this long in <b>{formatSuccess(odds[index] ?? 0)}</b> of simulations
                </span>
                {age !== null && <span className="tooltip-when">In the year before:</span>}
                {activeRow.income[basis] > 0 && (
                  <span>
                    Income <b>{currency(activeRow.income[basis])}</b>
                  </span>
                )}
                {otherCosts(activeRow, basis) > 0 && (
                  <span>
                    Other costs <b>{currency(otherCosts(activeRow, basis))}</b>
                  </span>
                )}
                {activeRow.tax[basis] > 0 && (
                  <span>
                    Taxes <b>{currency(activeRow.tax[basis])}</b>
                  </span>
                )}
                <span>
                  {activeRow.withdrawn[basis] < 0 ? "You invested " : "You withdrew "}
                  <b>{currency(Math.abs(activeRow.withdrawn[basis]))}</b>
                </span>
                <span>
                  Growth{" "}
                  <b>
                    {activeRow.growth[basis] >= 0 ? "+" : "−"}
                    {currency(Math.abs(activeRow.growth[basis]))}
                  </b>
                </span>
              </div>
            )}
          </div>
        )}
      </div>
      <div className="x-caption">{age === null ? "Years from today" : "Your age"}</div>
    </div>
  );
}
