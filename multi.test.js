"use strict";
const { test } = require("node:test");
const assert = require("node:assert/strict");
const E = require("./engine");
const D = require("./demos");

test("multi-source ranks candidates across all 3 recordings", () => {
  const rows = E.rankMulti(D.multi.script, D.multi.sources);
  assert.equal(rows.length, 6);
  const allSourceIds = new Set(rows.flatMap((r) => r.takes.map((t) => t.sourceId)));
  assert.deepEqual([...allSourceIds].sort(), ["src_main", "src_pickup", "src_vo"]);
});

test("identical timestamps in different recordings stay distinct and non-overlapping", () => {
  const rows = E.rankMulti(D.multi.script, D.multi.sources);
  const line0 = rows[0].takes;
  const mainTake = line0.find((t) => t.sourceId === "src_main" && t.start === 0 && t.end === 3.6);
  const pickupTake = line0.find((t) => t.sourceId === "src_pickup" && t.start === 0 && t.end === 3.6);
  assert.ok(mainTake && pickupTake);
  assert.notEqual(mainTake.candidateId, pickupTake.candidateId);
  assert.equal(mainTake.tied, true);
  assert.equal(pickupTake.tied, true);
  assert.equal(E.overlaps(mainTake, pickupTake), false);

  // Two clips from different sources with identical 0–3.6s timestamps CAN both be selected!
  const dupRows = [
    { line: "Line A", takes: [mainTake] },
    { line: "Line B", takes: [pickupTake] },
  ];
  const clips = E.planMulti(dupRows, [0, 0], D.multi.sources);
  assert.equal(clips.length, 2);
  assert.equal(clips[0].timelineStartMs, 0);
  assert.equal(clips[1].timelineStartMs, 3600);
});

test("same-source overlap is rejected in planMulti", () => {
  const rows = E.rankMulti(D.multi.script, D.multi.sources);
  const mainTake = rows[0].takes.find((t) => t.sourceId === "src_main");
  assert.throws(
    () => E.planMulti([{ line: "A", takes: [mainTake] }, { line: "B", takes: [mainTake] }], [0, 0], D.multi.sources),
    /overlap/i,
  );
});

test("flags incorrect number, missing negation, false start, fillers, and partial reading", () => {
  const rows = E.rankMulti(D.multi.script, D.multi.sources);

  const wrongNum = rows[1].takes.find((t) => t.text.includes("20 households"));
  assert.ok(wrongNum.flags.some((f) => /Number/.test(f)));
  assert.equal(wrongNum.status, "critical_review");

  const falseStart = rows[1].takes.find((t) => t.text.includes("battery one shared battery"));
  assert.ok(falseStart.flags.some((f) => /Repeated phrase/.test(f)));
  assert.ok(falseStart.repeatedPhrase);

  const missingNeg = rows[2].takes.find((t) => t.text.includes("You need diesel"));
  assert.ok(missingNeg.flags.some((f) => /Negation/.test(f)));
  assert.equal(missingNeg.status, "critical_review");

  const fillers = rows[3].takes.find((t) => t.text.includes("Um,"));
  assert.ok(fillers.flags.some((f) => /Filler words/.test(f)));
  assert.ok(fillers.fillers.includes("um") && fillers.fillers.includes("uh"));

  const partial = rows[5].takes.find((t) => t.text === "Clean backup power works best.");
  assert.ok(partial.flags.some((f) => /Partial reading/.test(f)));
});

test("sentence split across two caption cues matches exactly", () => {
  const rows = E.rankMulti(D.multi.script, D.multi.sources);
  const splitTake = rows[5].takes.find((t) => t.sourceId === "src_main");
  assert.ok(splitTake);
  assert.equal(splitTake.cueCount, 2);
  assert.equal(splitTake.status, "exact_transcript_match");
  assert.equal(splitTake.score, 1);
});

test("alignWords produces exact missing, extra, and changed token evidence", () => {
  const cmp = E.compare(
    E.tokens("One shared battery can power 12 households"),
    E.tokens("One battery can really power 20 households"),
  );
  assert.deepEqual(cmp.missing, ["shared"]);
  assert.deepEqual(cmp.extra, ["really"]);
  assert.deepEqual(cmp.changed, [{ script: "12", spoken: "20" }]);
  assert.ok(cmp.explanations.length >= 2);
});

test("Hindi and Hinglish comparison-only matching & negation detection", () => {
  const a = E.tokens("अब आपको कार्ड की जरूरत नहीं है");
  const b = E.tokens("ab aapko card ki jarurat nahi hai");
  const cmpMixed = E.compare(a, b);
  assert.ok(cmpMixed.score > 0.7);
  assert.ok(!cmpMixed.flags.some((f) => /Negation/.test(f)));

  const cMissingNeg = E.tokens("अब आपको कार्ड की जरूरत है");
  const cmpNeg = E.compare(a, cMissingNeg);
  assert.ok(cmpNeg.flags.some((f) => /Negation/.test(f)));
});

