import { useMemo, useState } from "react";
import { ArrowRight, X } from "lucide-react";
import { countYears, formatSuccess, formatTargetRate, lastsUntil, targetVerdict } from "../lib/format";
import { clampWhole } from "../lib/extras";
import { yearsShown } from "../lib/outcome";
import { compactMoney, currency, inputConfig, scenarios } from "../lib/projection";
import { drawNormals } from "../lib/simulation";
import { samePlan, type PlanSettings, type SavedPlan } from "../lib/storage";
import {
  balanceInput,
  carryForward,
  fitHorizon,
  mostYears,
  plannedSpend,
  trackPlan,
  whyNotOnScreen,
  yearsSince,
  type Position
} from "../lib/track";
import { useNotices, type BoxNotice } from "./notices";
import { toneIcon } from "./toneIcon";
import { FieldNote, ValueBox } from "./ValueBox";

interface Props {
  /** The saved plan to check. */
  plan: SavedPlan;
  /** The plan on screen. */
  current: PlanSettings;
  /** Puts a plan on screen. */
  onOpen: (settings: PlanSettings) => void;
  onClose: () => void;
}

const { min, max, low, high } = inputConfig("spend");
const spendInput = { min, max, low, high };

type Box = "years" | "balance" | "spend";

const headlines: Record<Position, string> = { ahead: "Ahead of plan", on: "On track", behind: "Behind plan" };

/** Checks a saved plan against what someone has today, and works out the odds from here. */
export function TrackCheck({ plan: { name, savedAt, settings }, current, onOpen, onClose }: Props) {
  const most = mostYears(settings);
  const [years, setYears] = useState(() => Math.min(most, yearsSince(savedAt, Date.now())));
  const [balance, setBalance] = useState<number | null>(null);
  // Follows the plan until it's been typed in.
  const [spent, setSpent] = useState<number | null>(null);
  const notices = useNotices();
  // The plan that was on screen before this one's was put there.
  const [before, setBefore] = useState<PlanSettings | null>(null);

  const planned = plannedSpend(settings, years);
  const spend = spent ?? planned;
  // The plan's own markets, so its odds are the ones it had, and the ones it has once it's on screen.
  const draws = useMemo(() => drawNormals(settings.seed), [settings.seed]);
  const track = useMemo(
    () => (balance === null ? null : trackPlan(settings, { years, balance, spend }, draws)),
    [settings, years, balance, spend, draws]
  );

  const values: Record<Box, number | null> = { years, balance, spend };
  const noteFor = (key: Box) => notices.noteFor(key, values[key]);
  const box = (key: Box) => ({
    id: `track-${key}`,
    onNotice: (next: BoxNotice | null) => notices.setNotice(key, next),
    describedBy: `track-${key}-hint${noteFor(key) ? ` track-${key}-note` : ""}`
  });
  const scenario = settings.scenario === "steady" ? null : scenarios.find(({ key }) => key === settings.scenario);
  const left = balance === null ? null : carryForward(settings, { years, balance, spend });

  return (
    <section className="card track-card" id="track-check" aria-labelledby="track-title" tabIndex={-1}>
      <div className="card-head track-head">
        <div>
          <h2 id="track-title">Is “{name}” on track?</h2>
          <p className="card-sub">Enter what you have today. Do this about once a year, or after a big change.</p>
        </div>
        <button type="button" className="icon-btn" aria-label="Close the check" onClick={onClose}>
          <X size={16} aria-hidden="true" />
        </button>
      </div>

      <div className="track-fields">
        <div className="field">
          <label htmlFor="track-balance">Savings today</label>
          <ValueBox
            {...balanceInput}
            {...box("balance")}
            value={balance}
            kind="money"
            format={currency}
            clamp={next => clampWhole(next, balanceInput)}
            onChange={setBalance}
            onClear={() => setBalance(null)}
            label="Savings today"
            placeholder="Such as $950k"
          />
          <p className="field-hint" id="track-balance-hint">The total on your latest statements.{settings.extras.accounts?" The estimate scales your saved account balances proportionally.":""}</p>
          <FieldNote id="track-balance-note" text={noteFor("balance")} />
        </div>
        <div className="field">
          <label htmlFor="track-spend">Monthly spending now</label>
          <ValueBox
            {...spendInput}
            {...box("spend")}
            value={spend}
            kind="money"
            format={currency}
            clamp={next => clampWhole(next, spendInput)}
            onChange={setSpent}
            onClear={() => setSpent(null)}
            label="Monthly spending now"
          />
          <p className="field-hint" id="track-spend-hint">
            {spent === null || spent === planned ? "What the plan has you spending by now. Change it if you spend more or less." : `The plan has ${currency(planned)} by now.`}
          </p>
          <FieldNote id="track-spend-note" text={noteFor("spend")} />
        </div>
        <div className="field">
          <label htmlFor="track-years">Years into the plan</label>
          <ValueBox
            {...{ min: 0, max: most, low: "0", high: String(most) }}
            {...box("years")}
            value={years}
            kind="years"
            format={String}
            clamp={next => clampWhole(next, { min: 0, max: most })}
            onChange={setYears}
            label="Years into the plan"
          />
          <p className="field-hint" id="track-years-hint">
            {savedAt > 0 ? `Counted from when you saved it, ${savedOn(savedAt)}.` : "Whole years since the plan began."}
          </p>
          <FieldNote id="track-years-note" text={noteFor("years")} />
        </div>
      </div>

      <div role="status">
        {track && left && balance !== null && (
          <Result {...{ settings, balance, spend, track, left }} />
        )}
      </div>

      {left && (
        <GoOn
          left={left}
          current={current}
          before={before}
          onOpen={next => {
            setBefore(current);
            onOpen(next);
          }}
          onUndo={() => {
            if (before) onOpen(before);
            setBefore(null);
          }}
        />
      )}
      {scenario && (
        <p className="track-foot">Leaves out the {scenario.shortLabel} stress test this plan was saved with, since that tries a bad start.</p>
      )}
    </section>
  );
}

