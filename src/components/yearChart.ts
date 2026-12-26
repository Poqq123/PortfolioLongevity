import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { windowBox } from "../lib/scale";

/** Where a chart draws its years, in its own units: year 0 at `left` and the last one at `right`, in a drawing `width` wide. */
export interface YearPlot {
  left: number;
  right: number;
  width: number;
  last: number;
}

export const yearX = ({ left, right, last }: YearPlot, year: number) => left + (year / Math.max(1, last)) * (right - left);

/** Years to label, on round steps (1, 2, 5, 10, 20 …) so the labels never crowd. With an age, those are round ages. */
function yearTicks(last: number, maxTicks: number, age: number) {
  const step = [1, 2, 5, 10, 20, 25, 50].find(s => last / s <= maxTicks) ?? Math.ceil(last / maxTicks);
  const ticks: number[] = [];
  for (let year = (step - (age % step)) % step; year <= last; year += step) ticks.push(year);
  return ticks;
}

/** What the axis calls a year: "Today", then 10, 20 …, or with an age "Age 60", then 70, 80 …. */
export const axisLabel = (year: number, age: number | null) =>
  year === 0 ? (age === null ? "Today" : `Age ${age}`) : String((age ?? 0) + year);

/** The years labelled along the bottom: the first and the last, with round ones between them where they fit. */
export function axisYears(plot: YearPlot, age: number | null) {
  const { left, right, last } = plot;
  // The first label runs on from the start of the axis. The others are centred on their year.
  const clear = left + axisLabel(0, age).length * 7.5 + 22;
  const between = yearTicks(last, Math.max(2, Math.floor((right - left) / 57)), age ?? 0)
    .filter(year => yearX(plot, year) >= clear && right - yearX(plot, year) >= 44);
  return [0, ...between, last];
}

/** A point on a chart in words. The end of year 8 is "year 8", or with an age the birthday that ends it. */
export const pointName = (year: number, age: number | null) => (age === null ? `year ${year}` : `age ${age + year}`);

/** Puts a hairline on whole pixels. */
export const crisp = (value: number) => Math.round(value) + 0.5;

const TOOLTIP_WIDTH = 220;

/** Where the tooltip for a year starts: after it, or before it when that's asked for, unless only the other side has room. */
export function tooltipLeft(plot: YearPlot, year: number, side: "before" | "after" = "after") {
  const before = yearX(plot, year) - 14 - TOOLTIP_WIDTH;
  const after = yearX(plot, year) + 14;
  const most = plot.width - TOOLTIP_WIDTH;
  const beside = side === "after" ? (after > most ? before : after) : before < 0 ? after : before;
  return Math.max(0, Math.min(most, beside));
}

/** The box a chart fills, and how wide it is. */
export function usePlotWidth() {
  const wrap = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(760);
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
  return [wrap, width] as const;
}

/**
 * Reads a chart one year at a time, with a mouse, a finger or the arrow keys. `picked` is null while nobody is reading,
 * and the chart then speaks for the `resting` year, which is also where the arrow keys start.
 */
export function useYearPicker({ left, right, width, last }: YearPlot, resting: number) {
  const [active, setActive] = useState<number | null>(null);
  const within = (year: number) => Math.min(last, Math.max(0, year));
  const picked = active === null ? null : within(active);
  const spoken = picked ?? resting;

  const pickAt = ({ clientX, currentTarget }: PointerEvent<SVGSVGElement>) => {
    // The chart can be drawn bigger or smaller than its own units (see lib/scale.ts).
    const drawn = windowBox(currentTarget);
    const pointer = (clientX - drawn.left) * (width / (drawn.width || width));
    setActive(within(Math.round(((pointer - left) / (right - left)) * last)));
  };

  /** What makes the chart's drawing something to read along. */
  const slider = {
    role: "slider",
    tabIndex: 0,
    "aria-valuemin": 0,
    "aria-valuemax": last,
    "aria-valuenow": spoken,
    onFocus: () => setActive(current => current ?? resting),
    onBlur: () => setActive(null),
    onPointerDown: pickAt,
    onPointerMove: pickAt,
    onPointerLeave: (event: PointerEvent<SVGSVGElement>) => {
      if (event.pointerType === "mouse") setActive(null);
    },
    onPointerCancel: () => setActive(null),
    onKeyDown: (event: KeyboardEvent<SVGSVGElement>) => {
      if (event.key === "Escape") { setActive(null); return; }
      const moves: Record<string, number> = {
        ArrowLeft: spoken - 1,
        ArrowDown: spoken - 1,
        ArrowRight: spoken + 1,
        ArrowUp: spoken + 1,
        PageDown: spoken - 5,
        PageUp: spoken + 5,
        Home: 0,
        End: last
      };
      if (event.key in moves) {
        event.preventDefault();
        setActive(within(moves[event.key]));
      }
    }
  };
  return { picked, spoken, slider };
}
