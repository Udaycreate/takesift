"use strict";
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const E = require("./engine");
const D = require("./demos");

function buildDemoClips() {
  const rows = E.rankMulti(D.multi.script, D.multi.sources);
  // Intentionally select src_main at 0–3.6s and exact picks across all 3 sources
  const picks = [
    rows[0].takes.find((t) => t.sourceId === "src_main" && t.start === 0),
    rows[1].takes.find((t) => t.sourceId === "src_pickup" && t.status === "exact_transcript_match"),
    rows[2].takes.find((t) => t.sourceId === "src_pickup" && t.status === "exact_transcript_match"),
    rows[3].takes.find((t) => t.sourceId === "src_vo" && t.status === "exact_transcript_match"),
    rows[4].takes.find((t) => t.sourceId === "src_vo" && t.status === "exact_transcript_match"),
    rows[5].takes.find((t) => t.sourceId === "src_main" && t.status === "exact_transcript_match"),
  ].map((t) => ({ sourceId: t.sourceId, start: t.start, end: t.end }));
  return { rows, clips: E.planMulti(rows, picks, D.multi.sources) };
}

test("cut list v2 JSON preserves multi-source provenance without private paths", () => {
  const { clips } = buildDemoClips();
  const out = E.exportCutListV2(clips, D.multi.sources);
  assert.equal(out.format, "takesift/cut-list");
  assert.equal(out.version, 2);
  assert.equal(out.sources.length, 3);
  assert.equal(out.clips.length, 6);
  assert.equal(out.clips[0].timelineStartMs, 0);
  assert.equal(out.clips.at(-1).timelineEndMs, out.totalDurationMs);
  assert.ok(!JSON.stringify(out).includes("C:\\"));
  assert.ok(!JSON.stringify(out).includes("D:\\"));
});

test("CueFold export works natively with real CueFold parser even with identical source timestamps", () => {
  const rows = E.rankMulti(D.multi.script, D.multi.sources);
  const sMain = rows[0].takes.find((t) => t.sourceId === "src_main" && t.start === 0);
  const sPick = rows[0].takes.find((t) => t.sourceId === "src_pickup" && t.start === 0);
  const clips = E.planMulti(
    [{ line: "A", takes: [sMain] }, { line: "B", takes: [sPick] }],
    [0, 0],
    D.multi.sources,
  );
  const cfJson = E.exportCueFold(clips);
  assert.equal(cfJson.format, "cuefold/1");
  assert.equal(cfJson.notes.length, 2);
  assert.equal(cfJson.notes[0].start, 0);
  assert.equal(cfJson.notes[0].end, 3600);
  assert.equal(cfJson.notes[1].start, 3600);
  assert.equal(cfJson.notes[1].end, 7200);

  // Verify against companion CueFold repository if present locally
  const cuefoldPath = path.resolve(__dirname, "../public/cuefold.js");
  if (fs.existsSync(cuefoldPath)) {
    const CueFold = require(cuefoldPath);
    const parsed = CueFold.parse(JSON.stringify(cfJson));
    assert.equal(parsed.length, 2);
    const srt = CueFold.render(parsed, "srt");
    assert.match(srt, /00:00:00,000 --> 00:00:03,600/);
    assert.match(srt, /00:00:03,600 --> 00:00:07,200/);
  }
});

test("synchronized SRT export uses assembled timeline timestamps and spoken text", () => {
  const { clips } = buildDemoClips();
  const srt = E.exportSRT(clips);
  const parsed = E.parse(srt);
  assert.equal(parsed.length, 6);
  assert.equal(parsed[0].start, 0);
  assert.equal(parsed[1].start, parsed[0].end);
  assert.equal(parsed.at(-1).end, clips.at(-1).timelineEnd);
});

test("FFconcat and FFmpeg filter_complex exports reference all sources safely", () => {
  const { clips } = buildDemoClips();
  const ffc = E.exportFFconcat(clips);
  assert.match(ffc, /^ffconcat version 1\.0/);
  assert.match(ffc, /file 'studio-main\.mp4'/);
  assert.match(ffc, /file 'studio-pickup\.mp4'/);
  assert.match(ffc, /file 'desk-voiceover\.mp4'/);

  const script = E.exportFFmpegScript(clips, { fps: 30, width: 640, height: 360 });
  assert.match(script, /-i "studio-main\.mp4"/);
  assert.match(script, /-i "studio-pickup\.mp4"/);
  assert.match(script, /-i "desk-voiceover\.mp4"/);
  assert.match(script, /concat=n=6:v=1:a=1\[outv\]\[outa\]/);
});

