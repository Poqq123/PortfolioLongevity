/**
 * Goes somewhere as the page opens, and again as each late stylesheet or font comes in and moves things, until it's all
 * there or the reader takes over. Safari starts the app without waiting for its stylesheet (WebKit bug 261655), so the
 * first try can land far off. Returns a way to stop.
 */
export function arrive(go: () => void): () => void {
  const stopper = new AbortController();
  const { signal } = stopper;
  const stop = () => stopper.abort();
  const goAgain = () => {
    if (!signal.aborted) go();
  };
  for (const act of ["pointerdown", "touchstart", "wheel", "keydown"]) window.addEventListener(act, stop, { signal, passive: true });
  // A stylesheet's own event doesn't bubble, so it's caught on the way down.
  document.addEventListener("load", goAgain, { signal, capture: true });
  const finish = () => {
    goAgain();
    void document.fonts.ready.then(() => {
      goAgain();
      stop();
    });
  };
  if (document.readyState === "complete") finish();
  else {
    go();
    window.addEventListener("load", finish, { signal });
  }
  return stop;
}
