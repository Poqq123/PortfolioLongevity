import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import App from "./App";
import { ErrorBoundary } from "./components/ErrorBoundary";
import { watchClicks } from "./lib/clicks";
import { applySize, loadSize, sizeLateStyles } from "./lib/scale";
import { browserStorage } from "./lib/storage";
import "./styles.css";

// Before the first drawing, so the page never jumps from one size to another.
applySize(loadSize(browserStorage()));
sizeLateStyles();
watchClicks();

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <ErrorBoundary>
      <App />
    </ErrorBoundary>
  </StrictMode>
);
