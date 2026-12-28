import {describe,it,expect} from "vitest";
import {defaultSettings as base,settingsFromUrl,settingsToUrl,samePlan,readSettings} from "./storage";
import {project,rowsToCsv} from "./projection";
import {TARGETS,noExtras,type Extras} from "./extras";
import {drawNormals,lastsOn,runSimulation,spendForSuccess,sustainableSpends,pathsNeeded,successRateOf,simulateMarkets,balanceBand} from "./simulation";
import {marketsFor} from "./outcome";
import {shortfalls,replay,trace,windows} from "./replay";
import {targetVerdict,formatTargetRate} from "./format";
import {defaultAccounts,accountYear,readAccounts,type Accounts,type Triple} from "./accounts";
import {findWays} from "./ways";
import {optimize} from "./optimizer";
import {editPlan} from "./editor";
import {annualLabel,annualCsv} from "./annual";
import {backupText,readBackup} from "./backup";
import {readReminder,reminderLink} from "./reminder";
import {shiftYears} from "./extras";
import {chartEvents} from "./outlook";

const draws=drawNormals(1);
const markets=marketsFor(base,draws);
const income={monthly:6000,from:1,to:5,name:"Wages",rises:true,wage:"extend" as const};
const working={...base,extras:{...noExtras,incomes:[income]}};
const wages=marketsFor(working,draws);
const total=3_000_000;
const run=(spend:number,m=markets)=>runSimulation(m,total,spend,{recordBalances:true});
describe("reference paths",()=>{
  it("reconciles both annual projections and their exports",()=>{
    const r=run(12000);
    expect(r.successRate).toBe(2613/5000);
    expect(lastsOn(r,.9)).toBe(280);
    const risk=shortfalls(r);
    expect([risk.count,risk.median,risk.reserveOnly]).toEqual([2387,377,0]);
    expect(Array.from(risk.bins.values()).reduce((a,b)=>a+b,0)).toBe(2387);
    const band=balanceBand(r,"real");
    expect(Math.round(band.p50[60])).toBe(1088243);
    const rows=project(base.values).rows;
    expect(Math.round(rows[60].balance.real)).toBe(3256838);
    const odds=Array(61).fill(1);
    expect(annualCsv(annualLabel(base,false),band,odds,null)).toContain(",1088243,");
    expect(annualCsv(annualLabel(base,true),band,odds,null,rowsToCsv(rows,"real"))).toContain("3256838");
    const fixed=simulateMarkets(drawNormals(2,4),{...base.values,volatility:0});
    const series=balanceBand(run(12000,fixed),"real");
    rows.forEach((row,i)=>expect(series.p50[i]).toBeCloseTo(row.balance.real,2));
  });
  it("tests the one-dollar transition and durations",()=>{
    for(const [m,amount,count,months] of [[markets,7400,4489,708],[wages,8216,4500,720],[wages,8217,4499,719]] as const){
      const result=run(amount,m);
      expect(result.successRate).toBe(count/5000);
      expect(lastsOn(result,.9)).toBe(months);
    }
  });
  it("checks all ten budgets against the full engine and adjacent path counts",()=>{
    for(const [m,limits] of [[markets,[8841,8132,7361,6199,4557]],[wages,[9837,9095,8216,6947,5121]]] as const){
      const sorted=sustainableSpends(m,total).sort();
      TARGETS.forEach((percent,i)=>{
        const target=percent/100;
        const needed=pathsNeeded(5000,target);
        expect(needed).toBe(percent*50);
        for(const delta of [-1,0,1]){
          const actual=(needed+delta)/5000;
          expect(targetVerdict(actual,target).tone==="good").toBe(delta>=0);
          if(delta<0)expect(formatTargetRate(actual,target)).not.toBe(percent+"%");
        }
        const amount=spendForSuccess(sorted,target);
        expect(amount).toBe(limits[i]);
        expect(successRateOf(m,total,amount,null)).toBeGreaterThanOrEqual(target);
        expect(successRateOf(m,total,amount+1,null)).toBeLessThan(target);
      });
    }
  });
  it("never extends benefits, even alongside eligible wages",()=>{
    const benefit={...income,name:"Temporary benefit",wage:undefined};
    const plan={...base,values:{...base.values,spend:9000},extras:{...noExtras,incomes:[benefit]}};
    expect(run(9000,marketsFor(plan,draws)).successRate).toBe(4279/5000);
    for(const incomes of [[benefit],[{...benefit,monthly:3000},{...income,monthly:3000}]]){
      const p={...plan,extras:{...noExtras,incomes}};
      const ways=findWays(p,draws);
      for(const w of ways)if(w.change){
        expect(w.change.plan.extras.incomes[0]).toEqual(incomes[0]);
        expect(w.change.successRate).toBeGreaterThanOrEqual(.9);
      }
    }
  });
});
describe("funding and reserves",()=>{
  const simple=simulateMarkets(drawNormals(1,4),{years:1,inflation:0,rate:0,volatility:0});
  it("includes exact final payments and separates reserve misses",()=>{
    const exact=runSimulation(simple,1200,100);
    expect(shortfalls(exact).median).toBeNull();
    expect(shortfalls(runSimulation(simple,1199,100)).median).toBe(11);
    expect(shortfalls(runSimulation(simple,99,100)).median).toBe(0);
    expect(runSimulation({...simple,reserve:100},1300,100).successRate).toBe(1);
    const miss=runSimulation({...simple,reserve:101},1300,100);
    expect(shortfalls(miss).reserveOnly).toBe(4);
    expect(miss.fundingRate).toBe(1);
    const drift=new Float64Array([1,1,1,2,1,1,1,2]);
    expect(runSimulation({...simple,drift,reserve:100},1300,100).successRate).toBe(.5);
    expect(run(12000,{...markets,reserve:200000}).successRate).toBeLessThanOrEqual(run(12000,{...markets,reserve:100000}).successRate);
  });
  it("replays complete windows in order with fees",()=>{
    expect(windows(60)).toEqual(Array.from({length:39},(_,i)=>1928+i));
    expect(()=>windows(99)).toThrow();
    const {run:r,markets:m}=replay({...base,scenario:"early_bear",extras:{...noExtras,fee:1}},100);
    const series=trace(r,m,0,"nominal");
    expect(series[0].net).toBeCloseTo(42.3719);
    expect(series[0].inflation).toBeCloseTo(-1.16);
    expect(series[1].net).toBeCloseTo(-9.217);
    expect(()=>trace(r,m,39,"real")).toThrow();
  });
});
describe("separate accounts",()=>{
  const a:Accounts={balances:[50,1000,500],rates:[0,20,0],order:[0,1,2],surplus:2};
  it("crosses accounts, reinvests surplus and handles a partial final draw",()=>{
    const b:Triple=[...a.balances];
    const log=accountYear(a,b,1,130,-10,new Float64Array(13).fill(1)).log!;
    expect(log.draws).toEqual([50,100,-110]);
    expect(log.end).toEqual([0,900,610]);
    expect(log.taxes[0]).toBeCloseTo(20);
    expect(accountYear(a,[10,0,0],1,11,11).funded).toBe(0);
    expect(readAccounts({...a,balances:[-1,1,1]})).toBeUndefined();
  });
  it("reconciles the full ledger, optimized path and pooled model",()=>{
    const accounts:Accounts={...defaultAccounts(total),balances:[50000,2000000,950000]};
    const extras={...noExtras,accounts};
    const pooled=project(base.values).rows;
    project(base.values,"steady",null,extras).rows.forEach((r,i)=>expect(r.balance.nominal).toBeCloseTo(pooled[i].balance.nominal,2));
    const small=drawNormals(5,50);
    for(const rates of [[0,0,0],[10,22,0]] as Triple[]){
      const x={...extras,accounts:{...accounts,rates}};
      const rows=project(base.values,"steady",null,x).rows;
      const steady=simulateMarkets(small,{...base.values,volatility:0},"steady",x);
      const r=run(12000,steady);
      rows.forEach((row,i)=>{
        expect(row.balance.nominal).toBeCloseTo(r.balances![i],2);
        if(row.accounts)expect(row.accounts.end.reduce((a,b)=>a+b)).toBeCloseTo(row.balance.nominal,2);
      });
    }
  });
  it("preserves typed income and goals through links, backups, and storage",()=>{
    const extras:Extras={...working.extras,accounts:defaultAccounts(total),reserve:400000,target:95};
    const plan={...working,extras};
    expect(samePlan(plan,settingsFromUrl(settingsToUrl(plan)))).toBe(true);
    expect(readSettings(plan)?.extras).toEqual(extras);
    expect(shiftYears(extras,2).extras.incomes[0].wage).toBe("extend");
    const query=reminderLink({id:"stored",name:"Retire",settings:plan,savedAt:1800000000000},1800000000000).slice(1);
    expect(readReminder({query,isPrivate:true})?.settings.extras).toEqual(extras);
    expect(readBackup(JSON.stringify({app:"longview",format:1,settingsVersion:99,plans:[]}))).toHaveProperty("problem");
    const backup=readBackup(backupText([{name:"Goal",id:"one",settings:plan,savedAt:100}]));
    expect("plans" in backup&&backup.plans[0].settings.extras).toEqual(extras);
    expect(chartEvents({...extras,bills:[income],costs:[{name:"Car",amount:30000,year:6}]},60)[0].labels).toHaveLength(3);
  });
  it("keeps handoff taxes at zero including legacy and invalid imports",()=>{
    const params=new URLSearchParams("from=bracketwise&bw=2&p=3000000&s=12000&tax=20&inc=6000_1-5_c_Wages&wages=w");
    params.set("accounts",JSON.stringify({...defaultAccounts(total),rates:[20,20,20]}));
    const plan=settingsFromUrl(params.toString());
    expect(plan.extras.accounts?.rates).toEqual([0,0,0]);
    expect(plan.extras.incomes[0].wage).toBe("fixed");
    expect(project(plan.values,"steady",null,plan.extras).rows[1].withdrawn.nominal).toBeCloseTo(72000);
    const reopened=settingsFromUrl(settingsToUrl(plan));
    expect(reopened.extras.taxIncluded).toBe(true);
    expect(reopened.extras.tax).toBe(0);
    for(const key of ["bw","p"]){
      const copy=new URLSearchParams(params);
      copy.set(key,"1234567");
      expect(settingsFromUrl(copy.toString()).extras.accounts).toBeUndefined();
    }
  });
});
it("rechecks bounded proposals and undoes the entire edit",()=>{
  const limits={extra:500000,years:3,wage:0,source:0,cuts:10,minimum:6500};
  const small=drawNormals(7,200);
  const plan={...working,seed:7};
  const found=optimize(plan,limits,undefined,small);
  expect(found.choices.length).toBeGreaterThan(0);
  expect(found.choices.length).toBeLessThanOrEqual(3);
  for(const c of found.choices){
    expect(c.years).toBeLessThanOrEqual(limits.years);
    expect(c.cuts).toBeLessThanOrEqual(10);
    expect(c.extra).toBeLessThanOrEqual(limits.extra);
    expect(c.plan.values.spend).toBeGreaterThanOrEqual(6500);
    expect(c.rate).toBeGreaterThanOrEqual(.9);
    expect(runSimulation(marketsFor(c.plan,small),c.plan.values.portfolio,c.plan.values.spend,{guardrails:c.cuts?{maxCut:c.cuts}:null}).successRate).toBe(c.rate);
    const trial=editPlan({settings:plan,trial:null,replaced:null},{type:"combine",plan:c.plan});
    expect(editPlan(trial,{type:"undo"}).settings).toEqual(plan);
  }
  expect(optimize(plan,{...limits,extra:0,years:0,cuts:0,minimum:12000},undefined,small).closest?.rate).toBeLessThan(.9);
});
