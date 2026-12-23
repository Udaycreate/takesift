"use strict";
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const E = require("./engine");
const script = fs.readFileSync("examples/script.txt", "utf8");
const captions = fs.readFileSync("examples/takes.srt", "utf8");
const rows = E.rank(script, E.parse(captions));
const partial = () => E.session(script, captions, rows, [1, null, 0, null], 2);

test("partial session round trips with position and unchanged cut-list format", () => {
  const restored = E.restoreSession(JSON.parse(JSON.stringify(partial())));
  assert.equal(restored.script, script);
  assert.equal(restored.captions, captions);
  assert.deepEqual(restored.rows, rows);
  assert.deepEqual(restored.picks, [1, null, 0, null]);
  assert.equal(restored.current, 2);
  assert.deepEqual(E.plan(restored.rows, [1, 0, 0, 0]), E.plan(rows, [1, 0, 0, 0]));
});
test("unfinished input can be saved before matching", () => {
  const restored = E.restoreSession(E.session("Draft", "unfinished", [], [], 0));
  assert.equal(restored.captions, "unfinished");
  assert.deepEqual(restored.rows, []);
});
test("identical readings restore the exact selected source range", () => {
  const takes = rows[0].takes;
  const early = takes.findIndex(t => t.start === 5);
  const late = takes.findIndex(t => t.start === 35);
  assert.ok(early >= 0 && late >= 0);
  assert.equal(takes[early].text, takes[late].text);
  for (const pick of [early, late]) {
    const data = E.session(script, captions, rows, [pick, null, null, null], 0);
    const restored = E.restoreSession(JSON.parse(JSON.stringify(data)));
    assert.deepEqual(restored.rows[0].takes[restored.picks[0]], takes[pick]);
  }
});
test("reject malformed, unsupported and extra fields", () => {
  for (const data of [null, [], {}, { ...partial(), version: 2 },
    { ...partial(), recordingPath: "private.mp4" }, { ...partial(), script: 1 },
    { ...partial(), captions: "broken" }, { ...partial(), current: -1 },
    { ...partial(), current: 4 }, { ...partial(), picks: [] },
    { ...partial(), reviewing: false }]) assert.throws(() => E.restoreSession(data));
});
test("reject invalid or overlapping picks", () => {
  for (const pick of [-1, 0.5, 99, "0", {}, false])
    assert.throws(() => E.restoreSession({ ...partial(), picks: [pick, null, null, null] }));
  const duplicate = { ...partial(), script: "One line\nOne line",
    captions: "00:00.000 --> 00:01.000\nOne line", picks: [0, 0], current: 0 };
  assert.throws(() => E.restoreSession(duplicate), /overlap/);
});
