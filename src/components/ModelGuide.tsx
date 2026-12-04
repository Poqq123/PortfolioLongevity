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
            <dt>Today’s buying power (Real) vs. Future dollars (Nominal)</dt>
            <dd>
              <b>Today’s buying power (Real)</b> adjusts every future dollar for inflation so you can see what your money is worth in today’s grocery and rent prices. <b>Future dollars (Nominal)</b> shows the raw number printed on a future bank statement—which looks much larger after 30–60 years solely because inflation makes everything cost more.
            </dd>
            <dt>Initial withdrawal rate &amp; the “4% Rule”</dt>
            <dd>
              Your first year’s total spending divided by your starting portfolio (for example, $12,000/month = $144,000/year on a $3M portfolio = <b>4.80%</b>). Classic retirement research suggests a <b>4%</b> starting withdrawal rate historically survived most 30-year retirements.
            </dd>
            <dt>Max sustainable spend</dt>
            <dd>
              The highest monthly amount you can spend (growing with inflation each year) so your portfolio lasts your exact time horizon and reaches <b>$0</b> at the end of the final year.
            </dd>
            <dt>Keep nest egg intact (Capital-preserving spend)</dt>
            <dd>
              The monthly budget where you live solely off your post-inflation investment gains. Because you leave enough growth behind to keep pace with inflation, your starting portfolio never loses purchasing power.
            </dd>
            <dt>Sequence-of-returns risk (Market stress tests)</dt>
            <dd>
              Even if the market averages 8% per year over 40 years, experiencing a market crash in <b>Years 1–2</b> hurts far more than a crash in Year 25. Selling investments while prices are down permanently shrinks the shares left to rebound when the market recovers.
            </dd>
          </dl>
        ) : (
          <dl className="guide-list">
            <dt>Monthly compounding &amp; end-of-month withdrawals</dt>
            <dd>
              Each month, your balance grows by the compound monthly equivalent of your annual return rate: <code>(1 + r)^(1/12) - 1</code>. Your monthly spending is withdrawn at the end of each month.
            </dd>
            <dt>Annual inflation step-ups</dt>
            <dd>
              Your target monthly spend stays constant during Year 1. At the start of each following year, your monthly withdrawal steps up by your annual inflation rate to maintain the same standard of living.
            </dd>
            <dt>Portfolio longevity count</dt>
            <dd>
              Longevity counts the total number of months where your full target withdrawal is covered. If the balance falls below your monthly target, the simulator pays out the remaining balance and marks that year and month as the depletion point.
            </dd>
            <dt>Stress test scenarios</dt>
            <dd>
              Stress modes override the annual return and inflation rates during the opening years of retirement (for example, -20% in Year 1 and -10% in Year 2 for an early bear market) and then resume your chosen baseline assumptions for the remaining years.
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
