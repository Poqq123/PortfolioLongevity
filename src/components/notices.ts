import { useState } from "react";

/** Why a box doesn't show what was typed, and the value it shows instead. */
export interface BoxNotice {
  text: string;
  value: number | null;
}

/**
 * Keeps why boxes don't show what was typed into them. Each box has a note of its own, which stays until that box
 * changes or is typed in again, so going on to the next one leaves it there to read.
 */
export function useNotices() {
  const [notices, setNotices] = useState<Record<string, BoxNotice | null>>({});
  return {
    /** A box's note, for as long as the box has the value it's about. */
    noteFor: (key: string, value: number | null) => {
      const notice = notices[key];
      return notice && notice.value === value ? notice.text : null;
    },
    /** Gives a box a note, or with null takes its note away. */
    setNotice: (key: string, notice: BoxNotice | null) =>
      setNotices(all => (notice || all[key] ? { ...all, [key]: notice } : all)),
    /** Takes away the note of every box whose key starts like this, or of every box. */
    clearNotices: (start = "") =>
      setNotices(all => Object.fromEntries(Object.entries(all).filter(([key]) => !key.startsWith(start))))
  };
}

export type Notices = ReturnType<typeof useNotices>;
