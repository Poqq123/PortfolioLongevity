import { useEffect, useId, useLayoutEffect, useRef, useState, type ChangeEvent, type FormEvent, type RefObject } from "react";
import { Bookmark, Check, Columns2, Download, Trash2, Upload, X } from "lucide-react";
import { backupName, backupText, describeRestore, MAX_BACKUP_BYTES, readBackup, restoreBackup } from "../lib/backup";
import { downloadFile } from "../lib/download";
import { describeExtras } from "../lib/extras";
import { uncapitalize } from "../lib/format";
import { modelDefinition, RECOMMENDED_MODEL } from "../lib/models";
import { MAX_COMPARED } from "../lib/outcome";
import { compactMoney, currency, scenarios } from "../lib/projection";
import { nextCheck, reminderFile, reminderName } from "../lib/reminder";
import {
  cleanName,
  findByName,
  loadSavedPlans,
  MAX_NAME_LENGTH,
  remembersLatest,
  removePlan,
  restorePlan,
  samePlan,
  setRemembersLatest,
  STORAGE_KEYS,
  suggestName,
  upsertPlan,
  writeSavedPlans,
  type PlanSettings,
  type SavedPlan,
  type StorageLike
} from "../lib/storage";
import { yearsSince } from "../lib/track";

interface Props {
  toggleRef: RefObject<HTMLButtonElement | null>;
  /** This browser's storage, or null when the browser won't let the page keep anything. */
  storage: StorageLike | null;
  /** The plans saved there. */
  plans: readonly SavedPlan[];
  onPlansChange: (plans: SavedPlan[]) => void;
  /** The plan on screen. */
  current: PlanSettings;
  /** Puts a plan on screen. */
  onOpen: (settings: PlanSettings) => void;
  /** The saved plans shown side by side with the plan on screen. */
  compared: readonly SavedPlan[];
  /** Adds a saved plan to them, or takes it out. */
  onCompare: (id: string) => void;
  /** Goes to where they're shown. */
  onShowComparison: () => void;
  /** Opens the yearly check for a saved plan. */
  onSync?:()=>void;
  onCheck: (id: string) => void;
}

interface Status {
  text: string;
  error?: boolean;
  undo?: () => void;
}

const WRITE_FAILED = "Couldn’t save: this browser’s storage is full or blocked.";

/** One line on what a plan sets up: "$3M · $12,000/mo · 60 yrs · Early crash · guardrails", or "35 yrs from 60" with an age. */
function describePlan({ values, scenario, flexible, extras, ages, model }: PlanSettings): string {
  const age = ages?.you ?? null;
  const parts = [compactMoney(values.portfolio), `${currency(values.spend)}/mo`, `${values.years} yrs${age === null ? "" : ` from ${age}`}`];
  if (scenario !== "steady") parts.push(scenarios.find(item => item.key === scenario)?.shortLabel ?? scenario);
  if (flexible) parts.push("guardrails");
  parts.push(...describeExtras(extras, age));
  if (model !== RECOMMENDED_MODEL) parts.push(uncapitalize(modelDefinition(model).label));
  return parts.join(" · ");
}

/** "Dec 25, 2025" */
const formatDay = (day: Date) => day.toLocaleDateString("en-US", { dateStyle: "medium" });

/** "Saved Dec 25, 2025", and how long ago once it's been a year. */
function savedWhen(savedAt: number, now: number): string {
  const years = yearsSince(savedAt, now);
  const date = formatDay(new Date(savedAt));
  return `Saved ${date}${years > 0 ? `, ${years === 1 ? "a year" : `${years} years`} ago` : ""}`;
}

