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
      const r = await call("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true });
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
    await call("Emulation.setDeviceMetricsOverride", { width: 1440, height: 920, deviceScaleFactor: 1, mobile: false });
    await call("Page.setDownloadBehavior", { behavior: "allow", downloadPath: dir });
    await call("Page.navigate", { url: pathToFileURL(path.resolve("dist/TakeSift.html")).href });
    await until(() => evaluate("!!document.querySelector('#demo-multi')?.onclick"), "App boot");

    // 1. Load 3-recording multi-source demo
    await evaluate("document.querySelector('#demo-multi').click()");
    await until(() => evaluate("!document.querySelector('#review').hidden"), "Review visible");
    assert.equal(await evaluate("document.querySelectorAll('#section-nav .nav-item').length"), 6);
    assert.equal(await evaluate("document.querySelectorAll('#cards .take-card').length"), 2); // identical timestamp tie across 2 sources!

    // 2. Select takes across all 3 sources, test diff & trim
    await evaluate("document.querySelector('#toggle-select').click()");
    assert.equal(await evaluate("document.querySelector('#progress').textContent"), "1 / 6 selected");
    await evaluate("document.querySelector('[data-trim=\"out\"][data-delta=\"-0.1\"]').click()");
    assert.equal(await evaluate("document.querySelector('#out-input').value"), "3.500");
    await evaluate("document.querySelector('#review-note').value = 'Tighter ending'; document.querySelector('#review-note').dispatchEvent(new Event('input'));");

    // Jump to section 2 (wrong number + false start) and select clean take
    await evaluate("document.querySelectorAll('#section-nav .nav-item')[1].click()");
    const diffText = await evaluate("document.querySelector('#diff-view').textContent");
    assert.ok(diffText.length > 0);
    await evaluate("document.querySelector('#toggle-select').click()");
    assert.equal(await evaluate("document.querySelector('#progress').textContent"), "2 / 6 selected");

    // Capture honest desktop screenshot if requested
    if (capturePreview) {
      // Pick remaining 4 clean takes so timeline looks realistic and complete
      for (const s of [2, 3, 4, 5]) {
        await evaluate(`document.querySelectorAll('#section-nav .nav-item')[${s}].click(); document.querySelector('#toggle-select').click();`);
      }
      // Go back to section 2 (index 1) and inspect a flagged take so the UI shows diff + warnings + full timeline
      await evaluate("document.querySelectorAll('#section-nav .nav-item')[1].click(); document.querySelectorAll('#cards .take-card')[1].click();");
      await sleep(150);
      const shot = await call("Page.captureScreenshot", { format: "png" });
      fs.writeFileSync("preview.png", Buffer.from(shot.data, "base64"));
      console.log("Captured updated preview.png (1440x920)");

      // Undo section 3-6 picks to continue partial-session checks
      for (const s of [2, 3, 4, 5]) {
        await evaluate(`document.querySelectorAll('#section-nav .nav-item')[${s}].click(); document.querySelector('#toggle-select').click();`);
      }
      await evaluate("document.querySelectorAll('#section-nav .nav-item')[1].click();");
    }

    // 3. Save v2 partial session and verify contents
    await evaluate("document.querySelector('#save-session').click()");
    const saved = path.join(dir, "takesift-session.json");
    await until(() => fs.existsSync(saved) && fs.statSync(saved).size > 0, "Session v2 download");
    const sessionData = JSON.parse(fs.readFileSync(saved, "utf8"));
    assert.equal(sessionData.version, 2);
    assert.equal(sessionData.sources.length, 3);
    assert.equal(sessionData.picks[0].trimEnd, 3.5);
    assert.equal(sessionData.picks[0].note, "Tighter ending");
    assert.equal(sessionData.picks.filter(Boolean).length, 2);

    // 4. Reject invalid session without losing state
    const bad = path.join(dir, "bad.json");
    fs.writeFileSync(bad, '{"version":999}');
    await fileInput("#open-session", bad);
    await until(() => evaluate("document.querySelector('#msg').className === 'error'"), "Invalid session rejected");
    assert.equal(await evaluate("document.querySelector('#progress').textContent"), "2 / 6 selected");

    // 5. Reopen saved v2 session cleanly
    await fileInput("#open-session", saved);
    await until(() => evaluate("document.querySelector('#msg').textContent.includes('Session opened')"), "Session v2 reopened");
    assert.equal(await evaluate("document.querySelector('#progress').textContent"), "2 / 6 selected");
    assert.equal(await evaluate("document.querySelectorAll('#section-nav .nav-item').length"), 6);

    // 6. Test v1 legacy session upgrade in the browser
    const D = require("../demos");
    const E = require("../engine");
    const cSrc = D.classic.sources[0];
    const v1Rows = E.rank(D.classic.script, E.parse(cSrc.captions));
    const v1Path = path.join(dir, "legacy-v1.json");
    fs.writeFileSync(v1Path, JSON.stringify(E.session(D.classic.script, cSrc.captions, v1Rows, [1, 0, null, 0], 1)));
    await fileInput("#open-session", v1Path);
    await until(() => evaluate("document.querySelector('#msg').textContent.includes('upgraded from v1')"), "Legacy v1 session upgraded");
    assert.equal(await evaluate("document.querySelector('#progress').textContent"), "3 / 4 selected");

    // 7. Test responsive mobile viewport (no horizontal overflow)
    await call("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
    await sleep(150);
    const overflow = await evaluate("document.documentElement.scrollWidth > window.innerWidth + 2");
    assert.equal(overflow, false, "Mobile viewport should not overflow horizontally");

    assert.equal(consoleErrors.length, 0, "Unexpected browser runtime errors: " + consoleErrors.join("; "));
    console.log("Offline v0.3.0 browser smoke passed: multi-source demo, ties, diff, trim, v2 save/open, invalid input, v1 upgrade, responsive.");
  } finally {
    if (ws) ws.close();
    const exited = new Promise((r) => browser.once("exit", r));
    browser.kill();
    await Promise.race([exited, sleep(3000)]);
    try { fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); } catch {}
  }
}

main().catch((e) => { console.error(e); process.exitCode = 1; });
