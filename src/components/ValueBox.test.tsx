import { useState, type ComponentProps } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { watchClicks } from "../lib/clicks";
import { clampInput, currency, inputConfig } from "../lib/projection";
import { ValueBox } from "./ValueBox";

type Input = ComponentProps<"input">;
type Handler<Key extends keyof Input> = Parameters<NonNullable<Input[Key]>>[0];

/**
 * Goes into a box that holds $5,600, types these one after another, and leaves it again. A number among them is a slider
 * moving the amount to it. There's no page here to do that on, so the box's own handlers are called while it renders,
 * each with what the last one left behind.
 */
function visit(...typed: (string | number)[]) {
  const set: number[] = [];
  const onClear = vi.fn<() => void>();
  const drafts: (string | null)[] = [];
  const read: unknown[] = [];
  const steps: ((input: Input, slide: (value: number) => void) => void)[] = [
    input => input.onFocus?.({ currentTarget: { select: vi.fn() } } as unknown as Handler<"onFocus">),
    ...typed.map(next => (input: Input, slide: (value: number) => void) =>
      typeof next === "number" ? slide(next) : input.onChange?.({ currentTarget: { value: next } } as Handler<"onChange">)),
    input => input.onBlur?.({} as Handler<"onBlur">)
  ];
  const { min, max, low, high } = inputConfig("spend");
  const Visit = () => {
    const [value, slide] = useState(5600);
    const box = ValueBox({
      ...{ min, max, low, high, value, onClear },
      onChange: next => set.push(next),
      kind: "money",
      format: currency,
      clamp: next => clampInput("spend", next),
      onNotice: vi.fn(),
      onDraft: text => drafts.push(text),
      label: "Monthly spending now"
    });
    read.push(box.props.value);
    steps.shift()?.(box.props, slide);
    return box;
  };
  renderToStaticMarkup(<Visit />);
  return { read, set, drafts, cleared: onClear.mock.calls.length };
}

describe("a box for an amount", () => {
  afterEach(() => void vi.unstubAllGlobals());

  it("shows the plain number while someone's in it, and changes nothing when they only pass through", () => {
    expect(visit()).toMatchObject({ read: ["$5,600", "5600", "$5,600"], set: [], cleared: 0 });
  });

  it("takes what's typed, even the amount it already has", () => {
    expect(visit("6", "6k")).toMatchObject({ read: ["$5,600", "5600", "6", "6k", "$5,600"], set: [6000] });
    expect(visit("5600")).toMatchObject({ set: [5600], cleared: 0 });
  });

  it("is only cleared by emptying it, and keeps its amount when it can't read what's typed", () => {
    expect(visit("")).toMatchObject({ set: [], cleared: 1 });
    expect(visit("a lot")).toMatchObject({ set: [], cleared: 0 });
  });

  it("leaves the last word to a slider that moves the amount after something’s typed", () => {
    expect(visit("7000", 8000)).toMatchObject({ read: ["$5,600", "5600", "7000", "8000", "$8,000"], set: [], cleared: 0 });
  });

  it("says what’s being typed, and when that’s over", () => {
    expect(visit("6", "6k").drafts).toEqual(["6", "6k", null]);
    expect(visit("a lot").drafts).toEqual(["a lot", null]);
  });

  it("lets a click that ends it go first, which would miss if the page moved under it", () => {
    const page = new EventTarget();
    vi.stubGlobal("window", page);
    watchClicks();
    page.dispatchEvent(new Event("mousedown"));
    const { set } = visit("7000");
    expect(set).toEqual([]);
    page.dispatchEvent(new Event("mouseup"));
    expect(set).toEqual([7000]);
  });
});
