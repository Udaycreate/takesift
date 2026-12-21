const { test } = require("node:test"),
  assert = require("node:assert/strict"),
  fs = require("node:fs"),
  E = require("./engine");
const read = (f) => fs.readFileSync("examples/" + f, "utf8");
const cues = E.parse(read("takes.srt")),
  rows = E.rank(read("script.txt"), cues);
test("demo ranks repeats without auto-picking", () =>
  assert.deepEqual(
    rows[0].takes.map((t) => t.start),
    [5, 35, 0],
  ));
test("SRT BOM CRLF", () =>
  assert.equal(
    E.parse("\uFEFF" + read("takes.srt").replace(/\r?\n/g, "\r\n")).length,
    9,
  ));
test("WebVTT settings and tags", () =>
  assert.deepEqual(
    E.parse("WEBVTT\n\n00:01.000 --> 00:02.500 align:left\n<i>One</i>\ntwo"),
    [{ start: 1, end: 2.5, text: "One two" }],
  ));
for (const s of [
  "",
  "x",
  "00:00.000 --> 00:02.000",
  "00:00.000 --> 00:00.000\nx",
  "00:00.000 --> 00:61.000\nx",
])
  test("reject " + JSON.stringify(s), () => assert.throws(() => E.parse(s)));
test("number", () => assert.match(rows[1].takes[1].flags[0], /Number/));
test("negation", () => assert.match(rows[2].takes[1].flags[0], /Negation/));
test("typography", () =>
  assert.deepEqual(E.tokens("Don’t GO!"), ["don't", "go"]));
test("Hindi", () => assert.deepEqual(E.tokens("नमस्ते भारत"), ["नमस्ते", "भारत"]));
test("splits across cues", () =>
  assert.equal(
    E.rank("one two", [
      { start: 1, end: 2, text: "one" },
      { start: 2, end: 3, text: "two" },
    ])[0].takes[0].score,
    1,
  ));
test("no unrelated match", () =>
  assert.equal(E.rank("mars rover", cues)[0].takes.length, 0));
test("no unfinished cut lists", () => assert.throws(() => E.plan(rows, [0])));
test("no overlap", () =>
  assert.throws(() => E.plan([rows[0], rows[0]], [1, 1]), /overlap/));
test("script order", () =>
  assert.deepEqual(
    E.plan(rows, [1, 0, 0, 0]).map((t) => t.start),
    [35, 20, 25, 40],
  ));
test("export format", () =>
  assert.match(
    E.concat(E.plan(rows, [0, 0, 0, 0])),
    /^ffconcat version 1.0\nfile source.mp4\ninpoint 5.000\noutpoint 8.200/,
  ));
