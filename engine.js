"use strict";
const TakeSift = (() => {
  function seconds(s) {
    const a = s.replace(",", ".").split(":").map(Number);
    if (a.at(-1) >= 60 || a.at(-2) >= 60) throw Error("Invalid timestamp " + s);
    return a.reduce((x, y) => 60 * x + y, 0);
  }
  function parse(s) {
    const blocks = s
      .replace(/^\uFEFF/, "")
      .replace(/\r\n?/g, "\n")
      .trim()
      .split(/\n[ \t]*\n+/);
    const cues = [];
    for (const block of blocks) {
      if (
        /^(WEBVTT|NOTE|STYLE|REGION)(\s|$)/.test(block) &&
        !block.includes("-->")
      )
        continue;
      const lines = block.split("\n");
      if (!lines[0].includes("-->")) lines.shift();
      const m = (lines.shift() || "")
        .trim()
        .match(
          /^((?:\d+:)?\d\d:\d\d[.,]\d{3})\s+-->\s+((?:\d+:)?\d\d:\d\d[.,]\d{3})(?:\s+.*)?$/,
        );
      if (!m)
        throw Error("Check the timing line near cue " + (cues.length + 1));
      const start = seconds(m[1]),
        end = seconds(m[2]),
        text = lines
          .join(" ")
          .replace(/<[^>]+>/g, "")
          .trim();
      if (
        !text ||
        !Number.isFinite(end) ||
        end <= start ||
        start < (cues.at(-1)?.start ?? 0)
      )
        throw Error("Empty or out-of-order cue " + (cues.length + 1));
      cues.push({ start, end, text });
    }
    if (!cues.length) throw Error("Add an SRT or WebVTT transcript.");
    return cues;
  }
  const tokens = (s) =>
    s
      .toLowerCase()
      .normalize("NFKC")
      .replace(/’/g, "'")
      .match(/[+-]?\d+(?:[.,]\d+)*%?|[\p{L}\p{M}]+(?:'[\p{L}]+)*/gu) || [];
  function compare(a, b) {
    const row = new Uint16Array(b.length + 1);
    for (const x of a) {
      let prev = 0;
      for (let j = 1; j <= b.length; j++) {
        const old = row[j];
        row[j] = x === b[j - 1] ? prev + 1 : Math.max(row[j], row[j - 1]);
        prev = old;
      }
    }
    const score = (2 * row[b.length]) / (a.length + b.length);
    const flags = [];
    function changed(re) {
      return (
        a.filter((t) => re.test(t)).join(" ") !==
        b.filter((t) => re.test(t)).join(" ")
      );
    }
    if (changed(/\d/)) flags.push("Number changed");
    if (
      changed(
        /^(?:not|cannot|never|no|without|neither|stop|stops|stopped|ceased|.*n't)$/,
      )
    )
      flags.push("Negation or stop word changed");
    if (score < 1 && !flags.length) flags.push("Wording differs");
    return { score, flags };
  }
  const overlaps = (a, b) => a.start < b.end && b.start < a.end;
  function rank(script, cues) {
    const lines = script
      .split(/\r?\n/)
      .map((x) => x.trim())
      .filter(Boolean);
    if (!lines.length) throw Error("Enter one script line per section.");
    if (lines.length > 150 || cues.length > 3000)
      throw Error("Split into batches of up to 150 lines and 3,000 cues.");
    const windows = [],
      index = new Map();
    for (let i = 0; i < cues.length; i++) {
      let text = "",
        end = 0;
      for (let j = i; j < Math.min(i + 4, cues.length); j++) {
        const c = cues[j];
        if (j > i && c.start - end > 1.5) break;
        text = (text + " " + c.text).trim();
        end = Math.max(end, c.end);
        const words = tokens(text);
        if (words.length > 100) break;
        const id = windows.length;
        windows.push({ start: cues[i].start, end, text, words });
        for (const token of new Set(words)) {
          if (!index.has(token)) index.set(token, []);
          index.get(token).push(id);
        }
      }
    }
    return lines.map((line) => {
      const a = tokens(line);
      if (!a.length || a.length > 100)
        throw Error("Use 1–100 words per line. Check: " + line.slice(0, 45));
      const hits = new Map();
      for (const t of new Set(a))
        for (const id of index.get(t) || [])
          hits.set(id, (hits.get(id) || 0) + 1);
      const ranked = [...hits]
        .map(([id, n]) => ({
          id,
          weight: n / (a.length + windows[id].words.length),
        }))
        .sort((x, y) => y.weight - x.weight)
        .slice(0, 160)
        .map(({ id }) => {
          const { words, ...w } = windows[id];
          return { ...w, ...compare(a, words) };
        })
        .filter((w) => w.score >= 0.45)
        .sort((a, b) => b.score - a.score || a.start - b.start);
      const takes = [];
      for (const t of ranked) {
        if (takes.every((o) => !overlaps(t, o))) takes.push(t);
        if (takes.length === 8) break;
      }
      return { line, takes };
    });
  }
  function plan(rows, picks) {
    const chosen = rows.map((r, i) => {
      const take = r.takes[picks[i]];
      if (!take) throw Error("Choose a take for line " + (i + 1));
      return { line: r.line, ...take };
    });
    if (chosen.some((t, i) => chosen.slice(0, i).some((u) => overlaps(t, u))))
      throw Error("Selected takes overlap. Choose separate source ranges.");
    return chosen;
  }
  function concat(chosen) {
    return (
      "ffconcat version 1.0\n" +
      chosen
        .map(
          (t) =>
            "file source.mp4\ninpoint " +
            t.start.toFixed(3) +
            "\noutpoint " +
            t.end.toFixed(3) +
            "\n",
        )
        .join("")
    );
  }
  const SESSION_LIMIT = 16000000;
  function restoreSession(data) {
    if (!data || typeof data !== "object" || Array.isArray(data) ||
        Object.keys(data).some(k => !["format", "version", "script", "captions", "reviewing", "picks", "current"].includes(k)) ||
        data.format !== "TakeSift session" || data.version !== 1 ||
        typeof data.script !== "string" || typeof data.captions !== "string" ||
        data.script.length > 200000 || data.captions.length > 2000000 ||
        typeof data.reviewing !== "boolean" || !Array.isArray(data.picks) ||
        !Number.isInteger(data.current) || data.current < 0)
      throw Error("Invalid or unsupported TakeSift session.");
    const rows = data.reviewing ? rank(data.script, parse(data.captions)) : [];
    if (data.picks.length !== rows.length ||
        (rows.length ? data.current >= rows.length : data.current !== 0))
      throw Error("Invalid session position or picks.");
    const chosen = [];
    data.picks.forEach((p, i) => {
      if (p === null) return;
      if (!Number.isInteger(p) || p < 0 || !rows[i].takes[p])
        throw Error("Invalid pick for line " + (i + 1));
      const t = rows[i].takes[p];
      if (chosen.some(u => overlaps(t, u))) throw Error("Session picks overlap.");
      chosen.push(t);
    });
    return { script: data.script, captions: data.captions, rows,
      picks: data.picks.slice(), current: data.current };
  }
  function session(script, captions, rows, picks, current) {
    const data = { format: "TakeSift session", version: 1, script, captions,
      reviewing: rows.length > 0, picks: picks.slice(), current };
    restoreSession(data);
    return data;
  }
  return { parse, rank, plan, concat, tokens, compare, overlaps, session, restoreSession, SESSION_LIMIT };
})();
if (typeof module !== "undefined") module.exports = TakeSift;
