import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ADDRESS_GAP, paceAddress } from "./address";

/** Safari's rule: an error for every change past 100, until the seconds since it began counting are up. */
function safari(seconds: number) {
  const bar = {
    address: "",
    refused: 0,
    replace(next: string) {
      if (Date.now() - began > seconds * 1000) {
        began = Date.now();
        count = 0;
      }
      if (count >= 100) {
        bar.refused++;
        throw new DOMException("Attempt to use history.replaceState() more than 100 times", "SecurityError");
      }
      count++;
      bar.address = next;
    }
  };
  let began = -Infinity;
  let count = 0;
  return bar;
}

/** A slider being dragged, which changes the plan 60 times a second. */
function drag(change: (address: string) => void, seconds: number) {
  for (let n = 1; n <= seconds * 60; n++) {
    change(`?s=${n}`);
    vi.advanceTimersByTime(1000 / 60);
  }
}

describe("the address", () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());

  // 100 changes in 10 seconds, or in 30 in older versions.
  it.each([10, 30])("keeps up with a long drag within Safari’s limit for %s seconds", seconds => {
    expect(() => drag(safari(seconds).replace, 2)).toThrow("more than 100 times");

    const bar = safari(seconds);
    drag(paceAddress(bar.replace), 90);
    vi.advanceTimersByTime(ADDRESS_GAP);
    expect(bar.refused).toBe(0);
    expect(bar.address).toBe("?s=5400");
  });

  it("shows a change on its own at once", () => {
    const show = vi.fn();
    const change = paceAddress(show);
    change("?s=1");
    expect(show).toHaveBeenLastCalledWith("?s=1");
    vi.advanceTimersByTime(ADDRESS_GAP);
    change("?s=2");
    expect(show).toHaveBeenLastCalledWith("?s=2");
    vi.advanceTimersByTime(ADDRESS_GAP * 5);
    expect(show).toHaveBeenCalledTimes(2);
  });

  it("skips to the newest of several in a row", () => {
    const show = vi.fn();
    const change = paceAddress(show);
    for (const address of ["?s=1", "?s=2", "?s=3"]) change(address);
    vi.advanceTimersByTime(ADDRESS_GAP);
    expect(show.mock.calls).toEqual([["?s=1"], ["?s=3"]]);
  });

  it("goes on after the browser refuses a change", () => {
    const show = vi.fn().mockImplementationOnce(() => { throw new Error("refused"); });
    const change = paceAddress(show);
    expect(() => change("?s=1")).not.toThrow();
    change("?s=2");
    vi.advanceTimersByTime(ADDRESS_GAP);
    expect(show).toHaveBeenLastCalledWith("?s=2");
  });
});
