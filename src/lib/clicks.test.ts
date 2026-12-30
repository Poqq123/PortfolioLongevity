import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { afterClick, CLICK_LIMIT, watchClicks } from "./clicks";

/** As much of a page as this needs: somewhere for the mouse button to go down and come up. */
function openPage() {
  const page = new EventTarget();
  vi.stubGlobal("window", page);
  watchClicks();
  return {
    press: (type = "button") => page.dispatchEvent(Object.defineProperty(new Event("mousedown"), "target", { value: { type } })),
    release: () => page.dispatchEvent(new Event("mouseup"))
  };
}

describe("something that can move the page", () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => {
    vi.runAllTimers();
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("waits for a click to be over, and then happens once", () => {
    const { press, release } = openPage();
    const act = vi.fn();
    press();
    afterClick(act);
    vi.advanceTimersByTime(CLICK_LIMIT - 1);
    expect(act).not.toHaveBeenCalled();
    release();
    expect(act).toHaveBeenCalledTimes(1);
    release();
    vi.runAllTimers();
    expect(act).toHaveBeenCalledTimes(1);
  });

  it("happens at once without a click, or on a slider or a menu, which act as soon as they’re pressed", () => {
    const { press } = openPage();
    const act = vi.fn();
    afterClick(act);
    expect(act).toHaveBeenCalledTimes(1);
    press("range");
    afterClick(act);
    expect(act).toHaveBeenCalledTimes(2);
    press("select-one");
    afterClick(act);
    expect(act).toHaveBeenCalledTimes(3);
    // Tab, some time after a press that the page never saw the end of.
    press();
    vi.advanceTimersByTime(1);
    afterClick(act);
    expect(act).toHaveBeenCalledTimes(4);
  });

  it("doesn’t wait for a click that’s already over, however soon it comes after it", () => {
    const { press, release } = openPage();
    const act = vi.fn();
    press();
    release();
    afterClick(act);
    expect(act).toHaveBeenCalledTimes(1);
  });

  it("only waits so long, as the page isn’t always told that the button came up", () => {
    const { press } = openPage();
    const act = vi.fn();
    press();
    afterClick(act);
    vi.advanceTimersByTime(CLICK_LIMIT);
    expect(act).toHaveBeenCalledTimes(1);
  });
});
