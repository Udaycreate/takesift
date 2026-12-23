// Times inside the core are integer milliseconds. Only EDL output uses frames.
(function (root) {
  "use strict";
  const day = 86400000;
  const pad = (n) => String(n).padStart(2, "0");
  function check(test, message) {
    if (!test) throw new Error(message);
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
  function cue(start, end, text, source) {
    check(Number.isSafeInteger(start) && start >= 0 && start < day, "Invalid start");
    check(
      end === null || (Number.isSafeInteger(end) && end > start && end < day),
      "End must follow start and be below 24 hours",
    );
    check(
      typeof text === "string" && text.trim() && !text.includes("\0"),
      "Missing or invalid note",
    );
    return { start, end, text: text.trim(), source };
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
  function fromJSON(obj, clip) {
    if (obj?.format === "cuefold/1" && Array.isArray(obj.notes)) {
      return obj.notes.map((n, i) => cue(n.start, n.end, n.text, i + 1));
    }
    const choices = clips(obj);
    check(choices.length, "Expected CueFold JSON or Review Room feedback with timestamped notes");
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
  // TakeSift exports an array of selected takes in script order, in seconds.
  function fromTakes(takes) {
    check(takes.length > 0, "TakeSift cut list is empty");
    const ranges = takes.map((t, i) => {
      const label = "Take " + (i + 1);
      check(t && typeof t.line === "string" && t.line.trim() &&
        typeof t.text === "string" && t.text.trim() && !t.text.includes("\0") &&
        typeof t.score === "number" && t.score >= 0 && t.score <= 1 &&
        Array.isArray(t.flags) && t.flags.every((f) => typeof f === "string"),
        label + " is not a TakeSift export entry");
      const toMs = (v) => {
        check(typeof v === "number" && Number.isFinite(v) && v >= 0 && v < day / 1000 &&
          Math.abs(v * 1000 - Math.round(v * 1000)) < 0.00001,
          label + " needs source times in seconds with millisecond precision, below 24 hours");
        return Math.round(v * 1000);
      };
      const start = toMs(t.start), end = toMs(t.end);
      check(end > start, label + " has an empty or reversed source range");
      return { start, end, text: t.text };
    });
    const sorted = [...ranges].sort((a, b) => a.start - b.start);
    check(sorted.every((r, i) => !i || sorted[i - 1].end <= r.start),
      "TakeSift source ranges overlap. Choose separate takes before exporting");
    let cursor = 0;
    return ranges.map((r, i) => {
      const end = cursor + r.end - r.start;
      const note = cue(cursor, end, r.text, i + 1);
      cursor = end;
      return note;
    });
  }
  function parse(input, clip) {
    const raw = input.replace(/\r\n?/g, "\n").trim();
    check(raw, "Add timestamped notes to begin");
    let notes;
    if (raw.startsWith("[")) notes = fromTakes(JSON.parse(raw));
    else if (raw.startsWith("{")) notes = fromJSON(JSON.parse(raw), clip);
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
        ready.push(cue(n.start + shift, n.end === null ? null : n.end + shift, n.text, n.source));
    }
    return { ready, review, plan };
  }
  function retime(notes, at, delta) {
    const { ready, review } = retimeMany(notes, [{ at, delta }]);
    return { ready, review };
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
  const api = { ms, clock, parse, retime, retimeMany, parseEdits, render, clips };
  if (typeof module !== "undefined") module.exports = api;
  else root.CueFold = api;
})(globalThis);
