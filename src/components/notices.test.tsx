import { isValidElement, useState, type ReactElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { noExtras, type Extras } from "../lib/extras";
import { defaultSettings, type PlanSettings } from "../lib/storage";
import App from "../App";
import { AccountsEditor } from "./Goals";
import { Inputs } from "./Inputs";
import { MoneyItems, TaxesAndFees } from "./MoreInputs";
import { useNotices } from "./notices";
import { TrackCheck } from "./TrackCheck";

/** What these tests use of the elements on a page. */
interface Parts {
  id?: string;
  className?: string;
  title?: string;
  "aria-label"?: string;
  value?: unknown;
  disabled?: boolean;
  children?: ReactNode;
  onFocus?: (event: object) => void;
  onChange?: (event: object) => void;
  onBlur?: (event: object) => void;
  onClick?: (event: object) => void;
}

type Page = ReactElement<Parts>[];
type Step = (page: Page) => void;

/** Every element something puts on a page. Its components are called in place, which leaves all of what they remember to the one that's rendering. */
function draw(node: ReactNode): Page {
  if (Array.isArray(node)) return node.flatMap(draw);
  if (!isValidElement<Parts>(node)) return [];
  const { type, props } = node;
  return typeof type === "function" ? draw((type as (props: Parts) => ReactNode)(props)) : [node, ...draw(props.children)];
}

const words = (node: ReactNode): string =>
  Array.isArray(node) ? node.map(words).join("") : isValidElement<Parts>(node) ? words(node.props.children) : typeof node === "string" ? node : "";

/** The first box, slider or button with this label, title, id or text. */
function find(page: Page, name: string): Parts {
  const found = page.find(({ type, props }) => (type === "input" || type === "button") && [props["aria-label"], props.title, props.id, words(props.children)].includes(name));
  if (!found) throw new Error(`There's no “${name}” on the page.`);
  return found.props;
}

const enter = (box: string): Step => page => find(page, box).onFocus?.({ currentTarget: { select: () => {} } });
const write = (box: string, text: string): Step => page => find(page, box).onChange?.({ currentTarget: { value: text } });
const leave = (box: string): Step => page => find(page, box).onBlur?.({});
const type = (box: string, text: string) => [enter(box), write(box, text), leave(box)];
const slide = (slider: string, value: number): Step => page => find(page, slider).onChange?.({ currentTarget: { valueAsNumber: value } });
const press = (button: string): Step => page => find(page, button).onClick?.({});

/** The page once someone has done all this, one thing after another. There's no page here, so each is done while what the last one left is drawn. */
function pageAfter(start: ReactNode, ...steps: (Step | Step[])[]): Page {
  const left = steps.flat();
  const seen: Page[] = [];
  const Drawing = () => {
    const [, drawAgain] = useState({});
    const page = draw(start);
    seen.push(page);
    const step = left.shift();
    if (step) {
      step(page);
      drawAgain({});
    }
    return null;
  };
  renderToStaticMarkup(<Drawing />);
  return seen[seen.length - 1];
}

/** The notes on that page. */
const notesAfter = (start: ReactNode, ...steps: (Step | Step[])[]) =>
  pageAfter(start, ...steps).filter(({ props }) => props.className === "field-note").map(words);

/** Your plan. As on the page, it keeps running to the same age when yours changes. */
function Plan({ start }: { start?: Partial<PlanSettings> }) {
  const [plan, setPlan] = useState({ ...defaultSettings, ...start });
  const patch = (next: Partial<PlanSettings>) => setPlan(now => ({ ...now, ...next }));
  const { values, ages } = plan;
  return (
    <Inputs
      {...plan}
      over={[]}
      notices={useNotices()}
      onExtrasChange={extras => patch({ extras })}
      onAgesChange={next => patch({ ages: next, values: { ...values, years: values.years + (ages?.you ?? 0) - (next?.you ?? 0) } })}
      onFlexibleChange={flexible => patch({ flexible })}
      onMaxCutChange={maxCut => patch({ maxCut })}
      onChange={(key, value) => setPlan(now => ({ ...now, values: { ...now.values, [key]: value } }))}
      onReset={() => setPlan(defaultSettings)}
      onUndoReset={null}
      models={null}
      shortcuts={null}
    />
  );
}

/** The parts of a plan that start folded away, or that can come and go, on their own. */
function More({ start }: { start?: Partial<Extras> }) {
  const [extras, setExtras] = useState({ ...noExtras, ...start });
  const shared = { extras, notices: useNotices(), onChange: setExtras };
  return start ? <MoneyItems {...shared} horizonYears={30} age={null} couple={false} /> : <TaxesAndFees {...shared} />;
}

const check = (
  <TrackCheck
    plan={{ id: "one", name: "Plan 1", savedAt: Date.now(), settings: defaultSettings }}
    current={defaultSettings}
    onOpen={() => {}}
    onClose={() => {}}
  />
);

const pension = { name: "Pension", monthly: 900, from: 5, to: 9, rises: true };
const unreadSpending = "Couldn’t read “a lot”, so this is still $12,000.";

describe("notes on what was typed", () => {
  it("stay when someone goes on to the next box, which can have a note of its own", () => {
    const typed = type("Monthly spending now", "a lot");
    expect(notesAfter(check, typed)).toEqual([unreadSpending]);
    expect(notesAfter(check, typed, enter("Years into the plan"))).toEqual([unreadSpending]);
    expect(notesAfter(check, typed, type("Years into the plan", "soon"))).toEqual([unreadSpending, "Couldn’t read “soon”, so this is still 0."]);
    expect(notesAfter(<Plan />, type("Monthly spending", "50"), type("Savings", "?"), enter("Your age"))).toEqual([
      "“50” is below the $100 minimum, so this is set to $100.",
      expect.stringContaining("Couldn’t read “?”")
    ]);
  });

  it("go once something's typed in their box again, or it no longer has the amount they're about", () => {
    const typed = type("Monthly spending now", "a lot");
    expect(notesAfter(check, typed, enter("Monthly spending now"), leave("Monthly spending now"))).toEqual([unreadSpending]);
    expect(notesAfter(check, typed, enter("Monthly spending now"), write("Monthly spending now", "7"))).toEqual([]);
    // The spending follows the plan, which has more of it by then.
    expect(notesAfter(check, typed, type("Years into the plan", "5"))).toEqual([]);
  });

  it("don't come back when a button or a slider returns to that amount", () => {
    expect(notesAfter(<Plan />, type("Monthly spending", "50"), press("Increase spending by $100"), press("Decrease spending by $100"))).toEqual([]);
    const taxed = type("Tax rate, exact value", "90");
    expect(notesAfter(<More />, taxed, enter("Annual fee, exact value"))).toEqual(["“90” is above the 50% maximum, so this is set to 50.0%."]);
    expect(notesAfter(<More />, taxed, slide("tax", 20), slide("tax", 50))).toEqual([]);
  });

  it("go when the limits they're about move", () => {
    const line = <More start={{ incomes: [pension] }} />;
    const typed = [...type("Pension: to year", "2"), ...type("Pension: per month", "some")];
    expect(notesAfter(line, typed)).toEqual(["Couldn’t read “some”, so this is still $900.", "“2” is below the year 5 minimum, so this is set to 5."]);
    expect(notesAfter(line, typed, type("Pension: from year", "3"))).toEqual(["Couldn’t read “some”, so this is still $900."]);

    const plan = <Plan start={{ ages: { you: 60, partner: null } }} />;
    const late = type("Plan until age", "300");
    expect(notesAfter(plan, late)).toEqual([expect.stringContaining("“300” is above the age")]);
    expect(notesAfter(plan, late, type("Your age", "61"))).toEqual([]);
  });

  it("don't end up on another line when theirs is removed, or in another plan", () => {
    const lines = <More start={{ incomes: [pension, { ...pension, name: "Rent" }] }} />;
    const typed = type("Pension: per month", "some");
    expect(notesAfter(lines, typed)).toEqual(["Couldn’t read “some”, so this is still $900."]);
    expect(notesAfter(lines, typed, press("Remove"))).toEqual([]);
    const unread = type("Savings", "some");
    expect(notesAfter(<App />, unread)).toEqual([expect.stringContaining("Couldn’t read “some”")]);
    expect(notesAfter(<App />, unread, press("Restore the default inputs"))).toEqual([]);
  });
});

describe("what one of a couple spends", () => {
  const drop = "Spending for one";
  const checks = ["Social Security", "Partner’s Social Security"].map(name => ({ ...pension, name, to: null }));
  const couple = <Plan start={{ ages: { you: 63, partner: 61 }, extras: { ...noExtras, incomes: checks } }} />;

  it("is only asked for a plan with a partner", () => {
    expect(() => find(pageAfter(<Plan start={{ ages: { you: 63, partner: null } }} />), drop)).toThrow();
    expect(find(pageAfter(couple), drop).value).toBe("20% less");
  });

  it("takes a percentage, 0 included, and explains one it can’t use", () => {
    for (const [typed, shown] of [["30", "30% less"], ["35%", "35% less"], ["0", "0% less"]]) {
      expect(find(pageAfter(couple, type(drop, typed)), drop).value).toBe(shown);
    }
    expect(notesAfter(couple, type(drop, "95"))).toEqual(["“95” is above the 90% maximum, so this is set to 90% less."]);
  });

  it("comes with what happens to their Social Security", () => {
    const text = pageAfter(couple).filter(({ props }) => props.className === "field-hint").map(words);
    expect(text.find(hint => hint.startsWith("How much less"))).toContain("Only the larger Social Security check keeps coming.");
    expect(text.filter(hint => hint.includes("only the larger Social Security check keeps coming"))).toHaveLength(2);
  });
});

describe("the least to end with", () => {
  const goal = "Minimum ending balance";
  const after = (...typed: string[]) => find(pageAfter(<Plan />, ...typed.map(text => type(goal, text))), goal).value;

  it("takes an amount however it’s written", () => {
    expect(after()).toBe("$0");
    for (const text of ["500000", "500,000", "$500,000", "500k", "$0.5M"]) expect(after(text), text).toBe("$500,000");
  });

  it("goes back to nothing when it’s emptied, but not when it can’t be read", () => {
    expect(after("500k", "")).toBe("$0");
    expect(after("500k", "a lot")).toBe("$500,000");
    expect(notesAfter(<Plan />, type(goal, "500k"), type(goal, "a lot"))).toEqual(["Couldn’t read “a lot”, so this is still $500,000."]);
    expect(notesAfter(<Plan />, type(goal, "200M"))).toEqual(["“200M” is above the $100M maximum, so this is set to $100,000,000."]);
  });
});

describe("the balance of each account", () => {
  const editor = <AccountsEditor extras={noExtras} total={1_200_000} change={() => {}} />;
  const said = (page: Page) => page.filter(({ props }) => "aria-live" in props).map(words).join();

  it("takes an amount however it’s written", () => {
    const page = pageAfter(editor, type("Taxable", "$300,000"), type("Traditional IRA", "0.5M"), type("Roth", "400k"));
    expect(["Taxable", "Traditional IRA", "Roth"].map(name => find(page, name).value)).toEqual(["$300,000", "$500,000", "$400,000"]);
    expect(said(page)).toBe("Balances match savings");
    expect(find(page, "Apply accounts").disabled).toBe(false);
  });

  it("counts towards the total while it’s being typed", () => {
    const page = pageAfter(editor, enter("Taxable"), write("Taxable", "1.5M"));
    expect(said(page)).toBe("$300,000 over total");
    expect(find(page, "Apply accounts").disabled).toBe(true);
    expect(said(pageAfter(editor, enter("Roth"), write("Roth", "1.2M")))).toBe("Balances match savings");
  });

  it("can’t be applied while what’s typed can’t be read, even if the amounts from before add up", () => {
    const added = type("Roth", "1.2M");
    expect(find(pageAfter(editor, added), "Apply accounts").disabled).toBe(false);
    expect(find(pageAfter(editor, added, enter("Roth"), write("Roth", "35x")), "Apply accounts").disabled).toBe(true);
    // Once the box is left, its note says that the amount is still the old one.
    expect(find(pageAfter(editor, added, type("Roth", "35x")), "Apply accounts").disabled).toBe(false);
    expect(notesAfter(editor, added, type("Roth", "35x"))).toEqual(["Couldn’t read “35x”, so this is still $1,200,000."]);
  });

  it("says why when it isn’t what was typed", () => {
    expect(notesAfter(editor, type("Taxable", "300x"), type("Roth", "2M"))).toEqual([
      "Couldn’t read “300x”, so this is still $0.",
      "“2M” is above the $1,200,000 maximum, so this is set to $1,200,000."
    ]);
  });
});
