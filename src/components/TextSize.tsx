import { useEffect, useId, useRef, useState, type CSSProperties } from "react";
import { ALargeSmall, Minus, Plus } from "lucide-react";
import { applySize, loadSize, saveSize, SIZE_KEY, SIZES, windowBox } from "../lib/scale";
import type { StorageLike } from "../lib/storage";

/** As in the stylesheet, which narrows it on a screen without the room. */
const PANEL_WIDTH = 300;

/** The header button and panel for making everything on the page bigger or smaller. */
export function TextSize({ storage }: { storage: StorageLike | null }) {
  const [size, setSize] = useState(() => loadSize(storage));
  const [open, setOpen] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const id = useId();

  // Another tab can change the size too.
  useEffect(() => {
    const onStorage = (event: StorageEvent) => {
      if (event.key !== null && event.key !== SIZE_KEY) return;
      const next = loadSize(storage);
      applySize(next);
      setSize(next);
    };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, [storage]);

  const change = (next: number) => {
    const kept = Math.min(SIZES.max, Math.max(SIZES.min, next));
    applySize(kept);
    saveSize(storage, kept);
    setSize(kept);
  };

  // The panel is placed once, when it opens, and never scales: the slider stays under the pointer while the page changes.
  const place = () => {
    if (!button.current || !panel.current) return;
    const from = windowBox(button.current);
    panel.current.style.top = `${Math.round(from.bottom + 8)}px`;
    // Lined up with the button's right end, unless that would push the other side off a narrow screen.
    const room = document.documentElement.clientWidth;
    panel.current.style.right = `${Math.round(Math.max(12, Math.min(room - from.right, room - PANEL_WIDTH - 12)))}px`;
  };

  const fill = ((size - SIZES.min) / (SIZES.max - SIZES.min)) * 100;
  return (
    <>
      <button
        ref={button}
        type="button"
        className="btn btn-ghost size-btn"
        popoverTarget={id}
        aria-expanded={open}
        aria-label="Text size"
        title="Text size"
        onClick={place}
      >
        <ALargeSmall size={22} aria-hidden="true" />
      </button>
      <div
        ref={panel}
        id={id}
        popover="auto"
        className="size-panel"
        role="dialog"
        aria-label="Text size"
        onToggle={event => setOpen(event.newState === "open")}
      >
        <div className="size-head">
          <label htmlFor={id + "-range"}>Text size</label>
          <output htmlFor={id + "-range"}>{size}%</output>
        </div>
        <div className="size-row">
          <button type="button" className="icon-btn" aria-label="Smaller" disabled={size <= SIZES.min} onClick={() => change(size - SIZES.step)}>
            <Minus size={18} aria-hidden="true" />
          </button>
          <input
            id={id + "-range"}
            className="range"
            type="range"
            min={SIZES.min}
            max={SIZES.max}
            step={SIZES.step}
            value={size}
            aria-valuetext={`${size}%`}
            style={{ "--fill": `${fill}%` } as CSSProperties}
            onChange={event => change(event.currentTarget.valueAsNumber)}
          />
          <button type="button" className="icon-btn" aria-label="Larger" disabled={size >= SIZES.max} onClick={() => change(size + SIZES.step)}>
            <Plus size={18} aria-hidden="true" />
          </button>
        </div>
        <div className="size-foot">
          <span>Applies to the whole page.</span>
          <button type="button" className="link-btn" disabled={size === SIZES.usual} onClick={() => change(SIZES.usual)}>Reset</button>
        </div>
      </div>
    </>
  );
}
