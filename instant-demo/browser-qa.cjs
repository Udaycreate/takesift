// Offline Chromium smoke test for TakeSift v0.3.0. Set CHROME_BIN to override discovery.
"use strict";
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { spawn } = require("node:child_process");
const { pathToFileURL } = require("node:url");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function until(fn, msg = "Timed out waiting for browser") {
  for (let i = 0; i < 120; i++) {
    const value = await fn();
    if (value) return value;
    await sleep(100);
  }
  throw Error(msg);
}

async function main() {
  const capturePreview = process.argv.includes("--screenshot");
  const bin = [
    process.env.CHROME_BIN,
    "C:/Program Files/Google/Chrome/Application/chrome.exe",
    "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
  ].find((p) => p && fs.existsSync(p));
  if (!bin) throw Error("Set CHROME_BIN to a Chromium executable.");

  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "takesift-smoke-"));
  const browser = spawn(
    bin,
    [
      "--headless=new",
      "--enable-logging=stderr",
      "--disable-background-networking",
      "--no-first-run",
      "--no-default-browser-check",
      "--window-size=1440,920",
      "--remote-debugging-port=0",
      "--user-data-dir=" + path.join(dir, "profile"),
      "about:blank",
    ],
    { windowsHide: true },
  );
  let ws, stderr = "";
  browser.stderr.on("data", (b) => { stderr += b; });

  try {
    const endpoint = await until(() => stderr.match(/DevTools listening on ws:\/\/([^/]+)/)?.[1], "DevTools endpoint");
    const pages = await (await fetch("http://" + endpoint + "/json/list")).json();
    ws = new WebSocket(pages.find((p) => p.type === "page").webSocketDebuggerUrl);
    await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = reject; });

    let id = 0;
    const pending = new Map();
    const consoleErrors = [];

    function call(method, params = {}) {
      return new Promise((resolve, reject) => {
        const n = ++id;
        pending.set(n, { resolve, reject });
        ws.send(JSON.stringify({ id: n, method, params }));
      });
    }
    ws.onmessage = (event) => {
      const msg = JSON.parse(event.data);
      if (msg.method === "Page.javascriptDialogOpening")
        call("Page.handleJavaScriptDialog", { accept: true }).catch(() => {});
      if (msg.method === "Runtime.exceptionThrown")
        consoleErrors.push(msg.params.exceptionDetails?.text || "Runtime exception");
      const p = pending.get(msg.id);
      if (p) {
        pending.delete(msg.id);
        msg.error ? p.reject(Error(msg.error.message)) : p.resolve(msg.result);
      }
    };
    async function evaluate(expression) {
      const r = await call("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true, userGesture: true });
      if (r.exceptionDetails) throw Error(r.exceptionDetails.text + " " + (r.exceptionDetails.exception?.description || ""));
      return r.result.value;
    }
    async function fileInput(selector, files) {
      const { root } = await call("DOM.getDocument");
      const { nodeId } = await call("DOM.querySelector", { nodeId: root.nodeId, selector });
      await call("DOM.setFileInputFiles", { nodeId, files: Array.isArray(files) ? files : [files] });
    }

    await call("Page.enable");
    await call("Runtime.enable");
    if(process.env.DESKTOP_PATH) { await evaluate("scrollTo(0,0)"); const shot=await call("Page.captureScreenshot",{format:"png"}); fs.writeFileSync(process.env.DESKTOP_PATH,Buffer.from(shot.data,"base64")); }
    await call("Emulation.setDeviceMetricsOverride", { width: 1440, height: 920, deviceScaleFactor: 1, mobile: false });
    await call("Page.setDownloadBehavior", { behavior: "allow", downloadPath: dir });

    const http=require("node:http");
    const root=path.join(__dirname,"site");
    const server=http.createServer((req,res)=>{
      const name=new URL(req.url,"http://localhost").pathname.replace(/^\/demo\//,"");
      const file=path.resolve(root,name||"index.html");
      if(!file.startsWith(root+path.sep)||!fs.existsSync(file)){res.writeHead(404);return res.end()}
      res.setHeader("Content-Type",file.endsWith(".js")?"text/javascript":file.endsWith(".css")?"text/css":"text/html");
      fs.createReadStream(file).pipe(res);
    });
    await new Promise(r=>server.listen(0,"127.0.0.1",r));
    try {
    const base="http://127.0.0.1:"+server.address().port+"/demo/";
    await call("Page.navigate",{url:base+"index.html#takesift"});
    await until(()=>evaluate("!!document.querySelector('#choices .option')"));
    const original=await evaluate("document.querySelector('#preview .cue div').textContent");
    await evaluate("document.querySelectorAll('input[type=radio]')[1].click()");
    await evaluate("document.querySelector('#json').click()");
    const jf=path.join(dir,"takes.json");
    await until(()=>fs.existsSync(jf)&&fs.statSync(jf).size>0);
    const cuts=JSON.parse(fs.readFileSync(jf,"utf8"));
    assert.equal(cuts.length,3);
    const first=cuts[0].text; assert.notEqual(first,original);
    await evaluate("document.querySelector('#transfer').click()");
    assert.equal(await evaluate("document.querySelector('#preview .cue div').textContent"),first);
    await evaluate("document.querySelector('#srt').click()");
    const sf=path.join(dir,"rough-cut.srt");
    await until(()=>fs.existsSync(sf)&&fs.statSync(sf).size>0);
    const srt=fs.readFileSync(sf,"utf8");
    assert.ok(srt.includes(first));assert.match(srt,/00:00:00,000 --> 00:00:03,200/);
    await call("Page.navigate",{url:base+"index.html#cuefold"});
    await until(()=>evaluate("!!document.querySelector('#preview .cue') && !document.querySelector('#cuefold').hidden"));
    await evaluate("document.querySelector('#change').value='1';document.querySelector('#change').dispatchEvent(new Event('change'))");
    assert.ok((await evaluate("document.querySelector('#preview').textContent")).includes("00:00:04.200"));
    await evaluate("document.querySelector('#reset').click()");
    assert.equal(await evaluate("document.querySelector('#change').value"),"0");
    if(process.env.DESKTOP_PATH) { await evaluate("scrollTo(0,0)"); const shot=await call("Page.captureScreenshot",{format:"png"}); fs.writeFileSync(process.env.DESKTOP_PATH,Buffer.from(shot.data,"base64")); }
    await call("Emulation.setDeviceMetricsOverride",{width:375,height:812,deviceScaleFactor:1,mobile:false});
    await evaluate("location.hash='takesift'");
    await until(()=>evaluate("!document.querySelector('#takesift').hidden"));
    assert.equal(await evaluate("document.documentElement.scrollWidth <= innerWidth"),true);
    const shot=await call("Page.captureScreenshot",{format:"png"});
    if(process.env.SCREENSHOT_PATH) fs.writeFileSync(process.env.SCREENSHOT_PATH,Buffer.from(shot.data,"base64"));
    console.log("Static subpath browser QA passed: entries, changed pick, JSON/SRT downloads, retiming, reset, 375px viewport.");
    } finally { server.close(); }
  } finally {
    if (ws) ws.close();
    const exited = new Promise((r) => browser.once("exit", r));
    browser.kill();
    await Promise.race([exited, sleep(3000)]);
    try { fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); } catch {}
  }
}

main().catch((e) => { console.error(e); process.exitCode = 1; });
