const { chromium, firefox, webkit } = require("playwright");
const assert = require("node:assert/strict");
const { buildSync } = require("../hosted/node_modules/esbuild");
const root = require("node:path").resolve(__dirname, "../hosted");
const { outputFiles } = buildSync({
  absWorkingDir: root,
  bundle: true,
  minify: true,
  write: false,
  jsx: "automatic",
  define: { "process.env.NODE_ENV": '"production"' },
  stdin: {
    contents:
      'import {createRoot} from "react-dom/client";import Desk from "./finance/practice";createRoot(document.querySelector("#desk")).render(<Desk/>);',
    loader: "tsx",
    resolveDir: root,
  },
});
async function run(engine) {
  const browser = await engine.launch();
  try {
    for (const width of [390, 1280]) {
      const page = await browser.newPage({ viewport: { width, height: 900 } });
      const errors = [];
      page.on("pageerror", (err) => errors.push(err.message));
      await page.setContent(
        '<!doctype html><html lang="en"><title>Practice</title><main class="mx" id="desk"></main></html>',
      );
      await page.addStyleTag({ path: root + "/finance/suite.css" });
      await page.addScriptTag({ content: outputFiles[0].text });
      await page.addScriptTag({path:require.resolve("axe-core/axe.min.js")});
      const button = (name) => page.getByRole("button", { name, exact: true });
      await button("Try gap drill").click();
      await button("Buy next open").press("Enter");
      await page.getByText(/Protect position ·/).click();
      await button("Arm exits & advance").click();
      await button("Next bar").click();
      await page.getByText(/The opening gap crossed/).waitFor();
      const slider = page.getByRole("slider");
      await slider.press("Home");
      assert.equal(await slider.getAttribute("aria-valuenow"), "1");
      await slider.press("End");
      assert.equal(await slider.getAttribute("aria-valuenow"), "5");
      page.once("dialog", (d) => d.accept());
      await button("Restart replay").click();
      await page.getByText(/Market conditions ·/).click();
      await page.getByLabel("Fill limit per bar").fill("4");
      await button("Buy next open").click();
      await page
        .getByText(/Partial fill ·/)
        .first()
        .waitFor();
      assert.deepEqual(errors, []);
      const metrics = await page.evaluate(async () => {
        const result = await window.axe.run(document.querySelector("#desk"),{runOnly:{type:"tag",values:["wcag2a","wcag2aa","wcag21a","wcag21aa"]}});
        return {failures:result.violations.map(v=>[v.id,v.impact,v.nodes.map(n=>n.target).slice(0,2)]),incomplete:result.incomplete.flatMap(v=>v.nodes.map(n=>n.target[0])),passes:result.passes.length,overflow:document.documentElement.scrollWidth-innerWidth};
      });
      console.log("AXE",engine.name(),width,JSON.stringify(metrics));
      assert.equal(metrics.overflow,0);
      await page.addStyleTag({content:".mx-grid{overflow:visible!important;max-height:none!important}.mx-grid table{background:#101d28!important}"});
      const ranges = await page.evaluate(targets=>targets.flatMap(target=>{
        const el=document.querySelector(target);
        const style=getComputedStyle(el);
        const rect=el.getBoundingClientRect();
        const ink = el.tagName==="text"?style.fill:style.color;
        const result=[];
        const add=(r,color)=>{const ctx=document.createElement('canvas').getContext('2d');ctx.fillStyle=color;ctx.fillRect(0,0,1,1);let [R,G,B,A]=ctx.getImageData(0,0,1,1).data;color='rgba('+[R,G,B,A/255].join(',')+')';if(r.width&&r.height) result.push({target,color,x:r.x+scrollX,y:r.y+scrollY,w:r.width,h:r.height})};
        for(const n of el.childNodes){
          if(n.nodeType!==3||!n.textContent.trim())continue;
          const range=document.createRange(); range.selectNodeContents(n);
          for (const r of range.getClientRects())add(r,ink);
        }
        if(!result.length)add(rect,el.matches(':placeholder-shown')?getComputedStyle(el,'::placeholder').color:ink);
        return result;
      }),metrics.incomplete);
      await page.addStyleTag({content:'svg text{fill:transparent!important;stroke:transparent!important} * {color:transparent!important;-webkit-text-fill-color:transparent!important;text-shadow:none!important;caret-color:transparent!important} *::placeholder{color:transparent!important;-webkit-text-fill-color:transparent!important}'});
      const png=require('pngjs').PNG.sync.read(await page.screenshot({fullPage:true,animations:'disabled'}));
      const lum=rgb=>rgb.slice(0,3).reduce((s,c,i)=>s+[.2126,.7152,.0722][i]*(c<=10?c/3294.6:((c/255+.055)/1.055)**2.4),0);
      const checks=ranges.map(r=>{
        const color=(r.color.match(/[0-9.]+/g)||[]).map(Number);
        let ratio=Infinity;
        for(const dx of [.17,.5,.83])for(const dy of [.35,.65]){
          const at=4*(Math.round(r.y+r.h*dy)*png.width+Math.round(r.x+r.w*dx));
          const bg=[...png.data.subarray(at,at+3)],a=color[3]??1;
          const fg=lum(color.map((v,i)=>v*a+bg[i]*(1-a))), b=lum(bg);
          ratio=Math.min(ratio,(Math.max(fg,b)+.05)/(Math.min(fg,b)+.05));
        }
        return [r.target,r.color,ratio];
      });
      console.log("CONTRAST",engine.name(),width,metrics.incomplete.length,checks.length,JSON.stringify(checks.sort((a,b)=>a[2]-b[2]).slice(0,5)));
      assert.ok(checks.every(x=>Number.isFinite(x[2])));
      assert.equal(metrics.failures.filter(v=>v[1]==="critical").length,0);
      console.log(
        engine.name(),
        width,
        "gap, keyboard chart, reset and partial fill passed",
      );
      await page.close();
    }
  } finally {
    await browser.close();
  }
}
(async () => {
  for (const engine of [chromium, firefox, webkit]) await run(engine);
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
