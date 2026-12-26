import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { defaultSettings, openingSettings, saveLatestPlan, type StorageLike } from "../lib/storage";
import { ErrorBoundary } from "./ErrorBoundary";

function stopped() {
  const boundary = new ErrorBoundary({ children: "everything else" });
  boundary.state = ErrorBoundary.getDerivedStateFromError();
  return renderToStaticMarkup(boundary.render());
}

describe("when the page stops working", () => {
  it("stays out of the way until then", () => {
    expect(renderToStaticMarkup(<ErrorBoundary>everything else</ErrorBoundary>)).toBe("everything else");
  });

  it("says so instead of leaving the page blank, with a way back", () => {
    const html = stopped();
    expect(html).toContain('role="alert"');
    expect(html).toContain("This page stopped working");
    expect(html).toContain("Reload the page");
    expect(html).not.toContain("everything else");
  });

  it("starts a new plan even when the one kept in this browser is what stops it", () => {
    const kept = new Map<string, string>();
    const storage: StorageLike = { getItem: key => kept.get(key) ?? null, setItem: (key, value) => void kept.set(key, value), removeItem: key => void kept.delete(key) };
    const troubled = { ...defaultSettings, values: { ...defaultSettings.values, spend: 9000 } };
    saveLatestPlan(storage, troubled);
    expect(openingSettings("", storage)).toEqual(troubled);

    const link = /href="(\?[^"]+)"/.exec(stopped())?.[1].replaceAll("&amp;", "&") ?? "";
    expect(openingSettings(link, storage)).toEqual(defaultSettings);
  });
});
