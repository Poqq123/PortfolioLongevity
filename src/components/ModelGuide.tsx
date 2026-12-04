import { useEffect, useRef, useState } from "react";
import { BookOpen, HelpCircle, Calculator, X } from "lucide-react";

export function ModelGuide({ onClose }: { onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const [tab, setTab] = useState<"glossary" | "math">("glossary");

  useEffect(() => {
    const dialog = ref.current;
    dialog?.showModal();
    return () => dialog?.close();
  }, []);

  return (
    <dialog
      ref={ref}
      aria-labelledby="guide-title"
      onCancel={onClose}
      onClick={event => {
        if (event.target === ref.current) onClose();
      }}
    >
      <div className="guide-content">
        <div className="guide-heading">
          <span className="icon-tile"><BookOpen size={19} /></span>
          <div>
            <h2 id="guide-title">Plain-English guide &amp; model rules</h2>
            <p className="guide-subtitle">What every term means and how the simulator calculates your longevity.</p>
          </div>
          <button className="close-btn" aria-label="Close model guide" onClick={onClose}>
            <X size={19} />
          </button>
        </div>

        <div className="guide-tabs" role="tablist" aria-label="Guide sections">
          <button
            type="button"
            role="tab"
            aria-selected={tab === "glossary"}
            onClick={() => setTab("glossary")}
          >
            <HelpCircle size={15} />Plain-English glossary
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === "math"}
            onClick={() => setTab("math")}
          >
            <Calculator size={15} />How the math works
          </button>
        </div>

        {tab === "glossary" ? (
          <dl className="guide-list">
            <dt>Standard 4% Rule (Green line)</dt>
            <dd>
              A popular retirement rule of thumb (from the Trinity Study) where you withdraw <b>4%</b> of your starting portfolio in Year 1 ($10,000/month on a $3M portfolio) and increase that dollar amount each year with inflation. Historically, this funded most 30-year retirements.
            </dd>
            <dt>Conservative 3% Rule (Gold line)</dt>
            <dd>
              A safer benchmark favored for longer retirements (40–60+ years) or early retirees. You withdraw <b>3%</b> of your starting portfolio in Year 1 ($7,500/month on a $3M portfolio) and adjust annually for inflation, leaving more principal invested to compound and weather market crashes.
            </dd>
            <dt>Today’s buying power (Real) vs. Future dollars (Nominal)</dt>
            <dd>
              <b>Today’s buying power (Real)</b> removes inflation so every future dollar is shown in terms of what it can buy today. <b>Future dollars (Nominal)</b> shows the unadjusted balance on a future bank statement—which looks much larger decades from now because inflation makes everything cost more.
            </dd>
            <dt>Max sustainable spend &amp; Keep nest egg intact</dt>
            <dd>
              <b>Max sustainable spend</b> is the exact monthly budget that spends your portfolio down to <b>$0</b> at the end of your chosen time horizon. <b>Keep nest egg intact</b> is the monthly budget that spends only post-inflation investment gains so your starting portfolio’s real purchasing power never shrinks.
            </dd>
            <dt>Sequence-of-returns risk (Market stress tests)</dt>
            <dd>
              Even if the market averages 8% per year over the long run, experiencing a crash in <b>Years 1–2</b> hurts far more than a crash later on. Withdrawing cash while prices are down permanently reduces the shares left to recover.
            </dd>
          </dl>
        ) : (
          <dl className="guide-list">
            <dt>Monthly compounding &amp; end-of-month withdrawals</dt>
            <dd>
              Each month, your balance grows by the compound monthly equivalent of your annual return rate: <code>(1 + r)^(1/12) - 1</code>. Your monthly spending is withdrawn at the end of each month.
            </dd>
            <dt>Three simultaneous projection curves</dt>
            <dd>
              The simulator runs three parallel monthly cash-flow projections using your exact market return, inflation, and stress-test settings: your <b>Custom Spend</b>, the <b>Standard 4% Rule</b> (<code>0.04 × Portfolio / 12</code> in Year 1), and the <b>Conservative 3% Rule</b> (<code>0.03 × Portfolio / 12</code> in Year 1).
            </dd>
            <dt>Annual inflation step-ups</dt>
            <dd>
              Target monthly spending stays constant during Year 1. At the start of each following year, all three strategies step up their monthly withdrawal by that year’s inflation rate to preserve purchasing power.
            </dd>
            <dt>Portfolio longevity count</dt>
            <dd>
              Longevity counts the total number of months where your full target withdrawal is covered. If the balance falls below your monthly target, the simulator pays out the remaining balance and marks that year and month as the depletion point.
            </dd>
          </dl>
        )}

        <p className="guide-note">
          This simulator is an educational planning model. It excludes taxes, advisory fees, and external income sources such as Social Security or pensions.
        </p>
      </div>
    </dialog>
  );
}
