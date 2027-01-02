// A fallback, not part of the build now: Vercel's Deployment Checks holds untested versions
// back instead. docs/planning-release.md says how, and how to bring this back.
import {setTimeout as delay} from "node:timers/promises";
import {pathToFileURL} from "node:url";

const MINUTE=60000;
// Vercel ends a build at 45 minutes, so this leaves time for the rest of ours.
const PATIENCE=35*MINUTE;

// How long to wait after GitHub refuses. It answers 60 unsigned questions an hour from each
// internet address. Build machines share theirs with other projects, and one machine's
// questions leave from several, so the next may well be answered: ask again soon, then less
// often, but no later than the refused address may. If GitHub names a wait, keep to it.
function holdOff(headers,now,pause){
  const number=name=>Number(headers?.get(name)??NaN);
  const after=number("retry-after")*1000;
  if(after>0)return Math.max(pause,after+5000);
  const reset=number("x-ratelimit-reset")*1000-now+5000;
  return number("x-ratelimit-remaining")===0&&reset>0?Math.max(MINUTE,Math.min(pause,reset)):pause;
}

// Asks once. A problem that can pass comes back described; one that waiting can't change
// stops the build at once.
async function askGitHub(url,request){
  let response;
  try{
    response=await request(url,{headers:{Accept:"application/vnd.github+json"},signal:AbortSignal.timeout(12000)});
    if(response.ok){
      const data=await response.json();
      const used=response.headers?.get("x-ratelimit-used");
      if(used)console.log("GitHub has answered this address "+used+" times this hour, of "+response.headers.get("x-ratelimit-limit")+" allowed.");
      return Array.isArray(data?.workflow_runs)?{runs:data.workflow_runs}:{problem:"an unreadable answer"};
    }
  }catch(error){return {problem:error?.name==="TimeoutError"?"no answer in time":"no usable answer"};}
  const {status,headers}=response;
  const limit=headers?.get("x-ratelimit-remaining")==="0"?" (request limit reached)":"";
  if(status===403||status===429)return {problem:"error "+status+limit,refused:true,headers};
  if(status>=400&&status<500&&status!==408)throw Error("Cannot verify Longview CI: GitHub answered "+status);
  return {problem:"error "+status};
}

// Only an actual push of this commit is eligible. Unavailable status fails closed.
// Asks at most once a minute: GitHub keeps each answer that long, and every question counts.
export async function checkProduction(env,request=fetch,sleep=delay,now=Date.now){
  if(env.VERCEL_ENV!=="production")return;
  const sha=env.VERCEL_GIT_COMMIT_SHA;
  if(!/^[0-9a-f]{40}$/i.test(sha??""))throw Error("Missing production commit");
  const repo="Poqq123/PortfolioLongevity";
  const url="https://api.github.com/repos/"+repo+"/actions/workflows/ci.yml/runs?event=push&head_sha="+sha;
  const end=now()+PATIENCE;
  let pause=MINUTE;
  for(;;){
    const {runs=[],problem,refused,headers}=await askGitHub(url,request);
    const run=runs.filter(r=>r.head_sha===sha&&r.event==="push"&&r.head_repository?.full_name?.toLowerCase()===repo.toLowerCase()).sort((a,b)=>b.id-a.id)[0];
    if(run?.status==="completed"){
      if(run.conclusion==="success")return;
      throw Error("Longview CI did not pass");
    }
    const wait=refused?holdOff(headers,now(),pause):MINUTE;
    pause=refused?Math.min(pause*2,10*MINUTE):MINUTE;
    if(now()+wait>end)throw Error(problem
      ?"Cannot verify Longview CI: GitHub gave "+problem+". Redeploying may work."
      :"Longview CI is pending. Retry after it passes.");
    console.log((problem?"GitHub gave "+problem:"Longview CI hasn't finished")+". Asking again in "+Math.ceil(wait/1000)+" seconds.");
    await sleep(wait);
  }
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)await checkProduction(process.env);
