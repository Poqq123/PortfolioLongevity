import {test} from "node:test";
import assert from "node:assert/strict";
import {checkProduction} from "./gate.mjs";
const sha="a".repeat(40);
const prod={VERCEL_ENV:"production",VERCEL_GIT_COMMIT_SHA:sha};
const result=(conclusion,head_sha=sha)=>async()=>({ok:true,json:async()=>({workflow_runs:[{
  id:1,event:"push",head_sha,head_repository:{full_name:"Poqq123/PortfolioLongevity"},status:"completed",conclusion
}]})});
test("failures, missing or unrelated checks cannot reach production",async()=>{
  await assert.rejects(checkProduction(prod,result("failure")));
  await assert.rejects(checkProduction(prod,result("success","b".repeat(40)),async()=>{}));
  await assert.rejects(checkProduction(prod,async()=>({ok:false,status:503}),async()=>{}));
  await assert.rejects(checkProduction({VERCEL_ENV:"production"}));
  await checkProduction(prod,result("success"));
  await checkProduction({VERCEL_ENV:"preview"},result("failure"));
});

// Gives each answer in turn, then repeats the last, and counts the questions and waits.
function github(...answers){
  const seen={asked:0,waited:0};
  return [seen,async()=>{const a=answers[Math.min(seen.asked++,answers.length-1)];return a();},async()=>{seen.waited++;}];
}
const error=(status,left)=>async()=>({ok:false,status,headers:new Headers(left===undefined?{}:{"x-ratelimit-remaining":left})});
const offline=async()=>{throw new TypeError("fetch failed");};
const garbled=async()=>({ok:true,json:async()=>{throw new SyntaxError("not JSON");}});
const odd=async()=>({ok:true,json:async()=>({message:"hello"})});

test("a passing problem at GitHub is waited out",async()=>{
  for(const problem of [error(403,"0"),error(429),error(408),error(500),error(503),offline,garbled,odd]){
    const [seen,request,sleep]=github(problem,problem,result("success"));
    await checkProduction(prod,request,sleep);
    assert.deepEqual(seen,{asked:3,waited:2});
  }
});
test("a failed check still blocks after a problem, without asking again",async()=>{
  const [seen,request,sleep]=github(error(503),result("failure"),result("success"));
  await assert.rejects(checkProduction(prod,request,sleep),/did not pass/);
  assert.equal(seen.asked,2);
});
test("a problem that never clears blocks and says what it was",async()=>{
  const [seen,request,sleep]=github(error(403,"0"));
  await assert.rejects(checkProduction(prod,request,sleep),/Cannot verify.*403 \(request limit reached\)/);
  assert.equal(seen.asked,24);
  for(const problem of [offline,garbled,odd]){
    const [,ask,wait]=github(problem);
    await assert.rejects(checkProduction(prod,ask,wait),/Cannot verify/);
  }
});
test("a refusal that waiting can't change blocks at once",async()=>{
  for(const status of [401,404,422]){
    const [seen,request,sleep]=github(error(status));
    await assert.rejects(checkProduction(prod,request,sleep),new RegExp("answered "+status));
    assert.deepEqual(seen,{asked:1,waited:0});
  }
});
