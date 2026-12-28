// Run with node_modules/.bin/vite-node or bundle with esbuild for local profiling.
import { defaultSettings } from "../src/lib/storage";
import { drawNormals } from "../src/lib/simulation";
import { outcomeOf } from "../src/lib/outcome";
import { optimize } from "../src/lib/optimizer";
import { defaultAccounts } from "../src/lib/accounts";

const draws = drawNormals(1);
const complex = {
  ...defaultSettings,
  values: { ...defaultSettings.values, years: 80 },
  flexible: true, maxCut: 20,
  extras: {
    ...defaultSettings.extras, tax: 15, reserve: 100000,
    incomes: [{ name: "Work", monthly: 3000, from: 1, to: 5, rises: true }],
    costs: [{ name: "Car", amount: 35000, year: 4 }]
  }
};
for (const [name, plan] of [
  ["default", defaultSettings], ["80 years", complex],
  ["80 years with accounts", { ...complex, extras: { ...complex.extras, accounts: defaultAccounts(3000000) } }]
] as const) {
  const before = performance.now();
  outcomeOf(plan, draws);
  const search = performance.now();
  optimize(plan, { minimum: 7000, extra: 250000, years: 3, cuts: 20, wage: 5000, source: -1 }, undefined, draws);
  console.log(name, "outcome ms", Math.round(search-before), "optimizer ms", Math.round(performance.now()-search));
}