/** The header button and panel for saving the plan on screen in this browser, and opening or deleting saved ones. */
export function SavedPlans({
  toggleRef,
  storage,
  plans,
  onPlansChange: setPlans,
  current,
  onOpen,
  compared,
  onCompare,
  onShowComparison,
  onCheck,onSync
}: Props) {
  const [open, setOpen] = useState(false);
  // When the page or the panel was last opened, to tell which plans are due their yearly check.
  const [now, setNow] = useState(() => Date.now());
  const [remember, setRemember] = useState(() => (storage ? remembersLatest(storage) : false));
  const [name, setName] = useState("");
  // The plan last opened or saved here: the form offers its name, so saving again updates it.
  const [activeId, setActiveId] = useState<string | null>(null);
  // What the last action did, with a way to undo it until the panel closes.
  const [status, setStatus] = useState<Status | null>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const nameRef = useRef<HTMLInputElement>(null);
  const statusRef = useRef<HTMLDivElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const id = useId();

  // Another tab can save or delete plans, or stop remembering: keep this tab's list and checkbox in step.
  useEffect(() => {
    if (!storage) return;
    const onStorage = (event: StorageEvent) => {
      if (event.key === null || event.key === STORAGE_KEYS.saved) setPlans(loadSavedPlans(storage));
      if (event.key === null || event.key === STORAGE_KEYS.remember) setRemember(remembersLatest(storage));
    };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, [storage, setPlans]);

  // While open, Escape closes the panel and puts focus back on its button; a press anywhere else just closes it.
  useEffect(() => {
    if (!open) return;
    const close = () => {
      setOpen(false);
      setStatus(null);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      close();
      toggleRef.current?.focus();
    };
    const onPointerDown = (event: PointerEvent) => {
      if (!wrapRef.current?.contains(event.target as Node)) close();
    };
    document.addEventListener("keydown", onKeyDown);
    document.addEventListener("pointerdown", onPointerDown);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      document.removeEventListener("pointerdown", onPointerDown);
    };
  }, [open, toggleRef]);

  // Opening selects the suggested name, so typing replaces it and Enter saves it.
  useEffect(() => {
    if (!open) return;
    nameRef.current?.focus();
    nameRef.current?.select();
  }, [open]);

  // What an action did is told near the top, which can be scrolled out of sight by a button further down.
  useLayoutEffect(() => {
    const panel = panelRef.current;
    const place = statusRef.current;
    if (status && panel && place && place.offsetTop < panel.scrollTop) panel.scrollTop = place.offsetTop;
  }, [status]);

  const show = () => {
    // Read afresh: another tab may have changed things while this panel was closed.
    const latest = storage ? loadSavedPlans(storage) : [];
    setPlans(latest);
    if (storage) setRemember(remembersLatest(storage));
    setNow(Date.now());
    const active = latest.find(plan => plan.id === activeId) ?? latest.find(plan => samePlan(plan.settings, current));
    setName(active?.name ?? suggestName(latest));
    setStatus(null);
    setOpen(true);
  };

  const hide = (returnFocus: boolean) => {
    setOpen(false);
    setStatus(null);
    if (returnFocus) toggleRef.current?.focus();
  };

  /** Writes the list of saved plans, or says why it couldn't. */
  const commit = (next: SavedPlan[]): boolean => {
    if (!storage || !writeSavedPlans(storage, next)) {
      setStatus({ text: WRITE_FAILED, error: true });
      return false;
    }
    setPlans(next);
    return true;
  };

  const cleaned = cleanName(name);
  const match = findByName(plans, cleaned);
  const upToDate = match !== undefined && samePlan(match.settings, current);

  const save = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!storage || cleaned === "" || upToDate) return;
    const { plans: next, plan, index, replaced } = upsertPlan(loadSavedPlans(storage), cleaned, current, Date.now());
    if (!commit(next)) return;
    setActiveId(plan.id);
    setName(plan.name);
    setStatus(
      replaced
        ? {
            text: `Updated “${plan.name}”.`,
            undo: () => {
              if (commit(restorePlan(loadSavedPlans(storage), replaced, index))) {
                setStatus({ text: `Put back the earlier “${replaced.name}”.` });
              }
            }
          }
        : { text: `Saved “${plan.name}”.` }
    );
  };

  const openPlan = (plan: SavedPlan) => {
    if (samePlan(plan.settings, current)) return;
    const before = { settings: current, activeId, name };
    onOpen(plan.settings);
    setActiveId(plan.id);
    setName(plan.name);
    setStatus({
      text: `Opened “${plan.name}”.`,
      undo: () => {
        onOpen(before.settings);
        setActiveId(before.activeId);
        setName(before.name);
        setStatus({ text: "Back to the plan you had before." });
      }
    });
  };

  const deletePlan = (plan: SavedPlan) => {
    if (!storage) return;
    const { plans: next, removed, index } = removePlan(loadSavedPlans(storage), plan.id);
    if (!removed) {
      // Another tab got there first.
      setPlans(next);
      return;
    }
    if (!commit(next)) return;
    setStatus({
      text: `Deleted “${removed.name}”.`,
      undo: () => {
        if (commit(restorePlan(loadSavedPlans(storage), removed, index))) setStatus({ text: `Restored “${removed.name}”.` });
      }
    });
    // The row's buttons are gone, so keep focus in the panel rather than dropping it to the page.
    panelRef.current?.focus();
  };

  const remind = (plan: SavedPlan) => {
    const at = Date.now();
    downloadFile(reminderName(plan), reminderFile(plan, window.location.origin + window.location.pathname, at), "text/calendar");
    setStatus({
      text: `Open the downloaded file to add “${plan.name}” to your calendar, every year from ${formatDay(nextCheck(plan, at))}. Its link holds the plan’s numbers, so keep it off shared calendars.`
    });
  };

  const downloadBackup = () => {
    if (!storage) return;
    // Read afresh, so plans another tab has just saved are in it.
    const latest = loadSavedPlans(storage);
    downloadFile(backupName(Date.now()), backupText(latest), "application/json");
    setStatus({ text: `Downloaded a backup of ${latest.length === 1 ? "your plan" : `all ${latest.length} plans`}. It’s only as new as today, so download another after you save changes.` });
  };

  const restoreFrom = async (event: ChangeEvent<HTMLInputElement>) => {
    const input = event.currentTarget;
    const file = input.files?.[0];
    if (!storage || !file) return;
    const text = file.size > MAX_BACKUP_BYTES ? "" : await file.text().catch(() => null);
    // Cleared, so picking the same file again counts as a change.
    input.value = "";
    if (text === null) {
      setStatus({ text: "Couldn’t open that file. Nothing was changed.", error: true });
      return;
    }
    const backup = readBackup(text);
    if ("problem" in backup) {
      setStatus({ text: backup.problem, error: true });
      return;
    }
    const restored = restoreBackup(loadSavedPlans(storage), backup.plans);
    if (restored.added.length > 0 && !commit(restored.plans)) return;
    const added = new Set(restored.added.map(plan => plan.id));
    setStatus({
      text: describeRestore(restored, backup),
      undo: added.size === 0 ? undefined : () => {
        if (commit(loadSavedPlans(storage).filter(plan => !added.has(plan.id)))) setStatus({ text: "Took the restored plans out again." });
      }
    });
  };

  const changeRemember = (on: boolean) => {
    if (!storage) return;
    if (setRemembersLatest(storage, on, current)) setRemember(on);
    else setStatus({ text: "Couldn’t change this: this browser’s storage is full or blocked.", error: true });
  };

  const titleId = `${id}-title`;
  const nameId = `${id}-name`;
  const hintId = `${id}-hint`;
  const rememberId = `${id}-remember`;
  const replacing = match !== undefined && !upToDate;
  // Saving anything newer starts the year again.
  const due = plans.length > 0 && yearsSince(Math.max(...plans.map(plan => plan.savedAt)), now) > 0;

  return (
    <div
      className="plans"
      ref={wrapRef}
      onBlur={event => {
        // Tabbing out of the panel closes it, as clicking outside does.
        const next = event.relatedTarget;
        if (open && next instanceof Node && !event.currentTarget.contains(next)) hide(false);
      }}
    >
      <button
        ref={toggleRef}
        type="button"
        className="btn btn-outline"
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        title={due ? "It’s been a year since you saved a plan: see if you’re on track" : "Save this plan in your browser, or open one you saved"}
        onClick={() => (open ? hide(false) : show())}
      >
        <Bookmark size={16} aria-hidden="true" />
        <span className="btn-label">Saved plans</span>
        {due && <span className="plans-due"><span className="sr-only">, one is due its yearly check</span></span>}
      </button>

      {open && (
        <div id={id} ref={panelRef} className="plans-panel" role="dialog" aria-labelledby={titleId} tabIndex={-1}>
          <div className="plans-head">
            <div>
              <h2 id={titleId}>Saved plans</h2>
              <p className="plans-sub">{onSync?"Saved locally until you choose to upload.":"Kept in this browser only. Nothing is uploaded."}</p>
            </div>
            <button type="button" className="icon-btn" aria-label="Close saved plans" onClick={() => hide(true)}>
              <X size={18} aria-hidden="true" />
            </button>
          </div>

          {storage ? (
            <>
              <form className="plans-save" onSubmit={save}>
                <label className="plans-label" htmlFor={nameId}>Save what’s on screen as</label>
                <div className="plans-save-row">
                  <input
                    ref={nameRef}
                    id={nameId}
                    className="text-input"
                    type="text"
                    autoComplete="off"
                    spellCheck={false}
                    maxLength={MAX_NAME_LENGTH}
                    value={name}
                    aria-describedby={replacing ? hintId : undefined}
                    onChange={event => setName(event.currentTarget.value)}
                  />
                  <button
                    type="submit"
                    className="btn btn-primary"
                    disabled={cleaned === "" || upToDate}
                    title={upToDate ? "Already saved with exactly what’s on screen" : undefined}
                  >
                    {upToDate && <Check size={15} aria-hidden="true" />}
                    {upToDate ? "Saved" : replacing ? "Replace" : "Save"}
                  </button>
                </div>
                {replacing && (
                  <p className="plans-hint" id={hintId}>
                    Replaces the plan you saved as “{match.name}”.
                  </p>
                )}
              </form>

              <div role="status" ref={statusRef}>
                {status && (
                  <p className={status.error ? "plans-status is-error" : "plans-status"}>
                    <span>{status.text}</span>
                    {status.undo && (
                      <button
                        type="button"
                        className="link-btn"
                        onClick={() => {
                          status.undo?.();
                          panelRef.current?.focus();
                        }}
                      >
                        Undo
                      </button>
                    )}
                  </p>
                )}
              </div>

              {plans.length > 0 ? (
                <ul className="plans-list" aria-label="Your saved plans">
                  {plans.map(plan => {
                    const onScreen = samePlan(plan.settings, current);
                    const isCompared = compared.includes(plan);
                    const isFull = !isCompared && compared.length >= MAX_COMPARED;
                    return (
                      <li key={plan.id} className={onScreen ? "plan-row is-current" : "plan-row"}>
                        <button
                          type="button"
                          className="plan-open"
                          aria-current={onScreen ? "true" : undefined}
                          title={onScreen ? "This plan is on screen" : `Open “${plan.name}”`}
                          onClick={() => openPlan(plan)}
                        >
                          <span className="plan-name">{plan.name}</span>
                          <span className="plan-meta">{describePlan(plan.settings)}</span>
                          {onScreen && (
                            <span className="plan-tag">
                              <Check size={13} aria-hidden="true" />
                              On screen
                            </span>
                          )}
                        </button>
                        <button
                          type="button"
                          className="icon-btn plan-compare"
                          aria-pressed={isCompared}
                          aria-label={`Compare “${plan.name}” side by side`}
                          title={
                            isCompared
                              ? "Stop comparing"
                              : isFull
                                ? `Up to ${MAX_COMPARED} saved plans fit side by side`
                                : "Compare side by side with the plan on screen"
                          }
                          disabled={isFull}
                          onClick={() => onCompare(plan.id)}
                        >
                          <Columns2 size={15} aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          className="icon-btn plan-delete"
                          aria-label={`Delete “${plan.name}”`}
                          title="Delete"
                          onClick={() => deletePlan(plan)}
                        >
                          <Trash2 size={15} aria-hidden="true" />
                        </button>
                        <p className="plan-check">
                          <span>{plan.savedAt > 0 && savedWhen(plan.savedAt, now)}</span>
                          <span className="plan-links">
                            <button
                              type="button"
                              className="link-btn"
                              aria-label={`Remind me every year to check “${plan.name}”`}
                              title="Get a yearly calendar event with a link to this plan"
                              onClick={() => remind(plan)}
                            >
                              Remind me
                            </button>
                            <button
                              type="button"
                              className="link-btn"
                              aria-label={`Check if “${plan.name}” is on track`}
                              onClick={() => {
                                hide(false);
                                onCheck(plan.id);
                              }}
                            >
                              Am I on track?
                            </button>
                          </span>
                        </p>
                      </li>
                    );
                  })}
                </ul>
              ) : (
                <p className="plans-empty">No saved plans yet. Name the plan on screen and save it to come back to it any time.</p>
              )}

              {plans.length > 0 && (
                <div className="plans-compare">
                  <p>
                    {compared.length === 0 ? (
                      <>
                        Use <Columns2 size={13} aria-hidden="true" /> to see up to {MAX_COMPARED} plans side by side with what’s on screen.
                      </>
                    ) : (
                      `Comparing ${compared.length} saved ${compared.length === 1 ? "plan" : "plans"} with what’s on screen.`
                    )}
                  </p>
                  {compared.length > 0 && (
                    <button
                      type="button"
                      className="btn btn-outline btn-sm"
                      onClick={() => {
                        hide(false);
                        onShowComparison();
                      }}
                    >
                      See them
                    </button>
                  )}
                </div>
              )}

              {onSync&&<button className="btn btn-outline" type="button" onClick={()=>{hide(false);onSync()}}>Sync selected plans</button>}
              <div className="plans-backup">
                <h3>Keep a copy</h3>
                <p>Browsers can clear saved plans. Safari does if you use it for 7 days without coming back here.</p>
                <div className="plans-backup-row">
                  {plans.length > 0 && (
                    <button type="button" className="btn btn-outline btn-sm" aria-label="Download a backup" onClick={downloadBackup}>
                      <Download size={15} aria-hidden="true" />Download
                    </button>
                  )}
                  <button type="button" className="btn btn-outline btn-sm" onClick={() => fileRef.current?.click()}>
                    <Upload size={15} aria-hidden="true" />Restore a backup
                  </button>
                  <input ref={fileRef} type="file" accept=".json,application/json" hidden aria-label="Backup file" onChange={restoreFrom} />
                </div>
              </div>

              <div className="plans-remember">
                <input
                  id={rememberId}
                  type="checkbox"
                  checked={remember}
                  aria-describedby={`${rememberId}-note`}
                  onChange={event => changeRemember(event.currentTarget.checked)}
                />
                <div>
                  <label htmlFor={rememberId}>Remember my latest changes</label>
                  <p className="plans-remember-note" id={`${rememberId}-note`}>
                    {remember
                      ? "Opening Longview without a link picks up where you left off."
                      : "Nothing is kept between visits except the plans you save."}
                  </p>
                </div>
              </div>
            </>
          ) : (
            <p className="plans-empty">
              This browser isn’t letting Longview keep anything, as happens in some private modes. Use Share to keep a link to this plan instead.
            </p>
          )}
        </div>
      )}
    </div>
  );
}
