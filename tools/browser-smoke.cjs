// Optional offline Chromium smoke test. Set CHROME_BIN to override discovery.
"use strict";
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { spawn } = require("node:child_process");
const { pathToFileURL } = require("node:url");
const sleep = ms => new Promise(r => setTimeout(r, ms));
async function until(fn) {
  for (let i = 0; i < 100; i++) {
    const value = await fn();
    if (value) return value;
    await sleep(100);
  }
  throw Error("Timed out waiting for browser");
}
async function main() {
  const bin = [process.env.CHROME_BIN,
    "C:/Program Files/Google/Chrome/Application/chrome.exe",
    "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe"].find(p => p && fs.existsSync(p));
  if (!bin) throw Error("Set CHROME_BIN to a Chromium executable.");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "takesift-smoke-"));
  const browser = spawn(bin, ["--headless=new", "--enable-logging=stderr", "--disable-background-networking",
    "--no-first-run", "--no-default-browser-check", "--remote-debugging-port=0",
    "--user-data-dir=" + path.join(dir, "profile"), "about:blank"], { windowsHide: true });
  let ws, stderr = "";
  browser.stderr.on("data", b => { stderr += b; });
  try {
    const endpoint = await until(() => stderr.match(/DevTools listening on ws:\/\/([^/]+)/)?.[1]);
    const pages = await (await fetch("http://" + endpoint + "/json/list")).json();
    ws = new WebSocket(pages.find(p => p.type === "page").webSocketDebuggerUrl);
    await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = reject; });
    let id = 0;
    const pending = new Map();
    function call(method, params = {}) {
      return new Promise((resolve, reject) => {
        const n = ++id;
        pending.set(n, { resolve, reject });
        ws.send(JSON.stringify({ id: n, method, params }));
      });
    }
    ws.onmessage = event => {
      const msg = JSON.parse(event.data);
      if (msg.method === "Page.javascriptDialogOpening")
        call("Page.handleJavaScriptDialog", { accept: true }).catch(() => {});
      const p = pending.get(msg.id);
      if (p) {
        pending.delete(msg.id);
        msg.error ? p.reject(Error(msg.error.message)) : p.resolve(msg.result);
      }
    };
    async function evaluate(expression) {
      const r = await call("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true });
      if (r.exceptionDetails) throw Error(r.exceptionDetails.text);
      return r.result.value;
    }
    async function fileInput(selector, file) {
      const { root } = await call("DOM.getDocument");
      const { nodeId } = await call("DOM.querySelector", { nodeId: root.nodeId, selector });
      await call("DOM.setFileInputFiles", { nodeId, files: [file] });
    }
    await call("Page.enable");
    await call("Page.setDownloadBehavior", { behavior: "allow", downloadPath: dir });
    await call("Page.navigate", { url: pathToFileURL(path.resolve("dist/TakeSift.html")).href });
    await until(() => evaluate("!!document.querySelector('#example')?.onclick"));
    await evaluate("document.querySelector('#example').click(); document.querySelectorAll('#cards .take')[1].querySelector('button:last-child').click(); document.querySelectorAll('nav button')[1].click()");
    assert.equal(await evaluate("document.querySelector('#progress').textContent"), "1 / 4 selected");
    await evaluate("document.querySelector('#save-session').click()");
    const saved = path.join(dir, "takesift-session.json");
    await until(() => fs.existsSync(saved) && fs.statSync(saved).size > 0);
    const data = JSON.parse(fs.readFileSync(saved, "utf8"));
    assert.equal(data.current, 1);
    assert.equal(data.picks[0], 1);
    assert.equal(data.picks.filter(p => p !== null).length, 1);
    const bad = path.join(dir, "bad.json");
    fs.writeFileSync(bad, '{"version":999}');
    await fileInput("#open-session", bad);
    await until(() => evaluate("document.querySelector('#msg').className === 'error'"));
    assert.equal(await evaluate("document.querySelector('#progress').textContent"), "1 / 4 selected");
    assert.equal(await evaluate("document.querySelector('#line').textContent"), "You can borrow 12 books at a time.");
    fs.writeFileSync(bad, "{");
    await evaluate("document.querySelector('#msg').textContent = ''");
    await fileInput("#open-session", bad);
    await until(() => evaluate("document.querySelector('#msg').textContent.startsWith('Could not open session.')"));
    assert.equal(await evaluate("document.querySelector('#progress').textContent"), "1 / 4 selected");
    // Attach a local file to exercise stale object URL detachment on open.
    const media = path.join(dir, "test.wav");
    fs.writeFileSync(media, Buffer.from("RIFF0000WAVE"));
    await fileInput("#media", media);
    await until(() => evaluate("!document.querySelector('#player').hidden"));
    await fileInput("#open-session", saved);
    await until(() => evaluate("document.querySelector('#msg').textContent.startsWith('Session opened.')"));
    assert.equal(await evaluate("document.querySelector('#progress').textContent"), "1 / 4 selected");
    assert.equal(await evaluate("document.querySelector('#player').hidden && !document.querySelector('video').hasAttribute('src')"), true);
    assert.equal(await evaluate("document.querySelector('#line').textContent"), "You can borrow 12 books at a time.");
    await evaluate("document.querySelectorAll('nav button')[0].click()");
    assert.equal(await evaluate("document.querySelector('#cards .chosen time').textContent"), "00:00:35.000 – 00:00:38.200");
    console.log("Offline standalone smoke passed: partial save/open, invalid input, media detachment.");
  } finally {
    if (ws) ws.close();
    const exited = new Promise(r => browser.once("exit", r));
    browser.kill();
    await Promise.race([exited, sleep(3000)]);
    try { fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); } catch {}
  }
}
main().catch(e => { console.error(e); process.exitCode = 1; });
