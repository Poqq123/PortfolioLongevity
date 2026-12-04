import { useEffect, useRef, useState } from "react";
import { compactMoney, currency, type Basis, type YearPoint } from "../lib/projection";

function gridFor(maximum: number) {
  const safeMax = Math.max(maximum, 1);
  const raw = safeMax / 5;
  const magnitude = 10 ** Math.floor(Math.log10(raw));
  const step = ([1, 1.2, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10].find(n => n >= raw / magnitude) ?? 10) * magnitude;
  return Array.from({ length: Math.ceil(safeMax / step) + 1 }, (_, i) => i * step);
}

function buildYearTicks(last: number, maxTicks: number) {
  if (last <= maxTicks) {
    return Array.from({ length: last + 1 }, (_, i) => i);
  }
  const step = Math.max(1, Math.round(last / maxTicks));
  const ticks: number[] = [];
  for (let year = 0; year < last; year += step) {
    ticks.push(year);
  }
  if (ticks[ticks.length - 1] !== last) {
    ticks.push(last);
  }
  return ticks;
}

type SeriesKey = "custom" | "rule4" | "rule3";

interface Props {
  rows: YearPoint[];
  rule4Rows: YearPoint[];
  rule3Rows: YearPoint[];
  baselineRows?: YearPoint[];
  basis: Basis;
  depletionYear: number | null;
  depletionMonthInYear: number | null;
  customMonthlySpend: number;
  rule4MonthlySpend: number;
  rule3MonthlySpend: number;
}

