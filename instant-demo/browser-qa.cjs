"use strict";
const assert = require("node:assert/strict");
const fs = require("node:fs");
const http = require("node:http");
const os = require("node:os");
const path = require("node:path");
const { spawn } = require("node:child_process");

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
  const bin = [
    process.env.CHROME_BIN,
    "C:/Program Files/Google/Chrome/Application/chrome.exe",
    "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
    "/usr/bin/chromium",
    "/usr/bin/google-chrome",
  ].find((p) => p && fs.existsSync(p));
  if (!bin) throw Error("Set CHROME_BIN to a Chromium executable.");

  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "takesift-demo-qa-"));
  const browser = spawn(
    bin,
    [
      "--headless=new",
      "--enable-logging=stderr",
      "--disable-background-networking",
      "--no-first-run",
      "--no-default-browser-check",
      "--window-size=1280,920",
      "--remote-debugging-port=0",
      "--user-data-dir=" + path.join(dir, "profile"),
      "about:blank",
    ],
    { windowsHide: true },
  );

  let ws;
  let stderr = "";
  browser.stderr.on("data", (b) => {
    stderr += b;
  });

  try {
    const endpoint = await until(
      () => stderr.match(/DevTools listening on ws:\/\/([^/]+)/)?.[1],
      "DevTools endpoint",
    );
    const pages = await (await fetch("http://" + endpoint + "/json/list")).json();
    ws = new WebSocket(pages.find((p) => p.type === "page").webSocketDebuggerUrl);
    await new Promise((resolve, reject) => {
      ws.onopen = resolve;
      ws.onerror = reject;
    });

    let id = 0;
    const pending = new Map();
    const errors = [];
    function call(method, params = {}) {
      return new Promise((resolve, reject) => {
        const n = ++id;
        pending.set(n, { resolve, reject });
        ws.send(JSON.stringify({ id: n, method, params }));
      });
    }
    ws.onmessage = (event) => {
      const msg = JSON.parse(event.data);
      if (msg.method === "Runtime.exceptionThrown") {
        errors.push(msg.params.exceptionDetails?.text || "Runtime exception");
      }
      const p = pending.get(msg.id);
      if (p) {
        pending.delete(msg.id);
        msg.error ? p.reject(Error(msg.error.message)) : p.resolve(msg.result);
      }
    };
    async function evaluate(expression) {
      const r = await call("Runtime.evaluate", {
        expression,
        returnByValue: true,
        awaitPromise: true,
        userGesture: true,
      });
      if (r.exceptionDetails) {
        throw Error(r.exceptionDetails.text + " " + (r.exceptionDetails.exception?.description || ""));
      }
      return r.result.value;
    }

    await call("Page.enable");
    await call("Runtime.enable");
    await call("Emulation.setDeviceMetricsOverride", {
      width: 1280,
      height: 920,
      deviceScaleFactor: 1,
      mobile: false,
    });
    await call("Page.setDownloadBehavior", { behavior: "allow", downloadPath: dir });

    const root = path.join(__dirname, "site");
    const server = http.createServer((req, res) => {
      const name = new URL(req.url, "http://localhost").pathname.replace(/^\/demo\//, "");
      const file = path.resolve(root, name || "index.html");
      if (!file.startsWith(root + path.sep) || !fs.existsSync(file)) {
        res.writeHead(404);
        return res.end();
      }
      res.setHeader(
        "Content-Type",
        file.endsWith(".js")
          ? "text/javascript"
          : file.endsWith(".css")
            ? "text/css"
            : "text/html",
      );
      fs.createReadStream(file).pipe(res);
    });
    await new Promise((r) => server.listen(0, "127.0.0.1", r));

    try {
      const base = "http://127.0.0.1:" + server.address().port + "/demo/";
      await call("Page.navigate", { url: base + "index.html#takesift" });
      await until(() => evaluate("document.querySelectorAll('#sources .src-pill').length === 3"));

      // 1. Multi-source TakeSift v2 check + flagged default
      const status1 = await evaluate("document.querySelector('#status').textContent");
      assert.match(status1, /3 sources · 6 clips/);
      assert.match(status1, /1 flagged/);

      // Download takes-v2.json
      await evaluate("document.querySelector('#json').click()");
      const jf = path.join(dir, "takes-v2.json");
      await until(() => fs.existsSync(jf) && fs.statSync(jf).size > 0);
      const cutV2 = JSON.parse(fs.readFileSync(jf, "utf8"));
      assert.equal(cutV2.format, "takesift/cut-list");
      assert.equal(cutV2.version, 2);
      assert.equal(cutV2.clips.length, 6);

      if (process.env.SHOT_TAKESIFT) {
        const s = await call("Page.captureScreenshot", { format: "png" });
        fs.writeFileSync(process.env.SHOT_TAKESIFT, Buffer.from(s.data, "base64"));
      }

      // 2. Transfer into CueFold & check markers toggle
      await evaluate("document.querySelector('#transfer').click()");
      await until(() => evaluate("!document.querySelector('#cuefold').hidden"));
      assert.equal(await evaluate("document.querySelectorAll('#preview .cue').length"), 6);
      assert.equal(await evaluate("document.querySelector('#qaBar').hidden"), false);

      await evaluate("document.querySelector('#tsMode').value='markers'; document.querySelector('#tsMode').dispatchEvent(new Event('change'))");
      assert.equal(await evaluate("document.querySelectorAll('#preview .cue').length"), 1);

      // 3. Switch back to subtitles + Keep list CSV mode
      await evaluate("document.querySelector('#tsMode').value='subtitles'; document.querySelector('#tsMode').dispatchEvent(new Event('change'))");
      await evaluate("document.querySelector('#change').value='keep'; document.querySelector('#change').dispatchEvent(new Event('change'))");
      assert.equal(await evaluate("document.querySelectorAll('#preview .cue.warn').length"), 1);
      assert.equal(await evaluate("document.querySelectorAll('#preview .cue.dropped').length"), 1);
      assert.equal(await evaluate("document.querySelector('#srt').disabled"), true);

      // Opt into clipped cues
      await evaluate("document.querySelector('#allowTrimmed').checked=true; document.querySelector('#allowTrimmed').dispatchEvent(new Event('change'))");
      assert.equal(await evaluate("document.querySelectorAll('#preview .cue.warn').length"), 0);
      assert.equal(await evaluate("document.querySelector('#vtt').disabled"), false);

      await evaluate("document.querySelector('#vtt').click()");
      const vf = path.join(dir, "rough-cut.vtt");
      await until(() => fs.existsSync(vf) && fs.statSync(vf).size > 0);
      assert.match(fs.readFileSync(vf, "utf8"), /^WEBVTT\n/);

      if (process.env.SHOT_CUEFOLD) {
        const s = await call("Page.captureScreenshot", { format: "png" });
        fs.writeFileSync(process.env.SHOT_CUEFOLD, Buffer.from(s.data, "base64"));
      }

      // 4. Clean matches + reset
      await evaluate("document.querySelector('#reset').click()");
      assert.equal(await evaluate("document.querySelector('#change').value"), "0");

      // 5. Mobile viewport check (375px)
      await call("Emulation.setDeviceMetricsOverride", {
        width: 375,
        height: 812,
        deviceScaleFactor: 1,
        mobile: false,
      });
      await evaluate("location.hash='takesift'");
      await until(() => evaluate("!document.querySelector('#takesift').hidden"));
      assert.equal(await evaluate("document.documentElement.scrollWidth <= innerWidth + 1"), true);
      if (process.env.SHOT_MOBILE) {
        const s = await call("Page.captureScreenshot", { format: "png" });
        fs.writeFileSync(process.env.SHOT_MOBILE, Buffer.from(s.data, "base64"));
      }

      assert.deepEqual(errors, [], "Runtime errors: " + errors.join("; "));
      console.log(
        "Demo browser QA passed: multi-source v2, takes-v2.json, markers, keep-list CSV, clipped opt-in, WebVTT export, QA bar, 375px mobile.",
      );
    } finally {
      server.close();
    }
  } finally {
    if (ws) ws.close();
    const exited = new Promise((r) => browser.once("exit", r));
    browser.kill();
    await Promise.race([exited, sleep(3000)]);
    try {
      fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
    } catch {}
  }
}

main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
