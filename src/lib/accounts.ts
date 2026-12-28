/** Account-level effective tax rates are scenario inputs, not tax law. */
export const names = ["Taxable", "Traditional IRA", "Roth"] as const;
export type Triple = [number, number, number];
export interface Accounts {
  balances: Triple;
  rates: Triple;
  order: Triple;
  surplus: number;
}
export const sum = ([a,b,c]: Triple) => a + b + c;
export const defaultAccounts = (portfolio: number): Accounts => ({
  balances: [portfolio,0,0], rates: [0,0,0], order: [0,1,2], surplus: 0
});
const triple = (a: unknown, max: number): a is Triple =>
  Array.isArray(a) && a.length === 3 && a.every(n => Number.isFinite(n) && n >= 0 && n <= max);

export function readAccounts(raw: unknown): Accounts | undefined {
  if (!raw || typeof raw !== "object") return;
  const {balances,rates,order,surplus} = raw as Accounts;
  if (!triple(balances, 10_000_000) || !balances.every(Number.isInteger) || sum(balances) <= 0 ||
    !triple(rates, 90) || !triple(order, 2) || !order.every(Number.isInteger) || new Set(order).size !== 3 ||
    ![0,1,2].includes(surplus)) return;
  return {balances,rates,order,surplus};
}

/** Preserve the chosen allocation when testing a different total. Round only at the input boundary. */
export function resizeAccounts(a: Accounts, total: number): Accounts {
  if (sum(a.balances) === total) return a;
  const ratio = total / sum(a.balances);
  const first = Math.round(a.balances[0] * ratio);
  const two = Math.round((a.balances[0] + a.balances[1]) * ratio);
  return {...a, balances:[first, two-first, total-two]};
}

export function grossDraw(a: Accounts, due: number) {
  const balances: Triple = [...a.balances];
  return transact(a, balances, due);
}

/** Mutates a path-local ledger. A negative amount is surplus income. */
function transact(a: Accounts, balances: Triple, due: number) {
  if (due <= 0) {
    balances[a.surplus] -= due;
    return due;
  }
  let paid = 0;
  for (const i of a.order) {
    const keep = 1 - a.rates[i] / 100;
    const draw = Math.min(balances[i], due / keep);
    balances[i] -= draw;
    paid += draw;
    due -= draw * keep;
    if (due < 1e-6) return paid;
  }
  return Infinity;
}
export interface Ledger {
  end: Triple;
  draws: Triple;
  realDraws: Triple;
  payments: number[];
  taxes: number[];
}
export function accountYear(a: Accounts, b: Triple, growth: number, first: number, due: number,
  prices?: Float64Array, offset = 0) {
  const log: Ledger | undefined = prices ? {end:[0,0,0],draws:[0,0,0],realDraws:[0,0,0],payments:[],taxes:[]} : undefined;
  let funded = 0;
  // Equal monthly growth lets a block of same-direction payments settle at
  // year-end value. The debit order is unchanged. Retry month by month at depletion.
  if (!log) {
    const two = growth * growth;
    const four = two * two;
    const eight = four * four;
    const factor = eight * four;
    const annuity = (1+growth)*(1+two)*(1+four+eight);
    const initial: Triple = [b[0], b[1], b[2]];
    b[0] *= factor; b[1] *= factor; b[2] *= factor;
    const firstFactor = factor / growth;
    const paid = first === due ? transact(a,b,due*annuity)
      : transact(a,b,first*firstFactor) + transact(a,b,due*(annuity-firstFactor));
    if (Number.isFinite(paid) && sum(b)>1) return {funded:12,left:sum(b),log};
    [b[0],b[1],b[2]] = initial;
  }
  for(let m=0;m<12;m++){
    const wanted = m === 0 ? first : due;
    b[0]*=growth; b[1]*=growth; b[2]*=growth;
    const before: Triple | undefined = log ? [...b] : undefined;
    const paid = transact(a,b,wanted);
    if (log && before && prices) {
      let gross=0, tax=0;
      for (let i=0;i<3;i++) {
        const draw=before[i]-b[i];
        log.draws[i]+=draw;
        log.realDraws[i]+=draw/prices[offset+m+1];
        gross+=draw;
        tax+=Math.max(0,draw)*a.rates[i]/100;
      }
      log.payments.push(gross);
      log.taxes.push(tax);
    }
    if (!Number.isFinite(paid)) break;
    funded++;
  }
  if (log) log.end=[...b];
  return {funded,left:sum(b),log};
}