export function BalanceChart({
  rows,
  rule4Rows,
  rule3Rows,
  baselineRows,
  basis,
  depletionYear,
  depletionMonthInYear,
  customMonthlySpend,
  rule4MonthlySpend,
  rule3MonthlySpend
}: Props) {
  const wrap = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(740);
  const [active, setActive] = useState<number | null>(null);
  const [visible, setVisible] = useState<Record<SeriesKey, boolean>>({
    custom: true,
    rule4: true,
    rule3: true
  });

  useEffect(() => {
    const element = wrap.current;
    if (!element) return;
    const observer = new ResizeObserver(([entry]) => setWidth(Math.max(1, entry.contentRect.width)));
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  const toggleSeries = (key: SeriesKey) => {
    setVisible(current => {
      const nextValue = !current[key];
      const activeCount = Number(current.custom) + Number(current.rule4) + Number(current.rule3);
      if (!nextValue && activeCount <= 1) {
        return current;
      }
      return { ...current, [key]: nextValue };
    });
  };

  const last = rows.length - 1;
  const customValues = rows.map(row => row.balance[basis]);
  const rule4Values = rule4Rows.map(row => row.balance[basis]);
  const rule3Values = rule3Rows.map(row => row.balance[basis]);
  const baselineValues = baselineRows ? baselineRows.map(row => row.balance[basis]) : null;

  const maxPlotValue = Math.max(
    1,
    ...(visible.custom ? customValues : []),
    ...(visible.rule4 ? rule4Values : []),
    ...(visible.rule3 ? rule3Values : []),
    ...(visible.custom && baselineValues ? baselineValues : [])
  );
  const ticks = gridFor(maxPlotValue);
  const topTick = Math.max(1, ticks[ticks.length - 1]);

  const height = 270, left = 60, right = Math.max(left + 40, width - 16), top = 16, bottom = height - 52;
  const x = (year: number) => left + (year / Math.max(1, last)) * (right - left);
  const y = (value: number) => bottom - (value / topTick) * (bottom - top);

  const toPath = (series: number[]) =>
    series.map((value, year) => (year ? "L" : "M") + x(year).toFixed(2) + "," + y(value).toFixed(2)).join(" ");

  const customLine = toPath(customValues);
  const rule4Line = toPath(rule4Values);
  const rule3Line = toPath(rule3Values);
  const baselineLine = baselineValues ? toPath(baselineValues) : null;

  const targetSegments = width < 480 ? 5 : 9;
  const yearTicks = buildYearTicks(last, targetSegments);
  const index = active === null ? null : Math.min(last, active);
  const selected = index ?? last;

  const activeRow = index !== null ? rows[index] : null;
  const activeRule4 = index !== null ? rule4Rows[index] : null;
  const activeRule3 = index !== null ? rule3Rows[index] : null;
  const activeBaseline = index !== null && baselineRows ? baselineRows[index] : null;

  const visiblePeakAtIndex = index !== null
    ? Math.max(
        visible.custom ? customValues[index] : 0,
        visible.rule4 ? rule4Values[index] : 0,
        visible.rule3 ? rule3Values[index] : 0
      )
    : 0;

  return (
    <div ref={wrap} className="chart-plot">
      <div className="chart-axis-header">
        <span className="chart-axis-title">
          Remaining Portfolio ({basis === "real" ? "Today’s Dollars" : "Future Dollars"})
        </span>
        <span className="chart-legend-hint">Click any legend item below to show or hide its curve</span>
      </div>

      <svg
        width="100%"
        height={height}
        viewBox={`0 0 ${width} ${height}`}
        role="slider"
        tabIndex={0}
        aria-label="Inspect projected portfolio balances by year for Custom Spend, Standard 4% Rule, and Conservative 3% Rule"
        aria-valuemin={0}
        aria-valuemax={last}
        aria-valuenow={selected}
        aria-valuetext={`Year ${selected}: Custom Spend ${currency(customValues[selected])}, Standard 4% Rule ${currency(rule4Values[selected])}, Conservative 3% Rule ${currency(rule3Values[selected])}`}
        onFocus={() => setActive(current => current ?? last)}
        onBlur={() => setActive(null)}
        onPointerMove={e => {
          const pointer = e.clientX - e.currentTarget.getBoundingClientRect().left;
          setActive(Math.min(last, Math.max(0, Math.round(((pointer - left) / (right - left)) * last))));
        }}
        onPointerLeave={() => setActive(null)}
        onKeyDown={e => {
          const keys: Record<string, number> = {
            ArrowLeft: selected - 1,
            ArrowDown: selected - 1,
            ArrowRight: selected + 1,
            ArrowUp: selected + 1,
            Home: 0,
            End: last
          };
          if (e.key in keys) {
            e.preventDefault();
            setActive(Math.min(last, Math.max(0, keys[e.key])));
          }
        }}
      >
        <defs>
          <linearGradient id="custom-spend-fill" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#3b82f6" stopOpacity=".22" />
            <stop offset="100%" stopColor="#3b82f6" stopOpacity=".06" />
          </linearGradient>
        </defs>

        <line x1={left} x2={left} y1={top} y2={bottom} stroke="#dde3dd" strokeWidth="1" />
        <line x1={left} x2={right} y1={bottom} y2={bottom} stroke="#cfd8cf" strokeWidth="1" />

        {ticks.map(value => (
          <g key={value}>
            {value > 0 && (
              <line className="grid-line" x1={left} x2={right} y1={y(value)} y2={y(value)} />
            )}
            <text x={left - 10} y={y(value) + 4} textAnchor="end">
              {value === 0 ? "$0" : compactMoney(value, 1)}
            </text>
          </g>
        ))}

        {visible.custom && (
          <path d={`${customLine} L${right},${bottom} L${left},${bottom} Z`} fill="url(#custom-spend-fill)" />
        )}

        {visible.custom && baselineLine && (
          <path
            d={baselineLine}
            fill="none"
            stroke="#64748b"
            strokeWidth="1.8"
            strokeDasharray="5 4"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        )}

        {visible.rule3 && (
          <>
            <path
              d={rule3Line}
              fill="none"
              stroke="#f5c400"
              strokeWidth="2.6"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
            <circle cx={x(last)} cy={y(rule3Values[last])} r="3.6" fill="#f5c400" stroke="white" strokeWidth="1.5" />
          </>
        )}

        {visible.rule4 && (
          <>
            <path
              d={rule4Line}
              fill="none"
              stroke="#4cc366"
              strokeWidth="2.6"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
            <circle cx={x(last)} cy={y(rule4Values[last])} r="3.6" fill="#4cc366" stroke="white" strokeWidth="1.5" />
          </>
        )}

        {visible.custom && (
          <>
            <path
              d={customLine}
              fill="none"
              stroke="#2b7fff"
              strokeWidth="2.8"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
            <circle cx={x(last)} cy={y(customValues[last])} r="4" fill="#2b7fff" stroke="white" strokeWidth="1.6" />
          </>
        )}

        {visible.custom && depletionYear !== null && depletionYear <= last && (
          <g className="depletion-marker" aria-label={`Custom spend depleted in Year ${depletionYear}`}>
            <line
              x1={x(depletionYear)}
              x2={x(depletionYear)}
              y1={top + 6}
              y2={bottom}
              stroke="#c4452b"
              strokeWidth="1.5"
              strokeDasharray="3 3"
            />
            <circle cx={x(depletionYear)} cy={y(customValues[depletionYear])} r="5.5" fill="#c4452b" stroke="white" strokeWidth="2" />
            <text
              x={Math.min(right - 4, Math.max(left + 4, x(depletionYear)))}
              y={top + 12}
              textAnchor={x(depletionYear) > right - 95 ? "end" : x(depletionYear) < left + 95 ? "start" : "middle"}
              className="depletion-label"
            >
              Custom runs out Yr {depletionYear}{depletionMonthInYear ? ` (Mo ${depletionMonthInYear})` : ""}
            </text>
          </g>
        )}

        {yearTicks.map(year => (
          <text
            key={year}
            x={x(year)}
            y={bottom + 20}
            textAnchor={year === last ? "end" : "middle"}
          >
            {year}
          </text>
        ))}

        <text
          x={(left + right) / 2}
          y={height - 8}
          textAnchor="middle"
          className="x-axis-title"
        >
          Years in Retirement
        </text>

        {index !== null && (
          <g>
            <line className="crosshair" x1={x(index)} x2={x(index)} y1={top} y2={bottom} />
            {visible.rule3 && (
              <circle cx={x(index)} cy={y(rule3Values[index])} r="4.5" fill="#f5c400" stroke="white" strokeWidth="1.8" />
            )}
            {visible.rule4 && (
              <circle cx={x(index)} cy={y(rule4Values[index])} r="4.5" fill="#4cc366" stroke="white" strokeWidth="1.8" />
            )}
            {visible.custom && (
              <circle cx={x(index)} cy={y(customValues[index])} r="5" fill="#2b7fff" stroke="white" strokeWidth="2" />
            )}
          </g>
        )}
      </svg>

      <div className="chart-legend-bottom" role="group" aria-label="Toggle chart series visibility">
        <button
          type="button"
          className={"legend-pill" + (visible.custom ? "" : " is-hidden")}
          aria-pressed={visible.custom}
          onClick={() => toggleSeries("custom")}
          title="Click to show or hide Custom Spend line"
        >
          <i className="swatch swatch-custom" />
          <span>Custom Spend ({currency(Math.round(customMonthlySpend))}/mo)</span>
        </button>
        <button
          type="button"
          className={"legend-pill" + (visible.rule4 ? "" : " is-hidden")}
          aria-pressed={visible.rule4}
          onClick={() => toggleSeries("rule4")}
          title="Click to show or hide Standard 4% Rule line"
        >
          <i className="swatch swatch-rule4" />
          <span>Standard 4% Rule ({currency(Math.round(rule4MonthlySpend))}/mo)</span>
        </button>
        <button
          type="button"
          className={"legend-pill" + (visible.rule3 ? "" : " is-hidden")}
          aria-pressed={visible.rule3}
          onClick={() => toggleSeries("rule3")}
          title="Click to show or hide Conservative 3% Rule line"
        >
          <i className="swatch swatch-rule3" />
          <span>Conservative 3% Rule ({currency(Math.round(rule3MonthlySpend))}/mo)</span>
        </button>
      </div>

      {index !== null && activeRow && activeRule4 && activeRule3 && (
        <div
          className="chart-tooltip"
          style={{
            left: Math.max(6, Math.min(width - 245, x(index) - 118)),
            top: Math.max(12, Math.min(bottom - 135, y(visiblePeakAtIndex) - 15))
          }}
        >
          <div className="tooltip-head">
            <span>{index === 0 ? "Start (Year 0)" : `Year ${index}`}</span>
            {visible.custom && activeRow.depletedMonth !== null && (
              <em className="tooltip-alert">Depleted Mo {activeRow.depletedMonth}</em>
            )}
          </div>
          <div className="tooltip-series">
            {visible.custom && (
              <div className="tooltip-row">
                <span><i className="swatch swatch-custom" />Custom Spend</span>
                <strong>{currency(activeRow.balance[basis])}</strong>
              </div>
            )}
            {visible.rule4 && (
              <div className="tooltip-row">
                <span><i className="swatch swatch-rule4" />Standard 4% Rule</span>
                <strong>{currency(activeRule4.balance[basis])}</strong>
              </div>
            )}
            {visible.rule3 && (
              <div className="tooltip-row">
                <span><i className="swatch swatch-rule3" />Conservative 3% Rule</span>
                <strong>{currency(activeRule3.balance[basis])}</strong>
              </div>
            )}
          </div>
          {visible.custom && index > 0 && (
            <div className="tooltip-meta">
              <span>Custom withdrawn: {currency(activeRow.withdrawn[basis])}/yr</span>
              <span>Custom growth: {activeRow.growth[basis] >= 0 ? "+" : ""}{currency(activeRow.growth[basis])}</span>
            </div>
          )}
          {visible.custom && activeBaseline && (
            <div className="tooltip-baseline">
              Custom steady baseline: {currency(activeBaseline.balance[basis])}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
