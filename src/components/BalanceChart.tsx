import { useEffect, useRef, useState } from "react";
import { compactMoney, currency, type Basis, type YearPoint } from "../lib/projection";

function gridFor(maximum: number) {
  const safeMax = Math.max(maximum, 1);
  const raw = safeMax / 4;
  const magnitude = 10 ** Math.floor(Math.log10(raw));
  const step = ([1, 2, 2.5, 5, 10].find(n => n >= raw / magnitude) ?? 10) * magnitude;
  return Array.from({ length: Math.ceil(safeMax / step) + 1 }, (_, i) => i * step);
}

interface Props {
  rows: YearPoint[];
  baselineRows?: YearPoint[];
  basis: Basis;
  depletionYear: number | null;
  depletionMonthInYear: number | null;
}

export function BalanceChart({ rows, baselineRows, basis, depletionYear, depletionMonthInYear }: Props) {
  const wrap = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(700);
  const [active, setActive] = useState<number | null>(null);

  useEffect(() => {
    const element = wrap.current;
    if (!element) return;
    const observer = new ResizeObserver(([entry]) => setWidth(Math.max(1, entry.contentRect.width)));
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  const last = rows.length - 1;
  const values = rows.map(row => row.balance[basis]);
  const baselineValues = baselineRows ? baselineRows.map(row => row.balance[basis]) : null;
  const maxPlotValue = Math.max(1, ...values, ...(baselineValues ?? []));
  const ticks = gridFor(maxPlotValue);
  const topTick = Math.max(1, ticks[ticks.length - 1]);

  const height = 215, left = 56, right = Math.max(left + 40, width - 12), top = 14, bottom = height - 31;
  const x = (year: number) => left + (year / Math.max(1, last)) * (right - left);
  const y = (value: number) => bottom - (value / topTick) * (bottom - top);

  const line = values.map((value, year) => (year ? "L" : "M") + x(year).toFixed(2) + "," + y(value).toFixed(2)).join(" ");
  const baselineLine = baselineValues
    ? baselineValues.map((value, year) => (year ? "L" : "M") + x(year).toFixed(2) + "," + y(value).toFixed(2)).join(" ")
    : null;

  const segments = width < 460 ? 4 : 6;
  const yearTicks = Array.from({ length: segments + 1 }, (_, i) => Math.round((i * last) / segments));
  const index = active === null ? null : Math.min(last, active);
  const selected = index ?? last;
  const activeRow = index !== null ? rows[index] : null;
  const activeBaseline = index !== null && baselineRows ? baselineRows[index] : null;

  return (
    <div ref={wrap} className="chart-plot">
      <svg
        width="100%"
        height={height}
        viewBox={`0 0 ${width} ${height}`}
        role="slider"
        tabIndex={0}
        aria-label="Inspect projected balance by year"
        aria-valuemin={0}
        aria-valuemax={last}
        aria-valuenow={selected}
        aria-valuetext={`Year ${selected}, ending balance ${currency(values[selected])}`}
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
          <linearGradient id="balance-fill" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#62aa80" stopOpacity=".30" />
            <stop offset="100%" stopColor="#a7d8b7" stopOpacity=".07" />
          </linearGradient>
        </defs>

        {ticks.map(value => (
          <g key={value}>
            <line className="grid-line" x1={left} x2={right} y1={y(value)} y2={y(value)} />
            <text x={left - 9} y={y(value) + 4} textAnchor="end">{compactMoney(value, 1)}</text>
          </g>
        ))}

        <path d={`${line} L${right},${bottom} L${left},${bottom} Z`} fill="url(#balance-fill)" />
        <line className="baseline" x1={left} x2={right} y1={y(values[0])} y2={y(values[0])} />

        {baselineLine && (
          <path
            d={baselineLine}
            fill="none"
            stroke="#6a9980"
            strokeWidth="2"
            strokeDasharray="6 4"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        )}

        <path d={line} fill="none" stroke="#277756" strokeWidth="2.8" strokeLinecap="round" strokeLinejoin="round" />
        <circle cx={x(last)} cy={y(values[last])} r="4" fill="#277756" stroke="white" strokeWidth="1.8" />

        {depletionYear !== null && depletionYear <= last && (
          <g className="depletion-marker" aria-label={`Depleted in Year ${depletionYear}`}>
            <line
              x1={x(depletionYear)}
              x2={x(depletionYear)}
              y1={top + 6}
              y2={bottom}
              stroke="#c4452b"
              strokeWidth="1.5"
              strokeDasharray="3 3"
            />
            <circle cx={x(depletionYear)} cy={y(values[depletionYear])} r="5.5" fill="#c4452b" stroke="white" strokeWidth="2" />
            <text
              x={Math.min(right - 4, Math.max(left + 4, x(depletionYear)))}
              y={top + 11}
              textAnchor={x(depletionYear) > right - 95 ? "end" : x(depletionYear) < left + 95 ? "start" : "middle"}
              className="depletion-label"
            >
              Runs out Yr {depletionYear}{depletionMonthInYear ? ` (Mo ${depletionMonthInYear})` : ""}
            </text>
          </g>
        )}

        {yearTicks.map(year => (
          <text
            key={year}
            x={x(year)}
            y={bottom + 21}
            textAnchor={year === last ? "end" : year === 0 ? "start" : "middle"}
          >
            {year === 0 ? "Year 0" : year}
          </text>
        ))}

        {index !== null && (
          <g>
            <line className="crosshair" x1={x(index)} x2={x(index)} y1={top} y2={bottom} />
            {baselineValues && (
              <circle cx={x(index)} cy={y(baselineValues[index])} r="3.8" fill="#6a9980" stroke="white" strokeWidth="1.6" />
            )}
            <circle cx={x(index)} cy={y(values[index])} r="4.8" fill="#18503c" stroke="white" strokeWidth="2" />
          </g>
        )}
      </svg>

      {index !== null && activeRow && (
        <div
          className="chart-tooltip"
          style={{
            left: Math.max(4, Math.min(width - 210, x(index) - 98)),
            top: y(values[index]) > 92 ? y(values[index]) - 88 : Math.min(height - 95, y(values[index]) + 14)
          }}
        >
          <div className="tooltip-head">
            <span>{index === 0 ? "Start (Year 0)" : `Year ${index}`}</span>
            {activeRow.depletedMonth !== null && (
              <em className="tooltip-alert">Depleted Mo {activeRow.depletedMonth}</em>
            )}
          </div>
          <strong>{currency(activeRow.balance[basis])}</strong>
          {index > 0 && (
            <div className="tooltip-meta">
              <span>Withdrawn: {currency(activeRow.withdrawn[basis])}</span>
              <span>Growth: {activeRow.growth[basis] >= 0 ? "+" : ""}{currency(activeRow.growth[basis])}</span>
            </div>
          )}
          {activeBaseline && (
            <div className="tooltip-baseline">
              Steady baseline: {currency(activeBaseline.balance[basis])}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
