import { useState, type CSSProperties } from "react";
import { SlidersHorizontal, Percent, Pencil, Sparkles, ShieldCheck } from "lucide-react";
import {
  clampInput,
  currency,
  formatInput,
  inputs,
  type Assumptions,
  type Benchmarks,
  type InputKey
} from "../lib/projection";

interface Props {
  values: Assumptions;
  benchmarks: Benchmarks;
  onChange: (key: InputKey, value: number) => void;
}

export function Inputs({ values, benchmarks, onChange }: Props) {
  const [editingKey, setEditingKey] = useState<InputKey | null>(null);
  const [draft, setDraft] = useState("");

  const startEdit = (key: InputKey) => {
    setEditingKey(key);
    setDraft(String(values[key]));
  };

  const commitEdit = (key: InputKey) => {
    const cleaned = Number(draft.replace(/[^0-9.-]/g, ""));
    if (Number.isFinite(cleaned) && draft.trim() !== "") {
      onChange(key, clampInput(key, cleaned));
    }
    setEditingKey(null);
  };

  const { initialWithdrawalRate, realReturnRate, maxSustainableSpend, capitalPreservingSpend } = benchmarks;
  const maxSustainableRate = values.portfolio > 0 ? (maxSustainableSpend * 12 / values.portfolio) * 100 : 0;

  let rateGuidance = "Within the classic 4% safe withdrawal guideline";
  let rateTone = "safe";
  if (initialWithdrawalRate > maxSustainableRate + 0.01) {
    rateGuidance = "Above the sustainable rate — portfolio will run out early";
    rateTone = "warn";
  } else if (initialWithdrawalRate > 4.5) {
    rateGuidance = "Higher than the 4% rule — relies on strong market returns";
    rateTone = "caution";
  }

  return (
    <section className="card inputs-card" aria-labelledby="inputs-title">
      <div className="panel-heading">
        <span className="icon-tile"><SlidersHorizontal size={18} /></span>
        <div>
          <h2 id="inputs-title">Simulation inputs</h2>
          <p className="panel-subtitle">Drag any slider or click a green value badge to type an exact number.</p>
        </div>
      </div>

      <div className="slider-list">
        {inputs.map(({ key, label, hint, min, max, step, low, high }) => {
          const value = values[key];
          const formatted = formatInput(key, value);
          const isEditing = editingKey === key;
          const fillPercent = Math.min(100, Math.max(0, ((value - min) / (max - min)) * 100));

          return (
            <div className="control" key={key}>
              <div className="control-label">
                <label htmlFor={key}>{label}</label>
                {isEditing ? (
                  <input
                    type="number"
                    className="badge-input"
                    value={draft}
                    min={min}
                    max={max}
                    step={step}
                    autoFocus
                    aria-label={`Edit ${label}`}
                    onChange={e => setDraft(e.currentTarget.value)}
                    onBlur={() => commitEdit(key)}
                    onKeyDown={e => {
                      if (e.key === "Enter") commitEdit(key);
                      if (e.key === "Escape") setEditingKey(null);
                    }}
                  />
                ) : (
                  <button
                    type="button"
                    className="value-badge"
                    onClick={() => startEdit(key)}
                    title="Click to type an exact value"
                    aria-label={`${label}: ${formatted}. Click to type an exact value`}
                  >
                    <output htmlFor={key} aria-live="off">{formatted}</output>
                    <Pencil size={11} aria-hidden="true" />
                  </button>
                )}
              </div>
              <p className="control-hint">{hint}</p>
              <input
                id={key}
                type="range"
                min={min}
                max={max}
                step={step}
                value={value}
                aria-valuetext={formatted}
                style={{ "--fill": fillPercent + "%" } as CSSProperties}
                onChange={event => onChange(key, event.currentTarget.valueAsNumber)}
              />
              <div className="range-limits" aria-hidden="true">
                <span>{low}</span>
                <span>{high}</span>
              </div>
            </div>
          );
        })}
      </div>

      <div className="benchmarks-box" aria-label="Spending benchmarks and plain-English metrics">
        <div className="withdrawal-rate">
          <div className="rate-header">
            <span><Percent size={15} />Initial withdrawal rate</span>
            <strong>{initialWithdrawalRate.toFixed(2)}%/yr</strong>
          </div>
          <p className={`rate-guidance ${rateTone}`}>
            {rateGuidance} · Real return after inflation: <b>{realReturnRate >= 0 ? "+" : ""}{realReturnRate.toFixed(1)}%/yr</b>
          </p>
        </div>

        <div className="benchmark-grid">
          <div className="benchmark-item">
            <div className="benchmark-top">
              <span className="benchmark-title"><Sparkles size={13} />Max sustainable spend</span>
              <button
                type="button"
                className="apply-chip"
                onClick={() => onChange("spend", clampInput("spend", Math.round(maxSustainableSpend)))}
                title="Set monthly spend to the maximum sustainable amount"
              >
                Apply
              </button>
            </div>
            <strong className="benchmark-val">{currency(Math.round(maxSustainableSpend))}/mo</strong>
            <p className="benchmark-desc">
              Highest monthly budget that lasts all {values.years} years under steady returns (ends at $0).
            </p>
          </div>

          <div className="benchmark-item">
            <div className="benchmark-top">
              <span className="benchmark-title"><ShieldCheck size={13} />Keep nest egg intact</span>
              <button
                type="button"
                className="apply-chip"
                disabled={capitalPreservingSpend <= 0}
                onClick={() => onChange("spend", clampInput("spend", Math.round(capitalPreservingSpend)))}
                title="Set monthly spend to preserve your starting portfolio's buying power"
              >
                Apply
              </button>
            </div>
            <strong className="benchmark-val">
              {capitalPreservingSpend > 0 ? `${currency(Math.round(capitalPreservingSpend))}/mo` : "$0/mo"}
            </strong>
            <p className="benchmark-desc">
              {capitalPreservingSpend > 0
                ? "Spends only post-inflation gains so your starting portfolio's buying power never shrinks."
                : "Requires market return to exceed inflation to preserve buying power."}
            </p>
          </div>
        </div>
      </div>
    </section>
  );
}
