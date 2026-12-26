/**
 * The least time between two changes of the address, in milliseconds. Safari throws an error after 100 changes in 10
 * seconds, or in 30 in older versions, and dragging a slider changes the plan about 60 times a second.
 */
export const ADDRESS_GAP = 400;

/**
 * Keeps an address up to date without changing it too often. The first one is shown at once. While more keep coming,
 * only the newest is shown after each gap, so it always ends on the last.
 */
export function paceAddress(show: (address: string) => void, gap = ADDRESS_GAP): (address: string) => void {
  let waiting: string | null = null;
  let resting = false;
  const showNext = () => {
    resting = waiting !== null;
    if (waiting === null) return;
    const address = waiting;
    waiting = null;
    setTimeout(showNext, gap);
    try {
      show(address);
    } catch {
      // The browser refused. The page works without it, and the next change tries again.
    }
  };
  return address => {
    waiting = address;
    if (!resting) showNext();
  };
}

/** Shows a plan's link in the address bar, replacing the one there. */
export const showAddress = paceAddress(address => window.history.replaceState(null, "", address));