test("FCPXML 1.9 export generates well-formed structure with rational frame math and markers", () => {
  const rows = E.rankMulti(D.multi.script, D.multi.sources);
  const flaggedTake = rows[1].takes.find((t) => t.flags.some((f) => /Number/.test(f)));
  const cleanTake = rows[0].takes.find((t) => t.sourceId === "src_pickup");
  const clips = E.planMulti(
    [{ line: "A", takes: [cleanTake] }, { line: "B", takes: [flaggedTake] }],
    [{ sourceId: cleanTake.sourceId, start: cleanTake.start, end: cleanTake.end }, { sourceId: flaggedTake.sourceId, start: flaggedTake.start, end: flaggedTake.end, note: "Fix number" }],
    D.multi.sources,
  );
  const xml = E.exportFCPXML(clips, D.multi.sources, { fps: "29.97", projectName: "Demo & Test" });
  assert.match(xml, /<fcpxml version="1\.9">/);
  assert.match(xml, /frameDuration="1001\/30000s"/);
  assert.match(xml, /name="Demo &amp; Test"/);
  assert.match(xml, /<asset id="r2"/);
  assert.match(xml, /<asset id="r3"/);
  assert.match(xml, /<media-rep kind="original-media" src="file:\/\/\/studio-pickup\.mp4"\/>/);
  assert.match(xml, /<media-rep kind="original-media" src="file:\/\/\/studio-main\.mp4"\/>/);
  assert.match(xml, /<marker .*value="Review: Number changed"/);
  assert.match(xml, /<note>Fix number<\/note>/);
  assert.match(xml, /<\/fcpxml>/);

  const absWin = E.exportFCPXML(clips, D.multi.sources, { fps: "30", mediaDir: "C:\\test media\\" });
  assert.match(absWin, /src="file:\/\/\/C:\/test%20media\/studio-pickup\.mp4"/);
  const absPosix = E.exportFCPXML(clips, D.multi.sources, { fps: "30", mediaDir: "/tmp/my clips/" });
  assert.match(absPosix, /src="file:\/\/\/tmp\/my%20clips\/studio-pickup\.mp4"/);

  assert.throws(() => E.exportFCPXML(clips, D.multi.sources, { fps: "12" }), /Unsupported/);
});

test("blocks FFconcat, FFmpeg script, and FCPXML on identical filenames while keeping safe exports working", () => {
  const sources = [
    { id: "src_cam_a", name: "Cam A", fileName: "recording.mp4", duration: 10, captions: "1\n00:00:00,000 --> 00:00:03,000\nLine one.\n" },
    { id: "src_cam_b", name: "Cam B", fileName: "recording.mp4", duration: 10, captions: "1\n00:00:00,000 --> 00:00:03,000\nLine two.\n" },
  ];
  const rows = E.rankMulti("Line one.\nLine two.", sources);
  const picks = [
    { sourceId: "src_cam_a", start: 0, end: 3 },
    { sourceId: "src_cam_b", start: 0, end: 3 },
  ];
  const clips = E.planMulti(rows, picks, sources);

  const collisions = E.findExportFilenameCollisions(clips, sources);
  assert.equal(collisions.length, 1);
  assert.equal(collisions[0].caseOnly, false);
  assert.deepEqual(collisions[0].sources.map((s) => s.sourceId), ["src_cam_a", "src_cam_b"]);

  for (const fn of [
    () => E.exportFFconcat(clips, sources),
    () => E.exportFFmpegScript(clips, { sources }),
    () => E.exportFCPXML(clips, sources),
  ]) {
    assert.throws(fn, (err) => {
      assert.equal(err.code, "EXPORT_FILENAME_COLLISION");
      assert.match(err.message, /Cam A \(src_cam_a: "recording\.mp4"\)/);
      assert.match(err.message, /Cam B \(src_cam_b: "recording\.mp4"\)/);
      assert.match(err.message, /01 \/ SOURCES/);
      assert.match(err.message, /Cut list v2 JSON, CueFold JSON, or SRT/);
      return true;
    });
  }

  // Safe exports still work and preserve distinct source identity.
  const cutList = E.exportCutListV2(clips, sources);
  assert.equal(cutList.sources.length, 2);
  assert.deepEqual(cutList.clips.map((c) => c.sourceId), ["src_cam_a", "src_cam_b"]);
  const cf = E.exportCueFold(clips);
  assert.equal(cf.format, "cuefold/1");
  assert.equal(cf.notes.length, 2);
  assert.equal(E.parse(E.exportSRT(clips)).length, 2);
});

