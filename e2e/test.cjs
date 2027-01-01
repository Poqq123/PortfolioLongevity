const {chromium,webkit}=require("playwright");
const assert=require("node:assert/strict");
const fs=require("node:fs/promises");

async function exercise(engine,width,base){
  const browser=await engine.launch();
  try{
    const page=await browser.newPage({viewport:{width,height:900},hasTouch:width===390,colorScheme:width===390?"dark":"light",acceptDownloads:true});
    page.setDefaultTimeout(30000);
    const errors=[];
    page.on("pageerror",e=>errors.push(e.message));
    await page.route("**/*",r=>r.request().url().startsWith(base)?r.continue():r.abort());
    const link=base+"/#p=3000000&s=12000&r=8&v=12&i=3&y=60&basis=real&seed=1&model=varying";
    const click=selector=>page.locator(selector).first().click();
    const text=selector=>page.locator(selector).first().innerText();
    const button=(label,where="body")=>page.locator(where).getByText(label,{exact:true}).first().click();
    const wait=what=>page.getByText(what,{exact:false}).first().waitFor();
    const write=async(label,amount)=>{await page.getByLabel(label,{exact:true}).click();await page.keyboard.type(amount)};
    const read=label=>page.getByLabel(label,{exact:true}).inputValue();
    const opened=Date.now();
    await page.goto(link);
    await page.locator("#outlook-title").waitFor();
    console.log(engine.name(),width,"initial result ms",Date.now()-opened);
    assert.match(await text("#outlook-title"),/52%/);
    await button("Simple",".modes");
    await page.locator("#portfolio").waitFor();
    await button("Advanced",".modes");
    const start=Date.now();
    await click(".stats .pick");
    await page.locator('[aria-label^="Undo trial"]').first().waitFor();
    console.log(engine.name(),width,"trial latency ms",Date.now()-start);
    await click('[aria-label^="Undo trial"]');
    await button("Full range",".modes");
    await page.locator(".chart-svg").first().press("ArrowLeft");
    await wait("of 39");
    await click('summary:has-text("Look at one period")');
    await click('summary:has-text("When spending falls short")');
    await wait("31 yrs 5 mo");
    await click('summary:has-text("Combine changes")');
    await write("Extra starting savings up to","500k");
    await write("Maximum cut","20%");
    await write("Minimum monthly spend","7k");
    // Enter has to search with what was just typed, and a click with what the box before it held.
    await page.keyboard.press("Enter");
    await page.getByText("Try option 1",{exact:true}).waitFor();
    assert.deepEqual([await read("Extra starting savings up to"),await read("Maximum cut"),await read("Minimum monthly spend")],["$500,000","20%","$7,000"]);
    await write("Extra starting savings up to","0");
    await button("Find combinations");
    await button("Try option 1");
    await click('[aria-label^="Undo trial"]');
    await page.locator(".plan-rows .tools select").selectOption("95");
    await click(".reset-plan");
    if(!(await page.locator(".reset-plan").isVisible()))await click(".expand-plan");
    await click(".reset-plan");
    assert.match(await text(".outlook"),/95% target/);
    await page.locator(".plan-rows .tools select").selectOption("90");
    const goal=page.getByLabel("Minimum ending balance",{exact:true});
    for(const [typed,shown] of [["$500,000","$500,000"],["500k","$500,000"],["0","$0"]]){
      await write("Minimum ending balance",typed);
      await page.keyboard.press("Enter");
      assert.equal(await goal.inputValue(),shown);
    }
    await click('summary:has-text("Withdrawal accounts")');
    await write("Taxable","$1,500,000");
    await write("Traditional IRA","1M");
    await write("Roth","500k");
    await write("Traditional IRA effective tax","12%");
    await button("Apply accounts");
    assert.match(await text('summary:has-text("Withdrawal accounts")'),/Separate/);
    assert.equal(await read("Traditional IRA effective tax"),"12%");
    await write("Traditional IRA effective tax","15.5");
    await page.keyboard.press("Enter");
    await page.waitForFunction(()=>location.hash.includes("15.5"));
    await button("Use pooled savings");
    await button("Year by year","nav");
    assert.match(await text(".rule-table"),/1,088,243/);
    for(const [mode,balance] of [["Simulated","1088243"],["Steady","3256838"]]){
      await button(mode,".rule-table .modes");
      const dl=page.waitForEvent("download");
      await button("Export CSV");
      assert.ok((await fs.readFile(await (await dl).path(),"utf8")).includes(balance));
    }
    const pdf=page.waitForEvent("download");
    await button("Download PDF");
    assert.equal((await fs.readFile(await (await pdf).path())).subarray(0,4).toString(),"%PDF");
    await button("Overview","nav");
    await click(".header-actions button:has-text('Saved plans')");
    await page.locator(".plans-save input").fill("Synthetic");
    await click(".plans-save button");
    const backup=page.waitForEvent("download");
    await click('[aria-label="Download a backup"]');
    const file=await (await backup).path();
    for(let i=0;i<2;i++)await page.locator('input[type=file]').setInputFiles(file);
    assert.equal(await page.locator(".plans-list > li").count(),1);
    await click('[aria-label="Close saved plans"]');
    await button("Compare","nav");
    await button("Synthetic",".compare-intro");
    await page.locator(".plans-table").waitFor();
    await click(".header-actions button:has-text('Saved plans')");
    await click('button[aria-label^="Check if"]');
    await page.locator("#track-check").waitFor();
    await click('[aria-label="Close the check"]');
    await click('[aria-label="Text size"]');
    await click('[aria-label="Larger"]');
    await page.keyboard.press("Escape");
    await page.goto("about:blank");
    await page.goto(link.replace("s=12000","s=8217")+"&inc=6000_1-5_c_Wages&wages=e");
    await page.reload();
    assert.match(await text("#outlook-title"),/89\.9%/);
    await page.addStyleTag({content:"html{font-size:200%!important}"});
    await page.locator("#outlook-title").waitFor();
    assert.ok(await page.locator("#outlook-title").isVisible());
    const couple=link.replace("p=3000000","p=700000").replace("s=12000","s=6400").replace("r=8","r=7").replace("v=12","v=12.1").replace("i=3","i=2.5").replace("y=60","y=32")
      +"&age=63&partner=61&inc=2400_5_c_Social+Security&inc=2300_7_c_Partner+Social+Security";
    await page.goto("about:blank");
    await page.goto(couple);
    await page.reload();
    const lifetime=()=>text('.outlook .same-height > :first-child .datum:has-text("outlast both of you") b');
    assert.equal(await lifetime(),"68%");
    if(!(await page.getByLabel("Spending for one",{exact:true}).isVisible()))await click(".expand-plan");
    await write("Spending for one","0");
    await page.keyboard.press("Enter");
    await page.waitForFunction(()=>location.hash.includes("alone=0"));
    assert.equal(await lifetime(),"55%");
    const stress=link.replace("y=60","y=80")+"&cut=25&tax=15&inc=3000_1-5_c_Work&cost=35000_4_Car";
    const measured=Date.now();
    await page.goto("about:blank");
    await page.goto(stress);
    await page.reload();
    await page.locator("#outlook-title").waitFor();
    console.log(engine.name(),width,"complex plan ms",Date.now()-measured);
    const changed=Date.now();
    await click(".spend-step button");
    await page.locator("#outlook-title").waitFor();
    console.log(engine.name(),width,"complex input ms",Date.now()-changed);
    assert.deepEqual(errors,[]);
  }finally{await browser.close()}
}
(async()=>{
  const {preview}=await import("vite");
  const server=await preview({preview:{host:"127.0.0.1",port:4173,strictPort:true}});
  try{
    for(const engine of [chromium,webkit])for(const width of [1366,390])await exercise(engine,width,"http://127.0.0.1:4173");
  }finally{server.httpServer.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
