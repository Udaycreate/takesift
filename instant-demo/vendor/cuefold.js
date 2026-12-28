// Times inside the core are integer milliseconds. Only EDL output uses frames.
(function (root) {
  "use strict";
  const VERSION = "0.3.1";
  const day = 86400000;
  const pad = (n) => String(n).padStart(2, "0");
  function check(test, message) {
    if (!test) throw new Error(message);
  }
  function stripBom(s) {
    return typeof s === "string" && s.charCodeAt(0) === 0xfeff ? s.slice(1) : s;
  }
  function ms(s) {
    check(
      typeof s === "string" && /^(?:\d{1,2}:)?\d{1,2}:\d{2}(?:[.,]\d{1,3})?$/.test(s),
      "Use M:SS or H:MM:SS.mmm",
    );
    const [sec, min, h = 0] = s.replace(",", ".").split(":").reverse().map(Number);
    check(
      sec < 60 && ((h === 0 && s.split(":").length === 2) || min < 60) && h < 24,
      "Time outside clock range",
    );
    return (h * 3600 + min * 60) * 1000 + Math.round(sec * 1000);
  }
  // Parse WebVTT timestamps strictly (dot decimal only; MM:SS.mmm or HH:MM:SS.mmm).
  function vttMs(s) {
    check(
      typeof s === "string" && /^(?:\d{2,}:)?\d{2}:\d{2}\.\d{3}$/.test(s),
      "Use HH:MM:SS.mmm or MM:SS.mmm in WebVTT",
    );
    const parts = s.split(":");
    const sec = Number(parts.at(-1));
    const min = Number(parts.at(-2));
    const h = parts.length === 3 ? Number(parts[0]) : 0;
    check(sec < 60 && min < 60 && h < 24, "WebVTT time outside clock range");
    return (h * 3600 + min * 60) * 1000 + Math.round(sec * 1000);
  }
  // Parse either clock timestamps or non-negative decimal seconds (used in keep lists / CSV).
  function flexibleMs(s) {
    const clean = String(s ?? "").trim();
    check(clean.length > 0, "Missing timestamp");
    if (/^\d+(?:\.\d+)?$/.test(clean)) {
      const value = Number(clean);
      check(Number.isFinite(value) && value >= 0 && value < day / 1000, "Time outside 24 hours");
      return Math.round(value * 1000);
    }
    return ms(clean);
  }
  function clock(n) {
    const s = Math.floor(n / 1000);
    return (
      pad(Math.floor(s / 3600)) +
      ":" +
      pad(Math.floor(s / 60) % 60) +
      ":" +
      pad(s % 60) +
      "." +
      String(n % 1000).padStart(3, "0")
    );
  }
  function cue(start, end, text, source, extra) {
    check(Number.isSafeInteger(start) && start >= 0 && start < day, "Invalid start");
    check(
      end === null || (Number.isSafeInteger(end) && end > start && end < day),
      "End must follow start and be below 24 hours",
    );
    check(
      typeof text === "string" && text.trim() && !text.includes("\0"),
      "Missing or invalid note",
    );
    const item = { start, end, text: text.trim(), source };
    if (extra !== undefined) item.meta = extra;
    return item;
  }
  function toSecMs(v, label) {
    check(
      typeof v === "number" &&
        Number.isFinite(v) &&
        v >= 0 &&
        v < day / 1000 &&
        Math.abs(v * 1000 - Math.round(v * 1000)) < 0.00001,
      label + " needs times in seconds with millisecond precision, below 24 hours",
    );
    return Math.round(v * 1000);
  }
  function clips(obj) {
    if (!obj || !obj.reviews || !Array.isArray(obj.clips)) return [];
    return obj.clips
      .filter(
        (c) =>
          Array.isArray(obj.reviews[c.id]?.feedback?.notes) &&
          obj.reviews[c.id].feedback.notes.length,
      )
      .map((c) => ({ id: c.id, title: c.title || c.id }));
  }
  function isCutListV2(obj) {
    return Boolean(
      obj &&
        typeof obj === "object" &&
        obj.format === "takesift/cut-list" &&
        obj.version === 2 &&
        Array.isArray(obj.clips),
    );
  }
  function cutListInfo(obj) {
    if (!isCutListV2(obj)) return null;
    const sources = new Set();
    let flagged = 0;
    let noted = 0;
    let trimmed = 0;
    for (const c of obj.clips) {
      if (c && typeof c.sourceId === "string" && c.sourceId.trim()) sources.add(c.sourceId);
      if (Array.isArray(c?.flags) && c.flags.length) flagged++;
      if (typeof c?.note === "string" && c.note.trim()) noted++;
      if (c?.trimmed) trimmed++;
    }
    return {
      format: obj.format,
      version: obj.version,
      generator: typeof obj.generator === "string" ? obj.generator : "TakeSift",
      sourceCount: sources.size,
      clipCount: obj.clips.length,
      totalDurationMs: Number.isSafeInteger(obj.totalDurationMs) ? obj.totalDurationMs : null,
      flaggedCount: flagged,
      notedCount: noted,
      trimmedCount: trimmed,
    };
  }
  // TakeSift v0.3.x multi-recording cut-list JSON (format: "takesift/cut-list", version: 2).
  // Allows identical source timestamps across distinct sourceIds while preventing same-source overlap.
  function fromCutListV2(obj, options = {}) {
    check(obj.clips.length > 0, "TakeSift v2 cut list is empty");
    const mode = options.mode === "markers" ? "markers" : "subtitles";
    const bySource = new Map();
    const out = [];
    let prevTimelineEnd = 0;
    for (let i = 0; i < obj.clips.length; i++) {
      const c = obj.clips[i];
      const label = "Clip " + (i + 1);
      check(
        c &&
          typeof c === "object" &&
          typeof c.sourceId === "string" &&
          c.sourceId.trim() &&
          typeof c.line === "string" &&
          c.line.trim() &&
          typeof c.text === "string" &&
          c.text.trim() &&
          !c.text.includes("\0") &&
          typeof c.score === "number" &&
          Number.isFinite(c.score) &&
          c.score >= 0 &&
          c.score <= 1 &&
          Array.isArray(c.flags) &&
          c.flags.every((f) => typeof f === "string"),
        label + " is not a valid TakeSift v2 cut-list entry",
      );
      const srcStartMs = toSecMs(c.start, label);
      const srcEndMs = toSecMs(c.end, label);
      check(srcEndMs > srcStartMs, label + " has an empty or reversed source range");
      const srcDurMs = srcEndMs - srcStartMs;

      let tStartMs, tEndMs;
      if (c.timelineStartMs !== undefined || c.timelineEndMs !== undefined) {
        check(
          Number.isSafeInteger(c.timelineStartMs) &&
            Number.isSafeInteger(c.timelineEndMs) &&
            c.timelineStartMs >= 0 &&
            c.timelineEndMs > c.timelineStartMs &&
            c.timelineEndMs < day,
          label + " has invalid timeline millisecond bounds",
        );
        tStartMs = c.timelineStartMs;
        tEndMs = c.timelineEndMs;
      } else if (c.timelineStart !== undefined && c.timelineEnd !== undefined) {
        tStartMs = toSecMs(c.timelineStart, label);
        tEndMs = toSecMs(c.timelineEnd, label);
        check(tEndMs > tStartMs, label + " has an empty or reversed timeline range");
      } else {
        tStartMs = prevTimelineEnd;
        tEndMs = prevTimelineEnd + srcDurMs;
      }
      check(
        Math.abs(tEndMs - tStartMs - srcDurMs) <= 1,
        label + " timeline duration does not match its source range",
      );
      check(
        i === 0 || tStartMs >= prevTimelineEnd,
        label + " overlaps the previous clip on the output timeline",
      );
      prevTimelineEnd = tEndMs;

      if (!bySource.has(c.sourceId)) bySource.set(c.sourceId, []);
      bySource.get(c.sourceId).push({ start: srcStartMs, end: srcEndMs, label });

      const noteText = typeof c.note === "string" ? c.note.trim() : "";
      const meta = {
        sourceId: c.sourceId.trim(),
        sourceName: typeof c.sourceName === "string" && c.sourceName.trim() ? c.sourceName.trim() : c.sourceId.trim(),
        fileName: typeof c.fileName === "string" ? c.fileName.trim() : "",
        sourceStartMs: srcStartMs,
        sourceEndMs: srcEndMs,
        line: c.line.trim(),
        score: c.score,
        flags: [...c.flags],
        trimmed: Boolean(c.trimmed),
        note: noteText,
        reviewed: Boolean(c.reviewed),
      };

      if (mode === "markers") {
        const parts = [];
        parts.push("[" + meta.sourceName + "]");
        if (meta.trimmed) parts.push("Trimmed");
        if (meta.flags.length) parts.push("Flags: " + meta.flags.join(", "));
        if (noteText) parts.push("Note: " + noteText);
        if (!meta.trimmed && !meta.flags.length && !noteText) continue;
        out.push(cue(tStartMs, tEndMs, parts.join(" · "), i + 1, meta));
      } else {
        out.push(cue(tStartMs, tEndMs, c.text, i + 1, meta));
      }
    }

    for (const [sourceId, ranges] of bySource) {
      ranges.sort((a, b) => a.start - b.start);
      for (let i = 1; i < ranges.length; i++) {
        check(
          ranges[i - 1].end <= ranges[i].start,
          `Source "${sourceId}" has overlapping selected takes (${ranges[i - 1].label} and ${ranges[i].label}). Choose separate takes before exporting.`,
        );
      }
    }

    check(
      out.length > 0,
      mode === "markers"
        ? "This TakeSift v2 cut list has no flags, trims, or notes to export as review markers."
        : "TakeSift v2 cut list is empty",
    );
    return out;
  }
  function fromJSON(obj, clip, options = {}) {
    if (obj?.format === "cuefold/1" && Array.isArray(obj.notes)) {
      return obj.notes.map((n, i) => cue(n.start, n.end, n.text, i + 1));
    }
    if (isCutListV2(obj)) {
      return fromCutListV2(obj, options);
    }
    const choices = clips(obj);
    check(
      choices.length,
      "Expected CueFold JSON, TakeSift v2 cut list, or Review Room feedback with timestamped notes",
    );
    const id = clip || (choices.length === 1 ? choices[0].id : null);
    check(
      choices.some((c) => c.id === id),
      "Select one clip with notes",
    );
    return obj.reviews[id].feedback.notes.map((n, i) => {
      check(
        typeof n.start === "number" && (n.end == null || typeof n.end === "number"),
        "Invalid review timestamp",
      );
      const text = [
        n.observation,
        n.application && "Action: " + n.application,
        n.confidence && "Confidence: " + n.confidence,
      ]
        .filter(Boolean)
        .join(" / ");
      return cue(
        Math.round(n.start * 1000),
        n.end == null || n.start === n.end ? null : Math.round(n.end * 1000),
        text,
        i + 1,
      );
    });
  }
  // TakeSift v1 exports an array of selected takes in script order, in seconds.
  function fromTakes(takes) {
    check(takes.length > 0, "TakeSift cut list is empty");
    const ranges = takes.map((t, i) => {
      const label = "Take " + (i + 1);
      check(
        t &&
          typeof t.line === "string" &&
          t.line.trim() &&
          typeof t.text === "string" &&
          t.text.trim() &&
          !t.text.includes("\0") &&
          typeof t.score === "number" &&
          t.score >= 0 &&
          t.score <= 1 &&
          Array.isArray(t.flags) &&
          t.flags.every((f) => typeof f === "string"),
        label + " is not a TakeSift export entry",
      );
      const start = toSecMs(t.start, label),
        end = toSecMs(t.end, label);
      check(end > start, label + " has an empty or reversed source range");
      return { start, end, text: t.text };
    });
    const sorted = [...ranges].sort((a, b) => a.start - b.start);
    check(
      sorted.every((r, i) => !i || sorted[i - 1].end <= r.start),
      "TakeSift source ranges overlap. Choose separate takes before exporting",
    );
    let cursor = 0;
    return ranges.map((r, i) => {
      const end = cursor + r.end - r.start;
      const note = cue(cursor, end, r.text, i + 1);
      cursor = end;
      return note;
    });
  }
  function fromWebVTT(raw) {
    const blocks = raw.split(/\n[ \t]*\n+/);
    const header = blocks.shift();
    check(/^WEBVTT(?:[ \t].*)?(?:\n|$)/.test(header), "Missing WEBVTT header");
    const notes = [];
    for (let i = 0; i < blocks.length; i++) {
      const block = blocks[i];
      if (!block.trim()) continue;
      const lines = block.split("\n");
      const firstTrimmed = lines[0].trim();
      if (/^(?:NOTE(?:[ \t]|$)|STYLE$|REGION$)/.test(firstTrimmed)) continue;
      let timeLineIdx = 0;
      if (!lines[0].includes("-->")) {
        check(lines.length >= 2 && lines[1].includes("-->"), "Check WebVTT cue " + (i + 1));
        timeLineIdx = 1;
      }
      const timeLine = lines[timeLineIdx].trim();
      const arrowParts = timeLine.split(/[ \t]+-->[ \t]+/);
      check(arrowParts.length === 2, "Check WebVTT timestamp on block " + (i + 1));
      const startStr = arrowParts[0].trim();
      const rightTokens = arrowParts[1].trim().split(/[ \t]+/);
      const endStr = rightTokens[0];
      check(
        !rightTokens.slice(1).some((tok) => tok.includes("-->")),
        "Check WebVTT cue settings on block " + (i + 1),
      );
      const body = lines.slice(timeLineIdx + 1);
      check(
        body.length > 0 && !body.some((l) => l.includes("-->")),
        "Check WebVTT cue text on block " + (i + 1),
      );
      notes.push(cue(vttMs(startStr), vttMs(endStr), body.join("\n"), notes.length + 1));
    }
    return notes;
  }
  function parse(input, clip, options = {}) {
    const raw = stripBom(String(input ?? "")).replace(/\r\n?/g, "\n").trim();
    check(raw, "Add timestamped notes to begin");
    let notes;
    if (raw.startsWith("[")) notes = fromTakes(JSON.parse(raw));
    else if (raw.startsWith("{")) notes = fromJSON(JSON.parse(raw), clip, options);
    else if (/^WEBVTT(?:[ \t\n]|$)/.test(raw)) notes = fromWebVTT(raw);
    else if (/^\d+(?:\.\d+)?\t\d+(?:\.\d+)?\t/.test(raw)) {
      notes = raw.split("\n").map((line, i) => {
        const m = line.match(/^(\d+(?:\.\d+)?)\t(\d+(?:\.\d+)?)\t(.+)$/);
        check(m, "Check Audacity label " + (i + 1));
        const start = Math.round(Number(m[1]) * 1000),
          end = Math.round(Number(m[2]) * 1000);
        return cue(start, Number(m[1]) === Number(m[2]) ? null : end, m[3], i + 1);
      });
    } else if (/^(?:\d+\n)?\d{1,2}:\d{2}:\d{2}[,.]\d{3}\s+-->/.test(raw)) {
      notes = raw.split(/\n[ \t]*\n+/).map((block, i) => {
        const a = block.split("\n");
        if (/^\d+$/.test(a[0])) a.shift();
        const times = a.shift().split(/\s+-->\s+/);
        check(
          times.length === 2 && !a.some((l) => l.includes("-->")),
          "Check SRT block " + (i + 1),
        );
        return cue(ms(times[0]), ms(times[1]), a.join("\n"), i + 1);
      });
    } else {
      notes = [];
      raw.split("\n").forEach((line, i) => {
        if (!line.trim()) return;
        try {
          const m = line.trim().match(/^(\d[\d:.,]*)(?:\s*[-–—]\s*(\d[\d:.,]*))?\s+(.+)$/);
          check(m && !/^[-–—]\s*\d+:|^-->/.test(m[3]), "Use 0:03 Note or 0:03 - 0:05 Note");
          notes.push(cue(ms(m[1]), m[2] ? ms(m[2]) : null, m[3], i + 1));
        } catch (e) {
          throw new Error("Line " + (i + 1) + " · " + e.message);
        }
      });
    }
    check(notes.length > 0, "No notes found");
    return notes.sort((a, b) => a.start - b.start);
  }
  function parseCsvRow(line) {
    const fields = [];
    let current = "";
    let inQuotes = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (inQuotes) {
        if (ch === '"') {
          if (line[i + 1] === '"') {
            current += '"';
            i++;
          } else {
            inQuotes = false;
          }
        } else {
          current += ch;
        }
      } else if (ch === '"') {
        check(current.length === 0, "Unexpected quote in CSV row");
        inQuotes = true;
      } else if (ch === ",") {
        fields.push(current);
        current = "";
      } else {
        current += ch;
      }
    }
    check(!inQuotes, "Unclosed quote in CSV row");
    fields.push(current);
    return fields;
  }
  // Parse kept source segments (LosslessCut CSV export or simple start,end[,name] / start-end lines).
  // Segment order is preserved because editors may intentionally reorder segments on export.
  function parseKeepList(text) {
    const raw = stripBom(String(text ?? "")).replace(/\r\n?/g, "\n").trim();
    check(raw, "Add kept ranges, for example 0:00,0:04 or LosslessCut CSV");
    const lines = raw.split("\n").map((l) => l.trim()).filter(Boolean);
    const ranges = [];
    let cursor = 0;
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      let startStr, endStr, label = "";
      if (line.includes(",")) {
        const cols = parseCsvRow(line);
        if (
          i === 0 &&
          cols.length >= 2 &&
          /^(?:start|in|from)\b/i.test(cols[0].trim()) &&
          /^(?:end|out|to)\b/i.test(cols[1].trim())
        ) {
          continue;
        }
        check(cols.length >= 2, "Keep range " + (i + 1) + " needs start and end columns");
        startStr = cols[0].trim();
        endStr = cols[1].trim();
        label = cols.slice(2).join(",").trim();
      } else if (line.includes("\t")) {
        const cols = line.split("\t");
        check(cols.length >= 2, "Keep range " + (i + 1) + " needs start and end columns");
        startStr = cols[0].trim();
        endStr = cols[1].trim();
        label = cols.slice(2).join(" ").trim();
      } else {
        const m = line.match(/^(\d[\d:.,]*)\s*[-–—]\s*(\d[\d:.,]*)(?:\s+(.+))?$/);
        check(m, "Keep range " + (i + 1) + " should look like 0:00,0:04 or 0:00 - 0:04 Label");
        startStr = m[1];
        endStr = m[2];
        label = (m[3] || "").trim();
      }
      const start = flexibleMs(startStr);
      const end = flexibleMs(endStr);
      check(end > start, "Keep range " + (i + 1) + " has an empty or reversed range");
      const duration = end - start;
      check(cursor + duration < day, "Kept timeline reaches 24 hours");
      ranges.push({
        start,
        end,
        outStart: cursor,
        outEnd: cursor + duration,
        label: label || "Segment " + (ranges.length + 1),
      });
      cursor += duration;
    }
    check(ranges.length > 0, "No kept ranges found");
    return ranges;
  }
  // Project notes/subtitles onto a joined timeline built from kept source segments.
  // Wholly removed range cues are recorded in `dropped`.
  // Boundary-crossing cues and removed points are always flagged in `review` unless allowTrimmed is true.
  function retimeByKeepList(notes, keepRanges, options = {}) {
    check(Array.isArray(keepRanges) && keepRanges.length > 0, "Add at least one kept range");
    const allowTrimmed = Boolean(options.allowTrimmed);
    const segments = [];
    let cursor = 0;
    for (let i = 0; i < keepRanges.length; i++) {
      const r = keepRanges[i];
      check(
        r &&
          Number.isSafeInteger(r.start) &&
          Number.isSafeInteger(r.end) &&
          r.start >= 0 &&
          r.end > r.start &&
          r.end < day,
        "Invalid keep range " + (i + 1),
      );
      const dur = r.end - r.start;
      check(cursor + dur < day, "Kept timeline reaches 24 hours");
      segments.push({
        start: r.start,
        end: r.end,
        outStart: cursor,
        outEnd: cursor + dur,
        label: r.label || "Segment " + (i + 1),
        index: i + 1,
      });
      cursor += dur;
    }
    const ready = [];
    const review = [];
    const dropped = [];
    for (const n of notes) {
      if (n.end === null) {
        let matched = false;
        for (const seg of segments) {
          if (n.start >= seg.start && n.start < seg.end) {
            matched = true;
            ready.push(cue(seg.outStart + (n.start - seg.start), null, n.text, n.source, n.meta));
          }
        }
        if (!matched) {
          review.push({ ...n, reason: "removed" });
        }
        continue;
      }
      let fullyMatched = false;
      let anyOverlap = false;
      const clippedMatches = [];
      for (const seg of segments) {
        const os = Math.max(n.start, seg.start);
        const oe = Math.min(n.end, seg.end);
        if (oe <= os) continue;
        anyOverlap = true;
        const outStart = seg.outStart + (os - seg.start);
        const outEnd = seg.outStart + (oe - seg.start);
        const isWhole = os === n.start && oe === n.end;
        if (isWhole) {
          fullyMatched = true;
          ready.push(cue(outStart, outEnd, n.text, n.source, n.meta));
        } else {
          clippedMatches.push({
            outStart,
            outEnd,
            segStart: os,
            segEnd: oe,
            segLabel: seg.label,
          });
        }
      }
      if (!anyOverlap) {
        dropped.push({ ...n, reason: "dropped" });
      } else if (clippedMatches.length) {
        if (allowTrimmed) {
          for (const m of clippedMatches) {
            const extra = n.meta
              ? { ...n.meta, clippedFromCut: true }
              : { clippedFromCut: true, segment: m.segLabel };
            ready.push(cue(m.outStart, m.outEnd, n.text, n.source, extra));
          }
        } else if (!fullyMatched) {
          const first = clippedMatches[0];
          review.push({
            ...n,
            reason: "clipped",
            suggestedStart: first.outStart,
            suggestedEnd: first.outEnd,
            clippedSegments: clippedMatches.length,
          });
        } else {
          review.push({
            ...n,
            reason: "clipped",
            clippedSegments: clippedMatches.length,
          });
        }
      }
    }
    ready.sort((a, b) => a.start - b.start || (a.end ?? a.start) - (b.end ?? b.start));
    return { ready, review, dropped, plan: [], keepRanges: segments };
  }
  function parseEdits(text) {
    check(text.trim(), "Add an edit, for example 0:05 +2");
    return text
      .trim()
      .split(/\r?\n/)
      .map((line, i) => {
        const m = line.trim().match(/^(\S+)\s+([+-]\d+(?:\.\d{1,3})?)$/);
        check(
          m && Number(m[2]),
          "Edit " + (i + 1) + " needs a time and signed seconds, e.g. 0:05 -2",
        );
        return { at: ms(m[1]), delta: Math.round(Number(m[2]) * 1000) };
      });
  }
  // Edits are expressed on the original cut. Endpoints are exclusive.
  function retimeMany(notes, edits) {
    const plan = [];
    let offset = 0;
    for (const { at, delta } of [...edits].sort((a, b) => a.at - b.at)) {
      check(
        Number.isSafeInteger(at) &&
          at >= 0 &&
          at < day &&
          Number.isSafeInteger(delta) &&
          Math.abs(delta) < day,
        "Invalid edit time or length",
      );
      if (!delta) continue;
      const prev = plan.at(-1);
      check(
        !prev || (prev.at !== at && prev.after <= at),
        "Edits overlap at " + clock(at) + ". Use distinct original times.",
      );
      const after = at + Math.max(0, -delta),
        revised = at + offset;
      check(after < day && revised + Math.max(0, delta) < day, "Edit reaches 24 hours");
      offset += delta;
      plan.push({ at, after, revised, delta, offset });
    }
    const ready = [],
      review = [];
    for (const n of notes) {
      // First edit strictly after the start. Only its immediate neighbors can affect eligibility.
      let lo = 0,
        hi = plan.length;
      while (lo < hi) {
        const mid = Math.floor((lo + hi) / 2);
        if (plan[mid].at <= n.start) lo = mid + 1;
        else hi = mid;
      }
      const before = plan[lo - 1],
        next = plan[lo],
        shift = before?.offset ?? 0;
      if ((before && before.after > n.start) || (next && n.end !== null && n.end > next.at))
        review.push({ ...n });
      else
        ready.push(
          cue(n.start + shift, n.end === null ? null : n.end + shift, n.text, n.source, n.meta),
        );
    }
    return { ready, review, plan };
  }
  function retime(notes, at, delta) {
    const { ready, review } = retimeMany(notes, [{ at, delta }]);
    return { ready, review };
  }
  // Count visual grapheme clusters when Intl.Segmenter is available so combining marks
  // (e.g. Devanagari matras/halants) and emoji ZWJ sequences are not overcounted.
  const graphemeSegmenter =
    typeof Intl !== "undefined" && typeof Intl.Segmenter === "function"
      ? new Intl.Segmenter(undefined, { granularity: "grapheme" })
      : null;
  function visualLength(text) {
    if (!text) return 0;
    if (!graphemeSegmenter) return [...text].length;
    let count = 0;
    for (const _ of graphemeSegmenter.segment(text)) count++;
    return count;
  }
  // Model-free subtitle & cue readability diagnostics. Never blocks export.
  function inspect(notes, options = {}) {
    const maxCps = options.maxCps ?? 20;
    const maxLineLength = options.maxLineLength ?? 42;
    const maxLines = options.maxLines ?? 2;
    const minDurationMs = options.minDurationMs ?? 700;
    const maxDurationMs = options.maxDurationMs ?? 7000;
    const sorted = [...notes].sort((a, b) => a.start - b.start);
    const warnings = [];
    let overlapCount = 0;
    let peakCps = 0;
    let peakLineLength = 0;
    let prevTimed = null;
    for (const n of sorted) {
      const lines = n.text.replace(/\r\n?/g, "\n").split("\n");
      if (lines.length > maxLines) {
        warnings.push({
          source: n.source,
          kind: "too_many_lines",
          value: lines.length,
          message: `Cue ${n.source}: ${lines.length} lines (recommended max ${maxLines}).`,
        });
      }
      for (const line of lines) {
        const len = visualLength(line);
        if (len > peakLineLength) peakLineLength = len;
        if (len > maxLineLength) {
          warnings.push({
            source: n.source,
            kind: "long_line",
            value: len,
            message: `Cue ${n.source}: line length ${len} chars (recommended max ${maxLineLength}).`,
          });
        }
      }
      if (n.end !== null) {
        const durMs = n.end - n.start;
        const charCount = visualLength(lines.join(""));
        const cps = charCount / (durMs / 1000);
        if (cps > peakCps) peakCps = cps;
        if (durMs < minDurationMs) {
          warnings.push({
            source: n.source,
            kind: "short_duration",
            value: durMs,
            message: `Cue ${n.source}: duration ${(durMs / 1000).toFixed(2)}s (below ${(minDurationMs / 1000).toFixed(2)}s).`,
          });
        } else if (durMs > maxDurationMs) {
          warnings.push({
            source: n.source,
            kind: "long_duration",
            value: durMs,
            message: `Cue ${n.source}: duration ${(durMs / 1000).toFixed(2)}s (above ${(maxDurationMs / 1000).toFixed(2)}s).`,
          });
        }
        if (cps > maxCps) {
          warnings.push({
            source: n.source,
            kind: "high_cps",
            value: Number(cps.toFixed(1)),
            message: `Cue ${n.source}: ${cps.toFixed(1)} chars/s (recommended max ${maxCps}).`,
          });
        }
        if (prevTimed && prevTimed.end > n.start) {
          overlapCount++;
          warnings.push({
            source: n.source,
            kind: "overlap",
            value: prevTimed.end - n.start,
            message: `Cue ${n.source}: overlaps cue ${prevTimed.source} by ${((prevTimed.end - n.start) / 1000).toFixed(3)}s.`,
          });
        }
        if (!prevTimed || n.end > prevTimed.end) prevTimed = n;
      }
    }
    return {
      warnings,
      summary: {
        total: notes.length,
        warningCount: warnings.length,
        overlapCount,
        maxCps: Number(peakCps.toFixed(1)),
        maxLineLength: peakLineLength,
      },
    };
  }
  function tc(f, fps) {
    const s = Math.floor(f / fps);
    check(s < 86400, "Timecode reaches 24 hours");
    return [Math.floor(s / 3600), Math.floor(s / 60) % 60, s % 60, f % fps].map(pad).join(":");
  }
  function edl(notes, fps, origin) {
    check([24, 25, 30, 50, 60].includes(fps), "Choose a supported integer frame rate");
    check([0, 1].includes(origin), "Start hour must be 0 or 1");
    check(notes.length <= 999, "EDL supports up to 999 notes per export");
    const frame = (t) => Math.round((t * fps) / 1000) + origin * 3600 * fps;
    const seen = new Set();
    let out = "TITLE: CueFold\r\nFCM: NON-DROP FRAME\r\n\r\n";
    notes.forEach((n, i) => {
      const a = frame(n.start),
        b = n.end === null ? a + 1 : Math.max(a + 1, frame(n.end));
      check(!seen.has(a), "Two markers land at " + tc(a, fps) + ". Combine them or use JSON.");
      seen.add(a);
      tc(b, fps);
      const time = tc(a, fps) + " " + tc(a + 1, fps);
      const text = n.text.replace(/\|/g, "/").replace(/\s+/g, " ");
      out +=
        String(i + 1).padStart(3, "0") + "  001      V     C        " + time + " " + time + "\r\n";
      out +=
        text +
        " |C:ResolveColor" +
        (n.end === null ? "Blue" : "Yellow") +
        " |M:Note " +
        (i + 1) +
        " |D:" +
        (b - a) +
        "\r\n\r\n";
    });
    return out;
  }
  function render(notes, format, fps = 24, origin = 1) {
    check(notes.length, "No ready notes to export");
    if (format === "edl") return edl(notes, fps, origin);
    if (format === "json")
      return (
        JSON.stringify(
          {
            format: "cuefold/1",
            notes: notes.map(({ start, end, text }) => ({ start, end, text })),
          },
          null,
          2,
        ) + "\n"
      );
    if (format === "labels")
      return (
        notes
          .map((n) =>
            [
              (n.start / 1000).toFixed(3),
              ((n.end ?? n.start) / 1000).toFixed(3),
              n.text.replace(/\s+/g, " "),
            ].join("\t"),
          )
          .join("\n") + "\n"
      );
    if (format === "vtt")
      return (
        "WEBVTT\n\n" +
        notes
          .map((n, i) => {
            const end = n.end ?? Math.min(n.start + 2000, day - 1);
            check(end > n.start, "Point at end of day has no subtitle duration");
            const body = n.text
              .replace(/\r\n?/g, "\n")
              .replace(/\n[ \t]*\n+/g, "\n")
              .trim();
            check(!body.includes("-->"), "WebVTT cue text cannot contain -->");
            return [i + 1, clock(n.start) + " --> " + clock(end), body].join("\n");
          })
          .join("\n\n") +
        "\n"
      );
    if (format === "srt")
      return notes
        .map((n, i) => {
          const end = n.end ?? Math.min(n.start + 2000, day - 1);
          check(end > n.start, "Point at end of day has no subtitle duration");
          return [
            i + 1,
            clock(n.start).replace(".", ",") + " --> " + clock(end).replace(".", ","),
            n.text
              .replace(/\r\n?/g, "\n")
              .replace(/\n[ \t]*\n+/g, "\n")
              .replace(/\n/g, "\r\n"),
            "",
          ].join("\r\n");
        })
        .join("\r\n");
    throw new Error("Unknown output format");
  }
  const api = {
    VERSION,
    ms,
    clock,
    parse,
    parseKeepList,
    retime,
    retimeMany,
    retimeByKeepList,
    parseEdits,
    inspect,
    render,
    clips,
    cutListInfo,
  };
  if (typeof module !== "undefined") module.exports = api;
  else root.CueFold = api;
})(globalThis);
