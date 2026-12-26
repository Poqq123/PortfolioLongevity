import type { StorageLike } from "./storage";

/** How big the page is drawn, as a percentage of its usual size. */
export const SIZES = { min: 80, max: 150, step: 10, usual: 100 } as const;

/** Kept apart from the plans: it belongs to this browser, so links and saved plans never carry it. */
export const SIZE_KEY = "longview:text-size";

/** The nearest size on offer, or the usual one for anything that isn't a number. */
export function cleanSize(value: unknown): number {
  const size = typeof value === "string" && value.trim() === "" ? NaN : Number(value ?? NaN);
  if (!Number.isFinite(size)) return SIZES.usual;
  return Math.min(SIZES.max, Math.max(SIZES.min, Math.round(size / SIZES.step) * SIZES.step));
}

export function loadSize(storage: StorageLike | null): number {
  try {
    return cleanSize(storage?.getItem(SIZE_KEY));
  } catch {
    return SIZES.usual;
  }
}

/** Keeps the size for next time. When the browser refuses, it still lasts until the page closes. */
export function saveSize(storage: StorageLike | null, size: number): void {
  try {
    if (size === SIZES.usual) storage?.removeItem(SIZE_KEY);
    else storage?.setItem(SIZE_KEY, String(size));
  } catch {
    // Nothing to do: the page is already showing it.
  }
}

/** A media query with its widths moved, so a page drawn 25% bigger turns to its narrower layout 25% sooner. */
export function scaleQuery(query: string, scale: number): string {
  return query.replace(/((?:min|max)-width:\s*)([\d.]+)px/g, (_, name: string, width: string) => `${name}${+(Number(width) * scale).toFixed(2)}px`);
}

/** Each width rule as the stylesheet has it. */
const written = new WeakMap<CSSMediaRule, string>();

/** The size the page is drawn at now. */
let drawn: number = SIZES.usual;

/** Draws the page at `size` percent, layout included, the way the browser's own zoom would. */
export function applySize(size: number): void {
  drawn = size;
  const scale = size / 100;
  document.documentElement.style.setProperty("--ui-scale", String(scale));
  for (const sheet of document.styleSheets) {
    let rules: CSSRuleList;
    try {
      rules = sheet.cssRules;
    } catch {
      continue; // Another site's stylesheet, such as the font's, can't be read.
    }
    for (const rule of rules) {
      if (!(rule instanceof CSSMediaRule)) continue;
      const query = written.get(rule) ?? rule.media.mediaText;
      if (!query.includes("-width")) continue;
      written.set(rule, query);
      rule.media.mediaText = scaleQuery(query, scale);
    }
  }
}

/**
 * Sizes stylesheets that arrive after the page was. Safari starts the app without waiting for the page's own (WebKit
 * bug 261655), and its width rules can't be moved until it's in.
 */
export function sizeLateStyles(): void {
  // These events don't bubble, so they're caught on the way down.
  const onLoad = (event: Event) => {
    if ((event.target as Element).nodeName === "LINK") applySize(drawn);
  };
  document.addEventListener("load", onLoad, true);
}

/** The edges of a box, in the window's own pixels. */
export interface Edges {
  left: number;
  right: number;
  bottom: number;
  width: number;
}

/** `box` with its units turned into window pixels, given how wide something is reported to be and how wide it really is. */
export function toWindow(box: Edges, reported: number, real: number): Edges {
  const ratio = reported > 0 && real > 0 ? real / reported : 1;
  return { left: box.left * ratio, right: box.right * ratio, bottom: box.bottom * ratio, width: box.width * ratio };
}

/**
 * Where part of the page is in the window, in the pixels the pointer is measured in. On a page drawn bigger or
 * smaller, Chrome reports that directly but Safari leaves the scaling out. The page always fills the window's width,
 * so comparing the two shows which one this browser does.
 */
export function windowBox(element: Element): Edges {
  const page = document.getElementById("root");
  return toWindow(element.getBoundingClientRect(), page?.getBoundingClientRect().width ?? 0, document.documentElement.clientWidth);
}
