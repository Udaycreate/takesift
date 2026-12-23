"use strict";
const { test } = require("node:test");
const assert = require("node:assert/strict");
const E = require("./engine");
const D = require("./demos");

test("planBatchPairing pairs unique media matches by captionName or fileName", () => {
  const sources = [
    { id: "src_main", name: "Studio Main", fileName: "studio-main.mp4", captionName: "studio-main.srt", hasMedia: false, hasCaptions: true, duration: 28 },
    { id: "src_v1", name: "Recording 1", fileName: "source.mp4", captionName: "captions.srt", hasMedia: false, hasCaptions: true, duration: null },
    { id: "src_done", name: "Already Linked", fileName: "done.mp4", captionName: "done.srt", hasMedia: true, hasCaptions: true, duration: 10 },
  ];
  const res = E.planBatchPairing(
    [{ name: "studio-main.mp4" }, { name: "source.mp4" }, { name: "brand-new.mp4" }],
    sources,
    "media",
  );
  assert.equal(res.ambiguous.length, 0);
  assert.deepEqual(
    res.paired.map((p) => ({ fileName: p.fileName, sourceId: p.sourceId, matchType: p.matchType })),
    [
      { fileName: "studio-main.mp4", sourceId: "src_main", matchType: "exact_filename" },
      { fileName: "source.mp4", sourceId: "src_v1", matchType: "exact_filename" },
    ],
  );
  assert.deepEqual(res.unmatched.map((u) => u.fileName), ["brand-new.mp4"]);
});

test("planBatchPairing blocks silent pairing when two unattached sources share identical filename", () => {
  const sources = [
    { id: "src_cam_a", name: "Cam A", fileName: "recording.mp4", captionName: "recording.srt", hasMedia: false, hasCaptions: true, duration: 28, cueCount: 7 },
    { id: "src_cam_b", name: "Cam B", fileName: "recording.mp4", captionName: "recording.srt", hasMedia: false, hasCaptions: true, duration: 14, cueCount: 5 },
  ];
  const res = E.planBatchPairing([{ name: "recording.mp4" }], sources, "media");
  assert.equal(res.paired.length, 0);
  assert.equal(res.unmatched.length, 0);
  assert.equal(res.ambiguous.length, 1);
  assert.equal(res.ambiguous[0].reason, "duplicate_source_stem");
  assert.deepEqual(
    res.ambiguous[0].candidates.map((c) => c.sourceId),
    ["src_cam_a", "src_cam_b"],
  );
});

test("planBatchPairing blocks silent pairing when normalized stems collide (take_1 vs take-1)", () => {
  const sources = [
    { id: "src_1", name: "Day 1", fileName: "take_1.mp4", captionName: "day1.srt", hasMedia: false, hasCaptions: true },
    { id: "src_2", name: "Day 2", fileName: "take-1.mp4", captionName: "day2.srt", hasMedia: false, hasCaptions: true },
  ];
  const res = E.planBatchPairing([{ name: "take_1.mp4" }], sources, "media");
  assert.equal(res.paired.length, 0);
  assert.equal(res.ambiguous.length, 1);
  assert.equal(res.ambiguous[0].reason, "duplicate_source_stem");
  assert.equal(res.ambiguous[0].candidates[0].matchType, "exact_filename");
  assert.equal(res.ambiguous[0].candidates[1].matchType, "filename_stem");
});

test("planBatchPairing flags duplicate stems in the same incoming batch", () => {
  const sources = [
    { id: "src_1", name: "Main", fileName: "clip.mp4", captionName: "clip.srt", hasMedia: false, hasCaptions: true },
  ];
  const res = E.planBatchPairing([{ name: "clip.mp4" }, { name: "clip.mov" }], sources, "media");
  assert.equal(res.paired.length, 0);
  assert.equal(res.unmatched.length, 0);
  assert.equal(res.ambiguous.length, 2);
  assert.ok(res.ambiguous.every((a) => a.reason === "duplicate_batch_stem"));
});

test("planBatchPairing flags source_collision when two different stems match the same source", () => {
  const sources = [
    { id: "src_1", name: "Mismatched", fileName: "cam-a.mp4", captionName: "intro.srt", hasMedia: false, hasCaptions: true },
  ];
  const res = E.planBatchPairing([{ name: "cam-a.mp4" }, { name: "intro.mp4" }], sources, "media");
  assert.equal(res.paired.length, 0);
  assert.equal(res.ambiguous.length, 2);
  assert.ok(res.ambiguous.every((a) => a.reason === "source_collision"));
});

