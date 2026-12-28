import {it,expect} from "vitest";
import {PDFDocument} from "pdf-lib";
import {defaultSettings as settings} from "./storage";
import {marketsFor,outcomeOf} from "./outcome";
import {balanceBand,drawNormals,oddsByYear,runSimulation} from "./simulation";
import {project} from "./projection";
import {makeReport} from "./report";
import {defaultAccounts} from "./accounts";

it("renders local multipage snapshots for both bases including the selected historical window",async()=>{
  const draws=drawNormals(1);
  for(const basis of ["real","nominal"] as const){
    const plan=basis==="real"?settings:{...settings,basis,scenario:"early_bear" as const,extras:{...settings.extras,accounts:defaultAccounts(3000000)}};
    const run=runSimulation(marketsFor(plan,draws),3000000,12000,{recordBalances:true});
    const name="Household plan 家庭 "+ "x".repeat(60);
    const bytes=await makeReport({settings:plan,draws,outcome:outcomeOf(plan,draws),band:balanceBand(run,basis),rows:project(plan.values,plan.scenario,null,plan.extras).rows,
      run,odds:oddsByYear(run),compared:[{id:"a",name,savedAt:1,settings}],history:{stocks:60,start:1929},name,date:"Dec 28, 2026"});
    const doc=await PDFDocument.load(bytes);
    expect(doc.getPageCount()).toBeGreaterThanOrEqual(4);
    expect(doc.getTitle()).toBe("Longview retirement report");
  }
});
