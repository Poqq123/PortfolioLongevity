import type { ComponentProps } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { clampInput, currency, inputConfig } from "../lib/projection";
import { ValueBox } from "./ValueBox";

type Input = ComponentProps<"input">;
type Handler<Key extends keyof Input> = Parameters<NonNullable<Input[Key]>>[0];

/**
 * Goes into a box that holds $5,600, types these one after another, and leaves it again. There's no page here to do that
 * on, so the box's own handlers are called while it renders, each with what the last one left behind.
 */
function visit(...typed: string[]) {
  const onChange = vi.fn<(value: number) => void>();
  const onClear = vi.fn<() => void>();
  const read: unknown[] = [];
  const steps: ((input: Input) => void)[] = [
    input => input.onFocus?.({ currentTarget: { select: vi.fn() } } as unknown as Handler<"onFocus">),
    ...typed.map(value => (input: Input) => input.onChange?.({ currentTarget: { value } } as Handler<"onChange">)),
    input => input.onBlur?.({} as Handler<"onBlur">)
  ];
  const { min, max, low, high } = inputConfig("spend");
  const Visit = () => {
    const box = ValueBox({
      ...{ min, max, low, high, onChange, onClear },
      value: 5600,
      kind: "money",
      format: currency,
      clamp: value => clampInput("spend", value),
      onNotice: vi.fn(),
      label: "Monthly spending now"
    });
    read.push(box.props.value);
    steps.shift()?.(box.props);
    return box;
  };
  renderToStaticMarkup(<Visit />);
  return { read, set: onChange.mock.calls.flat(), cleared: onClear.mock.calls.length };
}

describe("a box for an amount", () => {
  it("shows the plain number while someone's in it, and changes nothing when they only pass through", () => {
    expect(visit()).toEqual({ read: ["$5,600", "5600", "$5,600"], set: [], cleared: 0 });
  });

  it("takes what's typed, even the amount it already has", () => {
    expect(visit("6", "6k")).toMatchObject({ read: ["$5,600", "5600", "6", "6k", "$5,600"], set: [6000] });
    expect(visit("5600")).toMatchObject({ set: [5600], cleared: 0 });
  });

  it("is only cleared by emptying it, and keeps its amount when it can't read what's typed", () => {
    expect(visit("")).toMatchObject({ set: [], cleared: 1 });
    expect(visit("a lot")).toMatchObject({ set: [], cleared: 0 });
  });
});