test("blocks affected exports on case-only filename collisions", () => {
  const sources = [
    { id: "src_a", name: "Studio A", fileName: "Recording.MP4", duration: 10, captions: "1\n00:00:00,000 --> 00:00:03,000\nAlpha line.\n" },
    { id: "src_b", name: "Studio B", fileName: "recording.mp4", duration: 10, captions: "1\n00:00:00,000 --> 00:00:03,000\nBeta line.\n" },
  ];
  const rows = E.rankMulti("Alpha line.\nBeta line.", sources);
  const clips = E.planMulti(
    rows,
    [{ sourceId: "src_a", start: 0, end: 3 }, { sourceId: "src_b", start: 0, end: 3 }],
    sources,
  );
  const collisions = E.findExportFilenameCollisions(clips, sources);
  assert.equal(collisions.length, 1);
  assert.equal(collisions[0].caseOnly, true);
  assert.deepEqual(collisions[0].fileNames, ["Recording.MP4", "recording.mp4"]);

  assert.throws(() => E.exportFFmpegScript(clips, { sources }), /case-only/i);
  assert.throws(() => E.exportFFconcat(clips, sources), /case-only/i);
  assert.throws(() => E.exportFCPXML(clips, sources), /case-only/i);
});

test("repeated same-source picks and unused duplicate sources do not block exports", () => {
  const sources = [
    {
      id: "src_a",
      name: "Cam A",
      fileName: "recording.mp4",
      duration: 12,
      captions: "1\n00:00:00,000 --> 00:00:03,000\nLine one.\n\n2\n00:00:04,000 --> 00:00:07,000\nLine two.\n",
    },
    {
      id: "src_b_unused",
      name: "Cam B Unused",
      fileName: "recording.mp4",
      duration: 12,
      captions: "1\n00:00:00,000 --> 00:00:03,000\nUnused take.\n",
    },
  ];
  const rows = E.rankMulti("Line one.\nLine two.", sources);
  const clips = E.planMulti(
    rows,
    [{ sourceId: "src_a", start: 0, end: 3 }, { sourceId: "src_a", start: 4, end: 7 }],
    sources,
  );
  assert.deepEqual(E.findExportFilenameCollisions(clips, sources), []);
  assert.match(E.exportFFconcat(clips, sources), /file 'recording\.mp4'/);
  assert.match(E.exportFFmpegScript(clips, { sources }), /concat=n=2:v=1:a=1/);
  assert.match(E.exportFCPXML(clips, sources), /src="file:\/\/\/recording\.mp4"/);
});

test("renaming a colliding source fileName recovers path-based exports cleanly via planMulti", () => {
  const sources = [
    { id: "src_a", name: "Cam A", fileName: "recording.mp4", duration: 10, captions: "1\n00:00:00,000 --> 00:00:03,000\nLine one.\n" },
    { id: "src_b", name: "Cam B", fileName: "recording.mp4", duration: 10, captions: "1\n00:00:00,000 --> 00:00:03,000\nLine two.\n" },
  ];
  const rows = E.rankMulti("Line one.\nLine two.", sources);
  const picks = [
    { sourceId: "src_a", start: 0, end: 3 },
    { sourceId: "src_b", start: 0, end: 3 },
  ];
  assert.equal(E.findExportFilenameCollisions(E.planMulti(rows, picks, sources), sources).length, 1);

  // User attaches a uniquely named recording file to Cam B (stale take.fileName still says recording.mp4).
  const updatedSources = [sources[0], { ...sources[1], fileName: "cam-b.mp4" }];
  const recoveredClips = E.planMulti(rows, picks, updatedSources);
  assert.deepEqual(E.findExportFilenameCollisions(recoveredClips, updatedSources), []);
  assert.match(E.exportFFconcat(recoveredClips, updatedSources), /file 'cam-b\.mp4'/);
  assert.match(E.exportFFmpegScript(recoveredClips, { sources: updatedSources }), /-i "recording\.mp4" -i "cam-b\.mp4"/);
  const xml = E.exportFCPXML(recoveredClips, updatedSources);
  assert.match(xml, /src="file:\/\/\/recording\.mp4"/);
  assert.match(xml, /src="file:\/\/\/cam-b\.mp4"/);
});