test("planBatchPairing detects ambiguous caption pairing for duplicate media stems", () => {
  const sources = [
    { id: "src_1", name: "Cam A", fileName: "take_1.mp4", captionName: "", hasMedia: true, hasCaptions: false },
    { id: "src_2", name: "Cam B", fileName: "take-1.mp4", captionName: "", hasMedia: true, hasCaptions: false },
  ];
  const res = E.planBatchPairing([{ name: "take-1.srt" }], sources, "captions");
  assert.equal(res.paired.length, 0);
  assert.equal(res.ambiguous.length, 1);
  assert.equal(res.ambiguous[0].reason, "duplicate_source_stem");
});

test("planBatchPairing pairs unambiguous captions by fileName and detects batch duplicate captions", () => {
  const sources = [
    { id: "src_1", name: "Cam A", fileName: "cam-a.mp4", captionName: "", hasMedia: true, hasCaptions: false },
    { id: "src_2", name: "Cam B", fileName: "cam-b.mp4", captionName: "", hasMedia: true, hasCaptions: false },
  ];
  const res = E.planBatchPairing(
    [{ name: "cam-a.srt" }, { name: "cam-b.srt" }, { name: "cam-b.vtt" }],
    sources,
    "captions",
  );
  assert.deepEqual(res.paired.map((p) => p.sourceId), ["src_1"]);
  assert.equal(res.ambiguous.length, 2);
  assert.ok(res.ambiguous.every((a) => a.reason === "duplicate_batch_stem"));
});

test("planBatchPairing skips already-attached source when only one matching source remains unattached", () => {
  const sources = [
    { id: "src_1", name: "Cam A", fileName: "recording.mp4", captionName: "recording.srt", hasMedia: true, hasCaptions: true },
    { id: "src_2", name: "Cam B", fileName: "recording.mp4", captionName: "recording.srt", hasMedia: false, hasCaptions: true },
  ];
  const res = E.planBatchPairing([{ name: "recording.mp4" }], sources, "media");
  assert.equal(res.ambiguous.length, 0);
  assert.deepEqual(res.paired.map((p) => p.sourceId), ["src_2"]);
});

test("planBatchPairing rejects invalid kind and handles empty/reopened session sources", () => {
  assert.throws(() => E.planBatchPairing([], [], "other"), /kind/i);
  const v1Upgraded = E.upgradeV1ToV2(
    E.restoreSession(
      E.session(D.classic.script, D.classic.sources[0].captions, E.rank(D.classic.script, E.parse(D.classic.sources[0].captions)), [1, 0, null, 0], 1),
    ),
  );
  const res = E.planBatchPairing([{ name: "source.mp4" }], v1Upgraded.sources, "media");
  assert.equal(res.paired.length, 1);
  assert.equal(res.paired[0].sourceId, "src_1");
  assert.equal(res.paired[0].matchType, "exact_filename");
});

test("checkDurationMismatch flags significant drift and tolerates small metadata rounding", () => {
  assert.equal(E.checkDurationMismatch(28, 28.2), null);
  assert.equal(E.checkDurationMismatch(null, 12), null);
  assert.equal(E.checkDurationMismatch(28, 0), null);
  const mismatch = E.checkDurationMismatch(28, 12.4);
  assert.deepEqual(mismatch, { expected: 28, actual: 12.4, diff: -15.6 });
});

test("reopened v2 session with identical filenames keeps separate sourceId identity and rejects extra fields", () => {
  const dupSources = [
    {
      id: "src_cam_a",
      name: "Cam A",
      fileName: "recording.mp4",
      captionName: "recording.srt",
      duration: 20,
      captions: "1\n00:00:00,000 --> 00:00:03,000\nHello from the studio.\n",
      enabled: true,
    },
    {
      id: "src_cam_b",
      name: "Cam B",
      fileName: "recording.mp4",
      captionName: "recording.srt",
      duration: 12,
      captions: "1\n00:00:00,000 --> 00:00:03,000\nHello from the studio.\n",
      enabled: true,
    },
  ];
  const rows = E.rankMulti("Hello from the studio.", dupSources);
  const pickB = rows[0].takes.find((t) => t.sourceId === "src_cam_b");
  const saved = E.sessionV2({
    script: "Hello from the studio.",
    sources: dupSources,
    rows,
    picks: [{ sourceId: pickB.sourceId, start: pickB.start, end: pickB.end, note: "Prefer Cam B", reviewed: true }],
    current: 0,
  });
  const restored = E.restoreSession(JSON.parse(JSON.stringify(saved)));
  assert.equal(restored.picks[0].sourceId, "src_cam_b");
  assert.equal(restored.picks[0].note, "Prefer Cam B");
  assert.equal(restored.sources[0].fileName, "recording.mp4");
  assert.equal(restored.sources[1].fileName, "recording.mp4");
  // Pairing a single recording.mp4 back into the reopened session MUST be ambiguous!
  const relink = E.planBatchPairing([{ name: "recording.mp4" }], restored.sources, "media");
  assert.equal(relink.paired.length, 0);
  assert.equal(relink.ambiguous.length, 1);
  assert.equal(relink.ambiguous[0].candidates.length, 2);
});
