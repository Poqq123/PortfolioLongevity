/** How the simulated markets are made. */
export type MarketModel = "varying" | "history" | "steady";

export interface ModelDefinition {
  key: MarketModel;
  label: string;
  /** What it does, for someone choosing between them. */
  summary: string;
  /** For beside the number of markets, or null when there's nothing to add. */
  caption: string | null;
}

export const MODELS: readonly ModelDefinition[] = [
  {
    key: "varying",
    label: "Inflation that varies",
    summary: "Returns are random, and inflation runs above or below yours for years at a time, as much as it has since 1947.",
    caption: "inflation varies"
  },
  {
    key: "history",
    label: "Real history, reshuffled",
    summary: "Strings of real years from 1928 to 2025 in random order, moved to your return, volatility and inflation. Crashes and inflation come the way they really did.",
    caption: "from real history"
  },
  {
    key: "steady",
    label: "Steady inflation",
    summary: "Returns are random, but inflation is exactly yours every year. The simplest, but it leaves out the risk of rising prices.",
    caption: null
  }
];

/** What new plans start with. */
export const RECOMMENDED_MODEL: MarketModel = "varying";

/** What plans and links from before there was a choice were made with. They keep it, so their numbers don't change. */
export const ORIGINAL_MODEL: MarketModel = "steady";

export const isMarketModel = (value: unknown): value is MarketModel => MODELS.some(({ key }) => key === value);

export const modelDefinition = (model: MarketModel): ModelDefinition => MODELS.find(({ key }) => key === model) ?? MODELS[0];

/**
 * How US inflation has strayed from its average since 1947: by 2.7 points in a typical year (its standard deviation),
 * with about 65% of one year's gap still there the next. It's had next to nothing to do with how the same year's
 * returns turned out since 1928 (a correlation of 0.02 with a 60/40 mix), so the two are drawn separately.
 */
export const INFLATION_DRIFT = { spread: 0.027, carry: 0.65 } as const;

/** Real history comes in strings of consecutive years, this many on average. */
export const HISTORY_RUN = 10;
