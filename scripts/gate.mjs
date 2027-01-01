import {setTimeout as delay} from "node:timers/promises";
import {pathToFileURL} from "node:url";

const MINUTE=60000;
// Vercel ends a build at 45 minutes, so this leaves time for the rest of ours.
const PATIENCE=35*MINUTE;

// GitHub answers 60 unsigned questions an hour from each internet address, and build
// machines share theirs with other projects. Once they're used up, it says when to ask
// again: docs.github.com/en/rest/using-the-rest-api/rate-limits-for-the-rest-api
function refused(status,headers,now){
  const number=name=>Number(headers?.get(name)??NaN);
  const after=number("retry-after")*1000;
  const until=after>0?now()+after:number("x-ratelimit-remaining")===0?number("x-ratelimit-reset")*1000:NaN;
  return {
    problem:"error "+status+(until>0?" (request limit reached until "+new Date(until).toISOString().slice(11,16)+" UTC)":""),
    wait:Math.max(MINUTE,until-now()+5000||0),
  };
}

// Asks once. A problem that can pass comes back with how long to wait before asking
// again; a refusal that waiting can't change stops the build at once.
async function askGitHub(url,request,now){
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
  if(status===403||status===429)return refused(status,headers,now);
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
  for(;;){
    const {runs=[],problem,wait=MINUTE}=await askGitHub(url,request,now);
    const run=runs.filter(r=>r.head_sha===sha&&r.event==="push"&&r.head_repository?.full_name?.toLowerCase()===repo.toLowerCase()).sort((a,b)=>b.id-a.id)[0];
    if(run?.status==="completed"){
      if(run.conclusion==="success")return;
      throw Error("Longview CI did not pass");
    }
    if(now()+wait>end)throw Error(problem
      ?"Cannot verify Longview CI: GitHub gave "+problem+". Redeploying may work sooner."
      :"Longview CI is pending. Retry after it passes.");
    console.log((problem?"GitHub gave "+problem:"Longview CI hasn't finished")+". Asking again in "+Math.ceil(wait/1000)+" seconds.");
    await sleep(wait);
  }
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)await checkProduction(process.env);
