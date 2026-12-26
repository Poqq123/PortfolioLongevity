import { describe, expect, it } from "vitest";
import { cleanSize, loadSize, saveSize, scaleQuery, SIZE_KEY, SIZES, toWindow } from "./scale";
import type { StorageLike } from "./storage";

function memory(): StorageLike & { map: Map<string, string> } {
  const map = new Map<string, string>();
  return { map, getItem: key => map.get(key) ?? null, setItem: (key, value) => void map.set(key, value), removeItem: key => void map.delete(key) };
}
const refuse = () => { throw new Error("blocked"); };

describe("text size", () => {
  it("falls back to the usual size for anything unreadable", () => {
    for (const value of [null, undefined, "", " ", "big", NaN, Infinity]) expect(cleanSize(value)).toBe(SIZES.usual);
  });

  it("keeps to the sizes on offer", () => {
    expect(cleanSize("120")).toBe(120);
    expect(cleanSize(124)).toBe(120);
    expect(cleanSize(10)).toBe(SIZES.min);
    expect(cleanSize(900)).toBe(SIZES.max);
  });

  it("is remembered, and leaves nothing behind at the usual size", () => {
    const storage = memory();
    saveSize(storage, 130);
    expect(loadSize(storage)).toBe(130);
    saveSize(storage, SIZES.usual);
    expect(storage.map.has(SIZE_KEY)).toBe(false);
    expect(loadSize(storage)).toBe(SIZES.usual);
  });

  it("works where the browser keeps nothing", () => {
    const blocked: StorageLike = { getItem: refuse, setItem: refuse, removeItem: refuse };
    expect(() => saveSize(blocked, 120)).not.toThrow();
    expect(loadSize(blocked)).toBe(SIZES.usual);
    expect(loadSize(null)).toBe(SIZES.usual);
  });

  it("moves layout widths with the size and leaves other queries alone", () => {
    expect(scaleQuery("(max-width: 900px)", 1.2)).toBe("(max-width: 1080px)");
    expect(scaleQuery("(min-width: 600px) and (max-width: 1140px)", 0.9)).toBe("(min-width: 540px) and (max-width: 1026px)");
    expect(scaleQuery("(prefers-reduced-motion: reduce)", 1.5)).toBe("(prefers-reduced-motion: reduce)");
  });

  it("finds the same place whether or not the browser counts the scaling", () => {
    // A 1,280-pixel window at 150%: Chrome reports the real pixels, Safari the page's own units.
    const real = { left: 300, right: 1200, bottom: 600, width: 900 };
    expect(toWindow(real, 1280, 1280)).toEqual(real);
    const safari = toWindow({ left: 200, right: 800, bottom: 400, width: 600 }, 1280 / 1.5, 1280);
    for (const edge of ["left", "right", "bottom", "width"] as const) expect(safari[edge]).toBeCloseTo(real[edge]);
    expect(toWindow(real, 0, 1280)).toEqual(real);
  });
});