test("spelled-out number mismatch is flagged", () => {
  const cmp = E.compare(
    E.tokens("Wait five minutes before opening"),
    E.tokens("Wait ten minutes before opening"),
  );
  assert.ok(cmp.flags.some((f) => /Spelled number/.test(f)));
});

test("boundary trim overrides duration and checks source duration bounds", () => {
  const rows = E.rankMulti(D.multi.script, D.multi.sources);
  const pick0 = rows[0].takes.find((t) => t.sourceId === "src_pickup");
  const clips = E.planMulti(
    [rows[0]],
    [{ sourceId: pick0.sourceId, start: pick0.start, end: pick0.end, trimStart: 0.25, trimEnd: 3.1, note: "Tight intro", reviewed: true }],
    D.multi.sources,
  );
  assert.equal(clips[0].start, 0.25);
  assert.equal(clips[0].end, 3.1);
  assert.equal(clips[0].durationMs, 2850);
  assert.equal(clips[0].trimmed, true);
  assert.equal(clips[0].note, "Tight intro");
  assert.equal(clips[0].reviewed, true);

  assert.throws(
    () =>
      E.planMulti(
        [rows[0]],
        [{ sourceId: pick0.sourceId, start: pick0.start, end: pick0.end, trimEnd: 999 }],
        D.multi.sources,
      ),
    /beyond/i,
  );
});

test("session v2 round-trips trims, notes, reviewed state, and rejects extra/bad fields", () => {
  const rows = E.rankMulti(D.multi.script, D.multi.sources);
  const p0 = rows[0].takes.find((t) => t.sourceId === "src_pickup");
  const p1 = rows[1].takes.find((t) => t.sourceId === "src_pickup");
  const picks = [
    { sourceId: p0.sourceId, start: p0.start, end: p0.end, trimStart: 0.2, trimEnd: 3.4, note: "Cleanest", reviewed: true },
    { sourceId: p1.sourceId, start: p1.start, end: p1.end },
    null, null, null, null,
  ];
  const saved = E.sessionV2({
    script: D.multi.script,
    sources: D.multi.sources,
    rows,
    picks,
    current: 2,
    ui: { filter: "warnings", activeTakeIndex: 1 },
  });
  const restored = E.restoreSession(JSON.parse(JSON.stringify(saved)));
  assert.equal(restored.version, 2);
  assert.equal(restored.current, 2);
  assert.equal(restored.picks[0].note, "Cleanest");
  assert.equal(restored.picks[0].trimStart, 0.2);
  assert.equal(restored.picks[0].reviewed, true);
  assert.equal(restored.ui.filter, "warnings");
  assert.equal(restored.sources.length, 3);

  // Reject private/unknown fields
  assert.throws(() => E.restoreSession({ ...saved, localPath: "C:\\secret" }));
  assert.throws(() =>
    E.restoreSession({
      ...saved,
      sources: [{ ...saved.sources[0], path: "D:\\video.mp4" }, saved.sources[1], saved.sources[2]],
    }),
  );
});

test("v1 session upgrades seamlessly into v2 multi-source workspace", () => {
  const classicSrc = D.classic.sources[0];
  const v1Rows = E.rank(D.classic.script, E.parse(classicSrc.captions));
  const v1Data = E.session(D.classic.script, classicSrc.captions, v1Rows, [1, 0, null, 0], 2);
  const restoredV1 = E.restoreSession(v1Data);
  const upgraded = E.upgradeV1ToV2(restoredV1);
  assert.equal(upgraded.version, 2);
  assert.equal(upgraded.sources.length, 1);
  assert.equal(upgraded.picks[0].sourceId, "src_1");
  assert.equal(upgraded.picks[0].start, 35);
  assert.equal(upgraded.picks[2], null);
  assert.equal(upgraded.current, 2);
});

test("handles duplicate source IDs and invalid inputs cleanly", () => {
  assert.throws(() => E.rankMulti("Hello world", [{ id: "dup", captions: "00:00.000 --> 00:01.000\nHello world" }, { id: "dup", captions: "00:00.000 --> 00:01.000\nHello world" }]));
  assert.throws(() => E.rankMulti("", D.multi.sources));
  assert.throws(() => E.rankMulti("Hello", []));
  assert.throws(() => E.rankMulti("Hello", [{ id: "empty", captions: "" }]));
});
