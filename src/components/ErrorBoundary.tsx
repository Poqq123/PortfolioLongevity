import { Component, type ReactNode } from "react";
import { defaultSettings, settingsToUrl } from "../lib/storage";

/**
 * Opens the default plan. A link's plan comes before the one kept in this browser, so this gets past a plan that stops
 * the page. It goes in the query, unlike other links, because a change after "#" wouldn't load the page again, and it says
 * nothing about anyone. Made ahead of time, so it's there whatever goes wrong later.
 */
const newPlan = settingsToUrl(defaultSettings);

/** What's shown when the page can't go on. It works nothing out, so it can't stop for the same reason. */
export function StoppedNote() {
  return (
    <main className="workspace">
      <section className="card stopped" role="alert">
        <img src={import.meta.env.BASE_URL + "favicon.svg"} alt="" width="40" height="40" />
        <h1>This page stopped working</h1>
        <p>Your plan is still here. Reload the page to pick up where you left off.</p>
        <div className="stopped-actions">
          <button type="button" className="btn btn-primary" onClick={() => window.location.reload()}>Reload the page</button>
          <a className="btn btn-outline" href={newPlan}>Start a new plan</a>
        </div>
        <p className="stopped-more">If it stops again, start a new plan. Your saved plans stay in this browser either way.</p>
      </section>
    </main>
  );
}

/** Puts a way back on screen when something inside fails. Without it, React takes the whole page away. */
export class ErrorBoundary extends Component<{ children: ReactNode }, { stopped: boolean }> {
  state = { stopped: false };

  static getDerivedStateFromError() {
    return { stopped: true };
  }

  render() {
    return this.state.stopped ? <StoppedNote /> : this.props.children;
  }
}