/** "$834K" or "$1.05M": as close as a comparison with a whole plan needs. */
const rounded = (amount: number) => compactMoney(amount, amount < 1_000_000 ? 0 : 2);

/** The date a plan was saved: "Dec 25, 2025". */
const savedOn = (savedAt: number) => new Date(savedAt).toLocaleDateString("en-US", { dateStyle: "medium" });

interface ResultProps {
  settings: PlanSettings;
  balance: number;
  spend: number;
  track: ReturnType<typeof trackPlan>;
  /** What's left of the plan, starting from today. */
  left: PlanSettings;
}

function Result({ settings, balance, spend, track: { expected, before, now }, left }: ResultProps) {
  const { tone, label } = targetVerdict(now.successRate,(left.extras.target??90)/100);
  const Icon = toneIcon[tone];
  const age = left.ages?.you ?? null;
  const lasts = lastsUntil(now.lasts, yearsShown(left), age);
  const room = now.successSpend - spend;
  const start = settings.values.portfolio;
  return (
    <div className={`track-result tone-${tone}`}>
      <p className="track-verdict">
        <Icon size={17} aria-hidden="true" />
        <span>
          <b>{expected ? headlines[expected.position] : "Just started"}</b>
          {" · "}
          {formatTargetRate(now.successRate)} success from here · {label}
        </span>
      </p>
      <dl className="track-figures">
        <div>
          <dt>{expected ? "The plan expected" : "You started with"}</dt>
          <dd>
            <b>{expected ? `About ${rounded(expected.p50)}` : rounded(start)}</b>
            <span>
              {expected
                ? `${rounded(expected.p10)} to ${rounded(expected.p90)} in 8 of 10 markets. You have ${rounded(balance)}, more than in ${formatSuccess(expected.beats)} of them.`
                : `You have ${rounded(balance)}. Within the first year, that says more about the markets than the plan.`}
            </span>
          </dd>
        </div>
        <div>
          <dt>Lasts from here</dt>
          <dd>
            <b>{age === null ? lasts : capitalizeTo(lasts)}</b>
            <span>
              In at least {left.extras.target??90}% of markets, with {countYears(left.values.years)} of the plan to go. The success rate was {formatTargetRate(before)} at the start.
            </span>
          </dd>
        </div>
        <div>
          <dt>Most to spend for {left.extras.target??90}% success</dt>
          <dd>
            <b>{currency(now.successSpend)}<small>/mo</small></b>
            <span>
              {Math.abs(room) < 1
                ? "Exactly what you spend now."
                : room > 0
                  ? `${currency(room)} more than you spend now.`
                  : `${currency(-room)} less than you spend now.`}
            </span>
          </dd>
        </div>
      </dl>
    </div>
  );
}

/** "to 84" as a figure on its own: "To 84". */
const capitalizeTo = (text: string) => text.replace(/^to /, "To ");

interface GoOnProps {
  left: PlanSettings;
  current: PlanSettings;
  before: PlanSettings | null;
  onOpen: (settings: PlanSettings) => void;
  onUndo: () => void;
}

/** Puts what's left of the plan on screen as today's plan, to change it or save it for next year. */
function GoOn({ left, current, before, onOpen, onUndo }: GoOnProps) {
  const blocked = whyNotOnScreen(left);
  const next = fitHorizon(left);
  const onScreen = samePlan(next, current);
  const longer = next.values.years > left.values.years;
  return (
    <div className="track-go">
      {onScreen ? (
        <p>
          Today’s plan is on screen. Save it under <b>Saved plans</b> to check against it next year.{" "}
          {before && <button type="button" className="link-btn" onClick={onUndo}>Undo</button>}
        </p>
      ) : (
        <>
          <button type="button" className="btn btn-outline" disabled={blocked !== null} onClick={() => onOpen(next)}>
            Continue from today
            <ArrowRight size={15} aria-hidden="true" />
          </button>
          <p>
            {blocked ?? `Puts these numbers on screen as your new plan, so you can adjust it.${longer ? ` The shortest horizon is ${next.values.years} years, so it runs a little longer.` : ""}`}
          </p>
        </>
      )}
    </div>
  );
}
