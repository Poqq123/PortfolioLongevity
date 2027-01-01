import {test} from "node:test";
import assert from "node:assert/strict";
import {checkProduction} from "./gate.mjs";
const sha="a".repeat(40);
const prod={VERCEL_ENV:"production",VERCEL_GIT_COMMIT_SHA:sha};
const run=(status,conclusion,head_sha=sha)=>async()=>({ok:true,json:async()=>({workflow_runs:[{
  id:1,event:"push",head_sha,head_repository:{full_name:"Poqq123/PortfolioLongevity"},status,conclusion
}]})});
const result=(conclusion,head_sha)=>run("completed",conclusion,head_sha);

// GitHub gives each answer in turn, then repeats the last. The clock only moves while the
// check waits, and each wait is kept in seconds.
const START=Date.UTC(2027,0,1,10);
function github(...answers){
  const seen={asked:0,waits:[]};
  let time=START;
  return [seen,
    async()=>answers[Math.min(seen.asked++,answers.length-1)](),
    async ms=>{seen.waits.push(ms/1000);time+=ms;},
    ()=>time];
}
const error=(status,headers)=>async()=>({ok:false,status,headers:new Headers(headers)});
const offline=async()=>{throw new TypeError("fetch failed");};
const garbled=async()=>({ok:true,json:async()=>{throw new SyntaxError("not JSON");}});
const odd=async()=>({ok:true,json:async()=>({message:"hello"})});
const usedUp=seconds=>({"x-ratelimit-remaining":"0","x-ratelimit-reset":String(START/1000+seconds)});

test("failures, missing or unrelated checks cannot reach production",async()=>{
  await assert.rejects(checkProduction(prod,result("failure")),/did not pass/);
  const [,...unrelated]=github(result("success","b".repeat(40)));
  await assert.rejects(checkProduction(prod,...unrelated),/pending/);
  await assert.rejects(checkProduction({VERCEL_ENV:"production"}),/Missing/);
  await checkProduction(prod,result("success"));
  await checkProduction({VERCEL_ENV:"preview"},result("failure"));
});
test("only the newest run of this project's own push counts",async()=>{
  const list=(...runs)=>async()=>({ok:true,json:async()=>({workflow_runs:runs})});
  const mine={id:2,event:"push",head_sha:sha,head_repository:{full_name:"Poqq123/PortfolioLongevity"},status:"completed",conclusion:"success"};
  for(const other of [{event:"pull_request"},{event:"workflow_dispatch"},{head_repository:{full_name:"someone/PortfolioLongevity"}},{head_repository:null}]){
    const [,...io]=github(list({...mine,...other}));
    await assert.rejects(checkProduction(prod,...io),/pending/);
  }
  const older={...mine,id:1,conclusion:"failure"},newer={...mine,id:3,conclusion:"failure"};
  for(const runs of [[mine,older],[older,mine]])await checkProduction(prod,list(...runs));
  for(const runs of [[mine,newer],[newer,mine]])await assert.rejects(checkProduction(prod,list(...runs)),/did not pass/);
});
test("a running check is asked about once a minute, for 35 minutes at most",async()=>{
  const [seen,...io]=github(run("queued",null),run("in_progress",null),result("success"));
  await checkProduction(prod,...io);
  assert.deepEqual(seen,{asked:3,waits:[60,60]});
  const [stuck,...forever]=github(run("in_progress",null));
  await assert.rejects(checkProduction(prod,...forever),/pending/);
  assert.deepEqual(stuck,{asked:36,waits:Array(35).fill(60)});
});
test("a passing problem at GitHub is waited out",async()=>{
  for(const problem of [error(408),error(500),error(503),offline,garbled,odd]){
    const [seen,...io]=github(problem,problem,result("success"));
    await checkProduction(prod,...io);
    assert.deepEqual(seen,{asked:3,waits:[60,60]});
    const [stuck,...forever]=github(problem);
    await assert.rejects(checkProduction(prod,...forever),/Cannot verify/);
    assert.equal(stuck.asked,36);
  }
});
test("after a refusal it asks again soon, then less often, as another address may be answered",async()=>{
  for(const status of [403,429])for(const [headers,times,waits] of [
    [usedUp(1200),1,[60]],[usedUp(1200),3,[60,120,240]],[{},3,[60,120,240]],[{"x-ratelimit-remaining":"41"},2,[60,120]],
    [usedUp(200),3,[60,120,60]],[usedUp(3),2,[60,120]],[{"x-ratelimit-remaining":"0"},2,[60,120]]
  ]){
    const [seen,...io]=github(...Array(times).fill(error(status,headers)),result("success"));
    await checkProduction(prod,...io);
    assert.deepEqual(seen,{asked:times+1,waits},JSON.stringify(headers));
  }
});
test("an answer in between starts the waits over",async()=>{
  const no=error(403,usedUp(3000));
  const [seen,...io]=github(no,no,run("in_progress",null),no,result("success"));
  await checkProduction(prod,...io);
  assert.deepEqual(seen.waits,[60,120,60,60]);
});
test("a limit that never clears blocks after 35 minutes and seven questions",async()=>{
  const [seen,...io]=github(error(403,usedUp(7200)));
  await assert.rejects(checkProduction(prod,...io),/Cannot verify.*403 \(request limit reached\)/);
  assert.deepEqual(seen,{asked:7,waits:[60,120,240,480,600,600]});
});
test("a wait that GitHub names is kept, and one the build can't last blocks at once",async()=>{
  for(const [after,waits] of [["90",[95]],["600",[605]],["soon",[60]]]){
    const [seen,...io]=github(error(429,{"retry-after":after}),result("success"));
    await checkProduction(prod,...io);
    assert.deepEqual(seen,{asked:2,waits});
  }
  const [seen,...io]=github(error(429,{"retry-after":"3000"}),result("success"));
  await assert.rejects(checkProduction(prod,...io),/Cannot verify/);
  assert.deepEqual(seen,{asked:1,waits:[]});
});
test("a failed check still blocks after a problem, without asking again",async()=>{
  for(const problem of [error(503),error(403,usedUp(600))]){
    const [seen,...io]=github(problem,result("failure"),result("success"));
    await assert.rejects(checkProduction(prod,...io),/did not pass/);
    assert.equal(seen.asked,2);
  }
});
test("a refusal that waiting can't change blocks at once",async()=>{
  for(const status of [401,404,422]){
    const [seen,...io]=github(error(status));
    await assert.rejects(checkProduction(prod,...io),new RegExp("answered "+status));
    assert.deepEqual(seen,{asked:1,waits:[]});
  }
});
