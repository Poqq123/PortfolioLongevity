/** Whether the mouse button is going down right now, on something that acts once it comes up again. */
let pressing = false;

/** The longest to wait for that. The page isn't always told that the button came up, such as after a drag or a right-click. */
export const CLICK_LIMIT = 1000;

/** Watches for the mouse button going down, so `afterClick` knows when there's a click to wait for. */
export function watchClicks(): void {
  const onMouseDown = (event: Event) => {
    // A slider moves as soon as it's pressed, so nothing has to wait for it.
    pressing = (event.target as HTMLInputElement).type !== "range";
    // The field that was being typed in loses its focus to this right away. If it does so later, it's for another reason.
    setTimeout(() => {
      pressing = false;
    });
  };
  // Caught on the way down, so it's known before anything else reacts to it.
  window.addEventListener("mousedown", onMouseDown, { capture: true });
}

/**
 * Does something that can move the page, once the click that's going on is over. If what's being clicked moved before the
 * button came up, the browser wouldn't count it as a click, and nothing would happen.
 */
export function afterClick(act: () => void): void {
  if (!pressing) {
    act();
    return;
  }
  const finish = () => {
    clearTimeout(limit);
    window.removeEventListener("mouseup", finish, { capture: true });
    act();
  };
  const limit = setTimeout(finish, CLICK_LIMIT);
  // Also on the way down: the click itself comes right after this, and has to find everything as it is by then.
  window.addEventListener("mouseup", finish, { capture: true });
}
