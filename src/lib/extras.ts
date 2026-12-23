/**
 * The optional parts of a plan, on top of the main inputs. Every one of them starts off, and a plan with
 * all of them off gives exactly the results it did before they existed.
 */
export interface Extras {
  /** Advisory and fund fees, in percent of the balance per year. */
  fee: number;
}

export const noExtras: Extras = { fee: 0 };

export const feeInput = { min: 0, max: 3, step: 0.05, low: "0%", high: "3%" } as const;

/** Fund fees run to hundredths of a percent (0.03%), so fees keep two decimals where the other rates keep one. */
export function clampFee(rawValue: number): number {
  if (!Number.isFinite(rawValue)) return noExtras.fee;
  return Math.round(Math.min(feeInput.max, Math.max(feeInput.min, rawValue)) * 100) / 100;
}

/** The share of the balance left after a year's fee. Exactly 1 without one. */
export const feeKeeps = (fee: number) => 1 - fee / 100;

/** The yearly return after the fee, both in percent. */
export function returnAfterFee(rate: number, fee: number): number {
  return fee === 0 ? rate : ((1 + rate / 100) * feeKeeps(fee) - 1) * 100;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Extras read back from storage. Anything missing or malformed is off, as in plans saved before it existed. */
export function readExtras(raw: unknown): Extras {
  if (!isRecord(raw)) return noExtras;
  return { fee: typeof raw.fee === "number" ? clampFee(raw.fee) : noExtras.fee };
}

/** The link parameters that carry extras. A link only names the ones that are on. */
export const EXTRA_URL_KEYS = ["fee"] as const;

export function writeExtras(params: URLSearchParams, extras: Extras): void {
  if (extras.fee > 0) params.set("fee", String(extras.fee));
}

export function parseExtras(params: URLSearchParams): Extras {
  const fee = params.get("fee");
  return { fee: fee !== null && fee.trim() !== "" ? clampFee(Number(fee)) : noExtras.fee };
}

/** Whether two sets of extras are the same: they are when a link would carry them the same way. */
export function sameExtras(a: Extras, b: Extras): boolean {
  const carried = (extras: Extras) => {
    const params = new URLSearchParams();
    writeExtras(params, extras);
    return params.toString();
  };
  return carried(a) === carried(b);
}

/** The extras that are on, each as a short phrase: "a 0.5% annual fee". */
export function describeExtras(extras: Extras): string[] {
  const parts: string[] = [];
  if (extras.fee > 0) parts.push(`a ${extras.fee}% annual fee`);
  return parts;
}
