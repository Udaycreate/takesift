"use strict";
const TakeSift = (() => {
  const VERSION = "0.3.2";
  const SESSION_LIMIT = 16000000;
  const MAX_SCRIPT_CHARS = 200000;
  const MAX_CAPTIONS_CHARS = 2000000;
  const MAX_LINES = 150;
  const MAX_CUES_PER_SOURCE = 3000;
  const MAX_SOURCES = 40;
  const MAX_TOKENS = 100;

  // Comparison-only normalization map for common Hindi / Hinglish terms.
  // Original script and caption text are never mutated.
  const HINGLISH_MAP = {
    "है": "hai", "हैं": "hai", "हूँ": "hu", "हूं": "hu",
    "नहीं": "nahi", "नही": "nahi", "ना": "na", "मत": "mat",
    "बिना": "bina", "कभी": "kabhi",
    "और": "aur", "एक": "ek", "यह": "yeh", "ये": "yeh", "वह": "woh", "वो": "woh",
    "आप": "aap", "हम": "hum", "मैं": "main", "मेरा": "mera", "तुम": "tum",
    "भी": "bhi", "ही": "hi", "तो": "toh", "कि": "ki", "की": "ki", "का": "ka", "के": "ke",
    "को": "ko", "से": "se", "में": "mein", "पर": "par", "तक": "tak",
    "अब": "ab", "जब": "jab", "तब": "tab", "क्या": "kya", "क्यों": "kyon", "कैसे": "kaise",
    "कब": "kab", "कहाँ": "kahan", "कहा": "kahan",
    "बहुत": "bahut", "ज्यादा": "jyada", "ज़्यादा": "jyada", "कम": "kam",
    "अच्छा": "accha", "ठीक": "theek", "सही": "sahi", "गलत": "galat",
    "जरूरत": "jarurat", "ज़रूरत": "jarurat", "जरूरी": "jaruri", "ज़रूरी": "jaruri",
    "सकता": "sakta", "सकते": "sakte", "सकती": "sakti",
    "करना": "karna", "करते": "karte", "करता": "karta", "करती": "karti",
    "होता": "hota", "होते": "hote", "होती": "hoti",
    "लोग": "log", "लोगों": "logon", "समय": "samay", "बात": "baat",
    "सोचिए": "sochiye", "सोचिये": "sochiye", "मतलब": "matlab",
    "nahin": "nahi", "nhi": "nahi", "nae": "nahi",
    "hain": "hai", "he": "hai", "ye": "yeh", "wo": "woh", "b": "bhi",
    "zarurat": "jarurat", "jaroorat": "jarurat", "zaroori": "jaruri",
    "zyada": "jyada", "jada": "jyada", "achha": "accha", "thik": "theek",
    "kya": "kya", "kyu": "kyon", "kyun": "kyon", "mein": "mein", "me": "mein",
    "sochie": "sochiye", "socho": "socho",
  };

  const NEGATION_RE =
    /^(?:not|cannot|never|no|none|nothing|neither|nor|without|stop|stops|stopped|ceased|.*n't|नहीं|नही|मत|बिना|nahi|nahin|mat|bina)$/;

  const FILLER_SET = new Set([
    "um", "uh", "er", "ah", "hmm", "hm", "umm", "uhh", "erm",
    "हम्म", "अं", "उम",
  ]);

  const MULTI_FILLERS = ["you know", "i mean", "sort of", "kind of"];

  const SPELLED_NUMBERS = {
    zero: "0", one: "1", two: "2", three: "3", four: "4", five: "5",
    six: "6", seven: "7", eight: "8", nine: "9", ten: "10",
    eleven: "11", twelve: "12", thirteen: "13", fourteen: "14", fifteen: "15",
    sixteen: "16", seventeen: "17", eighteen: "18", nineteen: "19", twenty: "20",
    thirty: "30", forty: "40", fifty: "50", sixty: "60", seventy: "70",
    eighty: "80", ninety: "90", hundred: "100", thousand: "1000",
    शून्य: "0", एक: "1", दो: "2", तीन: "3", चार: "4", पांच: "5", पाँच: "5",
    छह: "6", सात: "7", आठ: "8", नौ: "9", दस: "10", बारह: "12", बीस: "20",
  };

  const SUPPORTED_FPS = {
    "23.976": { num: 24000, den: 1001, frameDuration: "1001/24000s", label: "23.976 fps" },
    "24": { num: 24, den: 1, frameDuration: "1/24s", label: "24 fps" },
    "25": { num: 25, den: 1, frameDuration: "1/25s", label: "25 fps" },
    "29.97": { num: 30000, den: 1001, frameDuration: "1001/30000s", label: "29.97 fps" },
    "30": { num: 30, den: 1, frameDuration: "1/30s", label: "30 fps" },
    "50": { num: 50, den: 1, frameDuration: "1/50s", label: "50 fps" },
    "60": { num: 60, den: 1, frameDuration: "1/60s", label: "60 fps" },
  };

  const roundMs = (sec) => Math.round(sec * 1000);
  const clampSec = (sec) => Math.round(sec * 1000) / 1000;

  function seconds(s) {
    const a = String(s).replace(",", ".").split(":").map(Number);
    if (a.some((n) => !Number.isFinite(n) || n < 0))
      throw Error("Invalid timestamp " + s);
    if (a.at(-1) >= 60 || a.at(-2) >= 60)
      throw Error("Invalid timestamp " + s);
    return a.reduce((x, y) => 60 * x + y, 0);
  }

  function formatSrtTime(sec) {
    const ms = Math.max(0, roundMs(sec));
    const h = Math.floor(ms / 3600000);
    const m = Math.floor((ms % 3600000) / 60000);
    const s = Math.floor((ms % 60000) / 1000);
    const f = ms % 1000;
    return (
      String(h).padStart(2, "0") + ":" +
      String(m).padStart(2, "0") + ":" +
      String(s).padStart(2, "0") + "," +
      String(f).padStart(3, "0")
    );
  }

  function parse(s) {
    if (typeof s !== "string") throw Error("Add an SRT or WebVTT transcript.");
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
    String(s ?? "")
      .toLowerCase()
      .normalize("NFKC")
      .replace(/[\u2018\u2019]/g, "'")
      .match(/[+-]?\d+(?:[.,]\d+)*%?|[\p{L}\p{M}]+(?:'[\p{L}]+)*/gu) || [];

  function normalizeForCompare(token, useHinglish = true) {
    if (!useHinglish) return token;
    if (token === "&") return "and";
    return HINGLISH_MAP[token] || token;
  }

  function compareTokens(rawTokens, useHinglish = true) {
    return rawTokens.map((t) => normalizeForCompare(t, useHinglish));
  }

  function splitScript(script) {
    return String(script ?? "")
      .split(/\r?\n/)
      .map((x) => x.trim())
      .filter(Boolean);
  }

  function candidateId(sourceId, start, end) {
    return `${sourceId}_${String(roundMs(start)).padStart(9, "0")}_${String(roundMs(end)).padStart(9, "0")}`;
  }

  function sanitizeId(raw, fallback = "src_1") {
    const cleaned = String(raw ?? "")
      .trim()
      .replace(/[^a-zA-Z0-9_-]+/g, "_")
      .replace(/^_+|_+$/g, "")
      .slice(0, 48);
    return cleaned || fallback;
  }

  function safeBasename(name, fallback = "source.mp4") {
    const base = String(name ?? "")
      .replace(/[\\/]+/g, "/")
      .split("/")
      .pop()
      .trim()
      .replace(/[\0\r\n"']/g, "");
    return base || fallback;
  }

  function stemOf(filename) {
    return safeBasename(filename, "")
      .replace(/\.[^.]+$/, "")
      .toLowerCase()
      .replace(/[_\s-]+/g, "-")
      .replace(/^-+|-+$/g, "");
  }

  // Safe batch pairing for media and caption files against existing sources.
  // Fails closed on duplicate source stems, duplicate batch stems, or target collisions
  // so users explicitly resolve ambiguity instead of getting silent wrong-source links.
  function planBatchPairing(files, sources, kind = "media") {
    if (kind !== "media" && kind !== "captions") {
      throw Error("Pairing kind must be 'media' or 'captions'.");
    }
    const list = Array.isArray(files) ? files : [];
    const srcList = Array.isArray(sources) ? sources : [];

    const hasFlag = (s, type) =>
      type === "media"
        ? (typeof s.hasMedia === "boolean" ? s.hasMedia : Boolean(s.url))
        : (typeof s.hasCaptions === "boolean" ? s.hasCaptions : Boolean(s.captions && String(s.captions).trim()));

    const eligible = srcList
      .filter((s) => s && typeof s === "object" && !hasFlag(s, kind))
      .map((s) => ({
        sourceId: s.id,
        name: s.name || s.id,
        fileName: safeBasename(s.fileName || "", ""),
        captionName: safeBasename(s.captionName || "", ""),
        fileStem: s.fileName ? stemOf(s.fileName) : "",
        captionStem: s.captionName ? stemOf(s.captionName) : "",
        duration: Number.isFinite(s.duration) && s.duration > 0 ? s.duration : null,
        cueCount: Number.isInteger(s.cueCount) ? s.cueCount : 0,
      }));

    const stemCounts = new Map();
    const preparedFiles = list.map((f, fileIndex) => {
      const rawName = typeof f === "string" ? f : (f && typeof f.name === "string" ? f.name : "");
      const fileName = safeBasename(rawName, "file");
      const exactBase = fileName.toLowerCase();
      const stem = stemOf(fileName);
      if (stem) stemCounts.set(stem, (stemCounts.get(stem) || 0) + 1);
      return { fileIndex, fileName, exactBase, stem };
    });

    function matchCandidates(pf) {
      if (!pf.stem) return [];
      const matches = [];
      for (const s of eligible) {
        let matchType = null;
        if (kind === "media") {
          if (s.fileName && s.fileName.toLowerCase() === pf.exactBase) matchType = "exact_filename";
          else if (s.fileStem && s.fileStem === pf.stem) matchType = "filename_stem";
          else if (s.captionStem && s.captionStem === pf.stem) matchType = "caption_stem";
        } else {
          if (s.captionName && s.captionName.toLowerCase() === pf.exactBase) matchType = "exact_filename";
          else if (s.captionStem && s.captionStem === pf.stem) matchType = "caption_stem";
          else if (s.fileStem && s.fileStem === pf.stem) matchType = "filename_stem";
        }
        if (matchType) {
          matches.push({
            sourceId: s.sourceId,
            name: s.name,
            fileName: s.fileName,
            captionName: s.captionName,
            duration: s.duration,
            cueCount: s.cueCount,
            matchType,
          });
        }
      }
      return matches;
    }

    const paired = [];
    const unmatched = [];
    const ambiguous = [];

    for (const pf of preparedFiles) {
      const candidates = matchCandidates(pf);
      if (!candidates.length) {
        unmatched.push({ fileIndex: pf.fileIndex, fileName: pf.fileName, stem: pf.stem });
        continue;
      }
      const batchCollides = pf.stem && (stemCounts.get(pf.stem) || 0) > 1;
      if (batchCollides) {
        ambiguous.push({
          fileIndex: pf.fileIndex,
          fileName: pf.fileName,
          stem: pf.stem,
          reason: "duplicate_batch_stem",
          candidates,
        });
      } else if (candidates.length > 1) {
        ambiguous.push({
          fileIndex: pf.fileIndex,
          fileName: pf.fileName,
          stem: pf.stem,
          reason: "duplicate_source_stem",
          candidates,
        });
      } else {
        paired.push({
          fileIndex: pf.fileIndex,
          fileName: pf.fileName,
          stem: pf.stem,
          sourceId: candidates[0].sourceId,
          matchType: candidates[0].matchType,
          candidate: candidates[0],
        });
      }
    }

    // Fail closed if two files with different stems target the same source
    // (for example, a source whose fileName and captionName have different stems).
    const targetCounts = new Map();
    for (const p of paired) {
      targetCounts.set(p.sourceId, (targetCounts.get(p.sourceId) || 0) + 1);
    }
    const finalPaired = [];
    for (const p of paired) {
      if ((targetCounts.get(p.sourceId) || 0) > 1) {
        ambiguous.push({
          fileIndex: p.fileIndex,
          fileName: p.fileName,
          stem: p.stem,
          reason: "source_collision",
          candidates: [p.candidate],
        });
      } else {
        const { candidate, ...clean } = p;
        finalPaired.push(clean);
      }
    }

    return { paired: finalPaired, unmatched, ambiguous };
  }

  function checkDurationMismatch(expectedDuration, actualDuration, options = {}) {
    const toleranceSec = options.toleranceSec ?? 0.5;
    if (
      !Number.isFinite(expectedDuration) || expectedDuration <= 0 ||
      !Number.isFinite(actualDuration) || actualDuration <= 0
    ) {
      return null;
    }
    const diff = actualDuration - expectedDuration;
    if (Math.abs(diff) <= toleranceSec) return null;
    return {
      expected: clampSec(expectedDuration),
      actual: clampSec(actualDuration),
      diff: clampSec(diff),
    };
  }

  function detectFillers(rawTokens) {
    const found = [];
    for (const t of rawTokens) {
      if (FILLER_SET.has(t) && !found.includes(t)) found.push(t);
    }
    const joined = rawTokens.join(" ");
    for (const phrase of MULTI_FILLERS) {
      if (new RegExp(`(?:^| )${phrase}(?: |$)`).test(joined)) found.push(phrase);
    }
    return found;
  }

  function detectRepeatedPhrase(normTokens) {
    for (let size = 5; size >= 2; size--) {
      const seen = new Map();
      for (let i = 0; i <= normTokens.length - size; i++) {
        const phrase = normTokens.slice(i, i + size).join(" ");
        if (seen.has(phrase)) {
          const gap = i - seen.get(phrase);
          if (gap >= size && gap <= size + 8) return phrase;
        }
        seen.set(phrase, i);
      }
    }
    return null;
  }

  function alignWords(scriptTokens, spokenTokens, useHinglish = true) {
    const aNorm = compareTokens(scriptTokens, useHinglish);
    const bNorm = compareTokens(spokenTokens, useHinglish);
    const n = aNorm.length, m = bNorm.length;
    const dp = Array.from({ length: n + 1 }, () => new Uint16Array(m + 1));
    const step = Array.from({ length: n + 1 }, () => new Uint8Array(m + 1));
    // step codes: 1=match, 2=changed, 3=missing, 4=extra
    for (let i = 1; i <= n; i++) {
      dp[i][0] = i;
      step[i][0] = 3;
    }
    for (let j = 1; j <= m; j++) {
      dp[0][j] = j;
      step[0][j] = 4;
    }
    for (let i = 1; i <= n; i++) {
      for (let j = 1; j <= m; j++) {
        const eq = aNorm[i - 1] === bNorm[j - 1];
        const subCost = dp[i - 1][j - 1] + (eq ? 0 : 1);
        const delCost = dp[i - 1][j] + 1;
        const insCost = dp[i][j - 1] + 1;
        if (subCost <= delCost && subCost <= insCost) {
          dp[i][j] = subCost;
          step[i][j] = eq ? 1 : 2;
        } else if (delCost <= insCost) {
          dp[i][j] = delCost;
          step[i][j] = 3;
        } else {
          dp[i][j] = insCost;
          step[i][j] = 4;
        }
      }
    }
    const diff = [], missing = [], extra = [], changed = [];
    let i = n, j = m, matched = 0;
    while (i > 0 || j > 0) {
      const s = step[i][j];
      if (s === 1) {
        matched++;
        diff.push({ kind: "match", script: scriptTokens[i - 1], spoken: spokenTokens[j - 1] });
        i--; j--;
      } else if (s === 2) {
        changed.push({ script: scriptTokens[i - 1], spoken: spokenTokens[j - 1] });
        diff.push({ kind: "changed", script: scriptTokens[i - 1], spoken: spokenTokens[j - 1] });
        i--; j--;
      } else if (s === 3) {
        missing.push(scriptTokens[i - 1]);
        diff.push({ kind: "missing", script: scriptTokens[i - 1] });
        i--;
      } else {
        extra.push(spokenTokens[j - 1]);
        diff.push({ kind: "extra", spoken: spokenTokens[j - 1] });
        j--;
      }
    }
    diff.reverse();
    missing.reverse();
    extra.reverse();
    changed.reverse();
    const editCount = dp[n][m];
    return {
      diff,
      missing,
      extra,
      changed,
      editCount,
      matchedCount: matched,
      coverage: n ? matched / n : 0,
      editScore: n ? Math.max(0, 1 - editCount / n) : 0,
    };
  }

  function numberSignature(list) {
    return list
      .filter((t) => /\d/.test(t) || Object.prototype.hasOwnProperty.call(SPELLED_NUMBERS, t))
      .map((t) => (Object.prototype.hasOwnProperty.call(SPELLED_NUMBERS, t) ? SPELLED_NUMBERS[t] : t))
      .join(" ");
  }

  function hasDigitChange(a, b) {
    return a.filter((t) => /\d/.test(t)).join(" ") !== b.filter((t) => /\d/.test(t)).join(" ");
  }

  function hasSpelledNumberChange(a, b) {
    const sig = (list) =>
      [...new Set(
        list
          .filter((t) => /\d/.test(t) || Object.prototype.hasOwnProperty.call(SPELLED_NUMBERS, t))
          .map((t) => (Object.prototype.hasOwnProperty.call(SPELLED_NUMBERS, t) ? SPELLED_NUMBERS[t] : t)),
      )].sort().join(" ");
    return sig(a) !== sig(b);
  }

  function lcsScore(aNorm, bNorm) {
    const row = new Uint16Array(bNorm.length + 1);
    for (const x of aNorm) {
      let prev = 0;
      for (let j = 1; j <= bNorm.length; j++) {
        const old = row[j];
        row[j] = x === bNorm[j - 1] ? prev + 1 : Math.max(row[j], row[j - 1]);
        prev = old;
      }
    }
    return aNorm.length + bNorm.length
      ? (2 * row[bNorm.length]) / (aNorm.length + bNorm.length)
      : 0;
  }

  function compare(a, b, options = {}) {
    const useHinglish = options.hinglish !== false;
    const aNorm = compareTokens(a, useHinglish);
    const bNorm = compareTokens(b, useHinglish);
    const score = lcsScore(aNorm, bNorm);
    const flags = [];
    const digitChanged = hasDigitChange(a, b);
    const spelledChanged = !digitChanged && hasSpelledNumberChange(a, b);
    if (digitChanged) flags.push("Number changed");
    else if (spelledChanged) flags.push("Spelled number changed");
    if (aNorm.filter((t) => NEGATION_RE.test(t)).join(" ") !== bNorm.filter((t) => NEGATION_RE.test(t)).join(" "))
      flags.push("Negation or stop word changed");
    const alignment = alignWords(a, b, useHinglish);
    const fillers = detectFillers(b);
    const scriptFillers = new Set(detectFillers(a));
    const extraFillers = fillers.filter((f) => !scriptFillers.has(f));
    const repeatedPhrase = detectRepeatedPhrase(bNorm);
    const scriptRepeat = detectRepeatedPhrase(aNorm);
    const suspiciousRepeat = repeatedPhrase && repeatedPhrase !== scriptRepeat ? repeatedPhrase : null;

    if (suspiciousRepeat) flags.push("Repeated phrase / possible false start");
    if (extraFillers.length) flags.push("Filler words: " + extraFillers.join(", "));
    if (alignment.coverage < 0.75) flags.push("Partial reading");
    if (score < 1 && !flags.length) flags.push("Wording differs");

    const explanations = [];
    if (alignment.editCount === 0) {
      explanations.push("All script tokens match transcript order. Still listen to confirm delivery and rule out rehearsal.");
    } else {
      if (digitChanged || spelledChanged) explanations.push("Numeric value differs from script.");
      if (flags.some((f) => f.startsWith("Negation"))) explanations.push("Negation or stop word differs — may invert meaning.");
      if (suspiciousRepeat) explanations.push(`Phrase "${suspiciousRepeat}" repeats inside this take.`);
      if (extraFillers.length) explanations.push("Contains filler words not in the script.");
      if (alignment.missing.length) explanations.push(`Missing: ${alignment.missing.slice(0, 6).join(", ")}${alignment.missing.length > 6 ? "…" : ""}`);
      if (alignment.extra.length) explanations.push(`Extra: ${alignment.extra.slice(0, 6).join(", ")}${alignment.extra.length > 6 ? "…" : ""}`);
      if (alignment.changed.length) explanations.push(`Changed: ${alignment.changed.slice(0, 4).map((c) => `${c.script}→${c.spoken}`).join(", ")}${alignment.changed.length > 4 ? "…" : ""}`);
    }

    const critical = digitChanged || spelledChanged || flags.some((f) => f.startsWith("Negation")) || !!suspiciousRepeat;
    const status = alignment.editCount === 0
      ? "exact_transcript_match"
      : critical
        ? "critical_review"
        : "needs_review";

    return {
      score,
      flags,
      editScore: alignment.editScore,
      coverage: alignment.coverage,
      editCount: alignment.editCount,
      diff: alignment.diff,
      missing: alignment.missing,
      extra: alignment.extra,
      changed: alignment.changed,
      fillers: extraFillers,
      repeatedPhrase: suspiciousRepeat,
      status,
      explanations,
    };
  }

  // When both items carry a sourceId, overlap applies only within the same source.
  // Without sourceId (v0.2.0 single-source mode), overlap compares timestamps directly.
  const overlaps = (a, b) => {
    if (a.sourceId != null && b.sourceId != null && a.sourceId !== b.sourceId) return false;
    return a.start < b.end && b.start < a.end;
  };

  const overlapsTime = (a, b) => a.start < b.end && b.start < a.end;

  function buildWindows(cues, options = {}) {
    const maxJoin = options.maxJoin ?? 4;
    const maxGap = options.maxGap ?? 1.5;
    const useHinglish = options.hinglish !== false;
    const windows = [];
    const index = new Map();
    for (let i = 0; i < cues.length; i++) {
      let text = "";
      let end = 0;
      for (let j = i; j < Math.min(i + maxJoin, cues.length); j++) {
        const c = cues[j];
        if (j > i && c.start - end > maxGap) break;
        text = (text + " " + c.text).trim();
        end = Math.max(end, c.end);
        const words = tokens(text);
        if (words.length > MAX_TOKENS) break;
        const normSet = new Set(compareTokens(words, useHinglish));
        const id = windows.length;
        windows.push({
          start: cues[i].start,
          end,
          text,
          words,
          normWords: compareTokens(words, useHinglish),
          cueCount: j - i + 1,
        });
        for (const token of normSet) {
          if (!index.has(token)) index.set(token, []);
          index.get(token).push(id);
        }
      }
    }
    return { windows, index };
  }

  // Preserved v0.2.0 single-source ranker.
  function rank(script, cues) {
    const lines = splitScript(script);
    if (!lines.length) throw Error("Enter one script line per section.");
    if (lines.length > MAX_LINES || cues.length > MAX_CUES_PER_SOURCE)
      throw Error("Split into batches of up to 150 lines and 3,000 cues.");
    const { windows, index } = buildWindows(cues, { hinglish: true });
    return lines.map((line) => {
      const a = tokens(line);
      if (!a.length || a.length > MAX_TOKENS)
        throw Error("Use 1–100 words per line. Check: " + line.slice(0, 45));
      const aNorm = compareTokens(a, true);
      const hits = new Map();
      for (const t of new Set(aNorm))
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
          const { words, normWords, cueCount, ...w } = windows[id];
          const c = compare(a, words, { hinglish: true });
          return { ...w, score: c.score, flags: c.flags };
        })
        .filter((w) => w.score >= 0.45)
        .sort((x, y) => y.score - x.score || x.start - y.start);
      const takes = [];
      for (const t of ranked) {
        if (takes.every((o) => !overlapsTime(t, o))) takes.push(t);
        if (takes.length === 8) break;
      }
      return { line, takes };
    });
  }

  // v0.3.0 multi-source candidate ranker.
  function rankMulti(script, sources, options = {}) {
    const lines = splitScript(script);
    if (!lines.length) throw Error("Enter one script line per section.");
    if (lines.length > MAX_LINES)
      throw Error("Split into batches of up to 150 script sections.");
    if (!Array.isArray(sources) || !sources.length)
      throw Error("Add at least one recording with a transcript.");
    if (sources.length > MAX_SOURCES)
      throw Error("Use up to 40 recordings per project.");

    const minScore = options.minScore ?? 0.45;
    const maxPerSource = options.maxPerSource ?? 8;
    const maxTakes = options.maxTakes ?? 16;
    const useHinglish = options.hinglish !== false;

    const prepared = [];
    const seenIds = new Set();
    for (let sIdx = 0; sIdx < sources.length; sIdx++) {
      const src = sources[sIdx];
      if (!src || typeof src !== "object") throw Error("Invalid source entry.");
      const id = sanitizeId(src.id, "src_" + (sIdx + 1));
      if (seenIds.has(id)) throw Error("Duplicate source ID: " + id);
      seenIds.add(id);
      if (src.enabled === false) continue;
      let cues = null;
      if (Array.isArray(src.cues) && src.cues.length) {
        cues = src.cues;
      } else if (typeof src.captions === "string" && src.captions.trim()) {
        cues = parse(src.captions);
      } else {
        continue;
      }
      if (cues.length > MAX_CUES_PER_SOURCE)
        throw Error(`Source "${src.name || id}" has more than 3,000 cues.`);
      const { windows, index } = buildWindows(cues, { hinglish: useHinglish });
      prepared.push({
        id,
        name: String(src.name || src.fileName || id).trim(),
        fileName: safeBasename(src.fileName || src.name || id + ".mp4", id + ".mp4"),
        duration: Number.isFinite(src.duration) && src.duration > 0 ? src.duration : null,
        cues,
        windows,
        index,
      });
    }
    if (!prepared.length)
      throw Error("Attach or paste timed captions for at least one enabled recording.");

    return lines.map((line, lineIndex) => {
      const a = tokens(line);
      if (!a.length || a.length > MAX_TOKENS)
        throw Error("Use 1–100 words per line. Check: " + line.slice(0, 45));
      const aNorm = compareTokens(a, useHinglish);
      const aSet = new Set(aNorm);

      const takes = [];
      for (const src of prepared) {
        const hits = new Map();
        for (const t of aSet) {
          for (const wid of src.index.get(t) || [])
            hits.set(wid, (hits.get(wid) || 0) + 1);
        }
        const rankedForSource = [...hits]
          .map(([wid, n]) => ({
            wid,
            weight: n / (a.length + src.windows[wid].words.length),
          }))
          .sort((x, y) => y.weight - x.weight)
          .slice(0, 160)
          .map(({ wid }) => {
            const win = src.windows[wid];
            return { win, score: lcsScore(aNorm, win.normWords) };
          })
          .filter((w) => w.score >= minScore)
          .sort((x, y) => y.score - x.score || x.win.start - y.win.start);

        let kept = 0;
        for (const { win } of rankedForSource) {
          if (takes.filter((o) => o.sourceId === src.id).every((o) => !overlapsTime(win, o))) {
            const cmp = compare(a, win.words, { hinglish: useHinglish });
            takes.push({
              candidateId: candidateId(src.id, win.start, win.end),
              sourceId: src.id,
              sourceName: src.name,
              fileName: src.fileName,
              start: win.start,
              end: win.end,
              duration: clampSec(win.end - win.start),
              text: win.text,
              cueCount: win.cueCount,
              ...cmp,
            });
            kept++;
          }
          if (kept === maxPerSource) break;
        }
      }

      takes.sort((x, y) => {
        if (Math.abs(y.score - x.score) > 0.0001) return y.score - x.score;
        if (x.editCount !== y.editCount) return x.editCount - y.editCount;
        const srcCmp = x.sourceId.localeCompare(y.sourceId);
        return srcCmp !== 0 ? srcCmp : x.start - y.start;
      });
      const finalTakes = takes.slice(0, maxTakes);

      // Mark score ties so creators notice identical/rehearsal candidates.
      const scoreBuckets = new Map();
      for (const t of finalTakes) {
        const key = Math.round(t.score * 1000);
        scoreBuckets.set(key, (scoreBuckets.get(key) || 0) + 1);
      }
      for (const t of finalTakes) {
        const key = Math.round(t.score * 1000);
        t.tied = (scoreBuckets.get(key) || 0) > 1;
      }

      const sourceCount = new Set(finalTakes.map((t) => t.sourceId)).size;
      const hasExact = finalTakes.some((t) => t.status === "exact_transcript_match");
      const hasTie = finalTakes.filter((t) => t.status === "exact_transcript_match").length > 1;
      const lineWarnings = [];
      if (!finalTakes.length) lineWarnings.push("No matching take found");
      else if (hasTie) lineWarnings.push("Multiple exact transcript matches — choose preferred performance");
      else if (!hasExact) lineWarnings.push("No exact transcript match — review differences");

      return {
        index: lineIndex,
        line,
        takes: finalTakes,
        sourceCount,
        missing: finalTakes.length === 0,
        warnings: lineWarnings,
      };
    });
  }

  // Preserved v0.2.0 single-source planner.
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

  // Resolve a v2 pick object (with optional custom in/out bounds & notes) against a row.
  function resolveSelection(row, sel) {
    if (sel == null) return null;
    let take = null;
    if (typeof sel === "number" && Number.isInteger(sel)) {
      take = row.takes[sel] || null;
      if (!take) return null;
      return {
        take,
        takeIndex: sel,
        sourceId: take.sourceId,
        start: take.start,
        end: take.end,
        originalStart: take.start,
        originalEnd: take.end,
        trimmed: false,
        note: "",
        reviewed: false,
      };
    }
    if (typeof sel !== "object") return null;
    const idx = row.takes.findIndex(
      (t) =>
        t.sourceId === sel.sourceId &&
        Math.abs(t.start - sel.start) < 0.001 &&
        Math.abs(t.end - sel.end) < 0.001,
    );
    if (idx < 0) return null;
    take = row.takes[idx];
    const effStart = Number.isFinite(sel.trimStart) ? clampSec(sel.trimStart) : take.start;
    const effEnd = Number.isFinite(sel.trimEnd) ? clampSec(sel.trimEnd) : take.end;
    if (!(effStart >= 0 && effEnd > effStart))
      throw Error("Invalid trimmed range for \"" + row.line.slice(0, 40) + "\".");
    return {
      take,
      takeIndex: idx,
      sourceId: take.sourceId,
      start: effStart,
      end: effEnd,
      originalStart: take.start,
      originalEnd: take.end,
      trimmed: Math.abs(effStart - take.start) >= 0.001 || Math.abs(effEnd - take.end) >= 0.001,
      note: typeof sel.note === "string" ? sel.note : "",
      reviewed: Boolean(sel.reviewed),
    };
  }

  function planMulti(rows, selections, sources = [], options = {}) {
    const allowPartial = Boolean(options.allowPartial);
    const sourceMap = new Map(sources.map((s) => [sanitizeId(s.id, ""), s]));
    const clips = [];
    let cursorMs = 0;

    for (let i = 0; i < rows.length; i++) {
      const row = rows[i];
      const sel = selections[i];
      if (sel == null) {
        if (allowPartial) continue;
        throw Error("Choose a take for section " + (i + 1) + ".");
      }
      const resolved = resolveSelection(row, sel);
      if (!resolved) {
        if (allowPartial) continue;
        throw Error("Invalid selection for section " + (i + 1) + ".");
      }
      const srcMeta = sourceMap.get(resolved.sourceId);
      if (srcMeta && Number.isFinite(srcMeta.duration) && srcMeta.duration > 0) {
        if (resolved.end > srcMeta.duration + 0.05) {
          throw Error(
            `Section ${i + 1} ends at ${resolved.end.toFixed(3)}s, beyond ${srcMeta.name || srcMeta.id} (${srcMeta.duration.toFixed(3)}s).`,
          );
        }
      }
      const startMs = roundMs(resolved.start);
      const endMs = roundMs(resolved.end);
      const durMs = endMs - startMs;
      if (durMs <= 0) throw Error("Section " + (i + 1) + " has an empty or reversed range.");

      const clip = {
        order: clips.length + 1,
        sectionIndex: i,
        line: row.line,
        candidateId: resolved.take.candidateId || candidateId(resolved.sourceId || "src_1", resolved.start, resolved.end),
        sourceId: resolved.sourceId || "src_1",
        sourceName: resolved.take.sourceName || srcMeta?.name || resolved.sourceId || "Source 1",
        fileName: safeBasename(srcMeta?.fileName || resolved.take.fileName, (resolved.sourceId || "source") + ".mp4"),
        start: startMs / 1000,
        end: endMs / 1000,
        originalStart: resolved.originalStart,
        originalEnd: resolved.originalEnd,
        duration: durMs / 1000,
        durationMs: durMs,
        timelineStart: cursorMs / 1000,
        timelineEnd: (cursorMs + durMs) / 1000,
        timelineStartMs: cursorMs,
        timelineEndMs: cursorMs + durMs,
        text: resolved.take.text,
        score: resolved.take.score,
        flags: Array.isArray(resolved.take.flags) ? resolved.take.flags.slice() : [],
        status: resolved.take.status || "needs_review",
        trimmed: resolved.trimmed,
        note: resolved.note,
        reviewed: resolved.reviewed,
      };

      const conflict = clips.find(
        (prev) => prev.sourceId === clip.sourceId && prev.start < clip.end && clip.start < prev.end,
      );
      if (conflict) {
        throw Error(
          `Sections ${conflict.sectionIndex + 1} and ${clip.sectionIndex + 1} overlap inside ${clip.sourceName}. Adjust bounds or choose another take.`,
        );
      }

      clips.push(clip);
      cursorMs += durMs;
    }
    return clips;
  }

  // Preserved v0.2.0 single-source ffconcat.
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

  function exportCutListV2(clips, sources = []) {
    if (!clips.length) throw Error("No selected clips to export.");
    const usedIds = new Set(clips.map((c) => c.sourceId));
    const sourceRecords = sources
      .filter((s) => usedIds.has(s.id))
      .map((s) => ({
        id: s.id,
        name: s.name || s.id,
        fileName: safeBasename(s.fileName, s.id + ".mp4"),
        duration: Number.isFinite(s.duration) && s.duration > 0 ? clampSec(s.duration) : null,
      }));
    const totalDurationMs = clips.reduce((s, c) => s + c.durationMs, 0);
    return {
      format: "takesift/cut-list",
      version: 2,
      generator: "TakeSift " + VERSION,
      totalDurationMs,
      totalDuration: totalDurationMs / 1000,
      sources: sourceRecords,
      clips: clips.map((c) => ({
        order: c.order,
        sectionIndex: c.sectionIndex,
        line: c.line,
        candidateId: c.candidateId,
        sourceId: c.sourceId,
        sourceName: c.sourceName,
        fileName: c.fileName,
        start: c.start,
        end: c.end,
        duration: c.duration,
        timelineStart: c.timelineStart,
        timelineEnd: c.timelineEnd,
        timelineStartMs: c.timelineStartMs,
        timelineEndMs: c.timelineEndMs,
        text: c.text,
        score: Number(c.score.toFixed(4)),
        flags: c.flags,
        status: c.status,
        trimmed: c.trimmed,
        note: c.note,
        reviewed: c.reviewed,
      })),
    };
  }

  // CueFold native cuefold/1 JSON using timeline-relative integer milliseconds.
  // Safe for multi-recording cuts even when clips share identical source timestamps.
  function exportCueFold(clips) {
    if (!clips.length) throw Error("No selected clips to export.");
    return {
      format: "cuefold/1",
      notes: clips.map((c) => ({
        start: c.timelineStartMs,
        end: c.timelineEndMs,
        text: c.text.trim(),
      })),
    };
  }

  function exportSRT(clips) {
    if (!clips.length) throw Error("No selected clips to export.");
    return (
      clips
        .map((c, i) =>
          [
            String(i + 1),
            formatSrtTime(c.timelineStart) + " --> " + formatSrtTime(c.timelineEnd),
            c.text.replace(/\r\n?/g, "\n").trim(),
            "",
          ].join("\r\n"),
        )
        .join("\r\n")
    );
  }

  function escapeFFconcatPath(fileName) {
    return safeBasename(fileName, "source.mp4").replace(/'/g, "'\\''");
  }

  // Detect distinct selected sources that resolve to identical or case-only colliding basenames.
  // Repeated picks from the same sourceId and unused duplicate sources are never flagged.
  function findExportFilenameCollisions(clips, sources = []) {
    if (!Array.isArray(clips) || !clips.length) return [];
    const sourceMap = new Map(
      (Array.isArray(sources) ? sources : [])
        .filter((s) => s && typeof s === "object" && s.id)
        .map((s) => [s.id, s]),
    );
    const seenSources = new Map();
    for (const c of clips) {
      if (!c || typeof c !== "object") continue;
      const sourceId = c.sourceId || "src_1";
      if (seenSources.has(sourceId)) continue;
      const srcMeta = sourceMap.get(sourceId);
      const fileName = safeBasename(c.fileName || srcMeta?.fileName, sourceId + ".mp4");
      seenSources.set(sourceId, {
        sourceId,
        sourceName: c.sourceName || srcMeta?.name || sourceId,
        fileName,
      });
    }
    const byKey = new Map();
    for (const entry of seenSources.values()) {
      const key = entry.fileName.toLowerCase();
      if (!byKey.has(key)) byKey.set(key, []);
      byKey.get(key).push(entry);
    }
    const collisions = [];
    for (const [key, group] of byKey) {
      if (group.length < 2) continue;
      const fileNames = [...new Set(group.map((g) => g.fileName))];
      collisions.push({
        key,
        caseOnly: fileNames.length > 1,
        fileNames,
        sources: group,
      });
    }
    return collisions;
  }

  function formatExportCollisionMessage(collisions, formatLabel = "this format") {
    const hasCaseOnly = collisions.some((c) => c.caseOnly);
    const details = collisions
      .map((c) => c.sources.map((s) => `${s.sourceName} (${s.sourceId}: "${s.fileName}")`).join(", "))
      .join(" | ");
    const kind = hasCaseOnly
      ? "case-only or identical filename collision"
      : "identical filename collision";
    const note = hasCaseOnly ? " (collides on case-insensitive filesystems)" : "";
    return `Cannot export ${formatLabel}: ${kind} across distinct selected sources — ${details}${note}. Rename and attach uniquely named recording files under 01 / SOURCES, select takes from non-colliding sources, or export Cut list v2 JSON, CueFold JSON, or SRT.`;
  }

  function assertNoExportFilenameCollisions(clips, formatLabel, sources = []) {
    const collisions = findExportFilenameCollisions(clips, sources);
    if (!collisions.length) return;
    const err = Error(formatExportCollisionMessage(collisions, formatLabel));
    err.code = "EXPORT_FILENAME_COLLISION";
    err.collisions = collisions;
    throw err;
  }

  function exportFFconcat(clips, sources = []) {
    if (!clips.length) throw Error("No selected clips to export.");
    assertNoExportFilenameCollisions(clips, "FFconcat", sources);
    const uniqueSources = new Set(clips.map((c) => c.sourceId));
    return (
      "ffconcat version 1.0\n" +
      clips
        .map((c) => {
          const fname = uniqueSources.size === 1 && !c.fileName ? "source.mp4" : c.fileName;
          return (
            `file '${escapeFFconcatPath(fname)}'\n` +
            `inpoint ${c.start.toFixed(3)}\n` +
            `outpoint ${c.end.toFixed(3)}\n`
          );
        })
        .join("")
    );
  }

  function exportFFmpegScript(clips, options = {}) {
    if (!clips.length) throw Error("No selected clips to export.");
    assertNoExportFilenameCollisions(clips, "FFmpeg script", options.sources || []);
    const width = options.width ?? 1920;
    const height = options.height ?? 1080;
    const fps = options.fps ?? 30;
    const sampleRate = options.sampleRate ?? 48000;
    const output = safeBasename(options.output || "rough-cut.mp4", "rough-cut.mp4");

    const sourceOrder = [];
    const indexBySource = new Map();
    for (const c of clips) {
      if (!indexBySource.has(c.sourceId)) {
        indexBySource.set(c.sourceId, sourceOrder.length);
        sourceOrder.push({ id: c.sourceId, fileName: safeBasename(c.fileName, c.sourceId + ".mp4") });
      }
    }

    const inputs = sourceOrder.map((s) => `-i "${s.fileName.replace(/"/g, '\\"')}"`).join(" ");
    const chains = [];
    const concatPairs = [];
    clips.forEach((c, i) => {
      const sIdx = indexBySource.get(c.sourceId);
      const st = c.start.toFixed(3);
      const en = c.end.toFixed(3);
      chains.push(
        `[${sIdx}:v]trim=start=${st}:end=${en},setpts=PTS-STARTPTS,fps=${fps},scale=${width}:${height}:force_original_aspect_ratio=decrease,pad=${width}:${height}:(ow-iw)/2:(oh-ih)/2,format=yuv420p[v${i}]`,
      );
      chains.push(
        `[${sIdx}:a]atrim=start=${st}:end=${en},asetpts=PTS-STARTPTS,aresample=${sampleRate},aformat=sample_fmts=fltp:channel_layouts=stereo[a${i}]`,
      );
      concatPairs.push(`[v${i}][a${i}]`);
    });
    const filter = `${chains.join("; ")}; ${concatPairs.join("")}concat=n=${clips.length}:v=1:a=1[outv][outa]`;
    return [
      "# TakeSift v0.3.2 — Multi-source FFmpeg rough-cut command",
      "# Run in the folder containing your source recordings.",
      "# Keeps originals untouched. Adjust width, height, and fps if needed.",
      `ffmpeg -y ${inputs} -filter_complex "${filter}" -map "[outv]" -map "[outa]" -c:v libx264 -preset medium -crf 18 -c:a aac -b:a 192k -movflags +faststart "${output}"`,
    ].join("\n");
  }

  function xmlEscape(s) {
    return String(s ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&apos;");
  }

  function rationalTime(frames, fpsInfo) {
    if (frames === 0) return "0s";
    const num = frames * fpsInfo.den;
    const den = fpsInfo.num;
    const gcd = (a, b) => (b === 0 ? a : gcd(b, a % b));
    const g = gcd(Math.abs(num), den);
    return `${num / g}/${den / g}s`;
  }

  // FCPXML 1.9 timeline export for DaVinci Resolve / Final Cut Pro.
  // Live-tested in DaVinci Resolve 21.2.0.6 (free, Windows) at 30 fps:
  // - <media-rep kind="original-media"> auto-imports & links clips when given an absolute mediaDir URI;
  //   with basename-only URIs (browser default), import media into the Media Pool or relink by filename.
  // - Clip cuts and linked V1+A1 ranges match frame-for-frame.
  // - Resolve 21.2 did not surface <marker> elements nested inside <asset-clip> in Timeline Markers;
  //   use CueFold's --review-markers --format edl for timeline review markers.
  function formatMediaUri(fileName, mediaDir) {
    const encodedName = encodeURIComponent(fileName);
    if (!mediaDir || !String(mediaDir).trim()) return `file:///${encodedName}`;
    const raw = String(mediaDir).trim();
    if (/^file:\/\//i.test(raw)) {
      return raw.replace(/\/+$/, "") + "/" + encodedName;
    }
    const normalized = raw.replace(/\\/g, "/").replace(/\/+$/, "");
    const encodedDir = normalized
      .split("/")
      .map((part, idx) => (idx === 0 && /^[a-zA-Z]:$/.test(part) ? part : encodeURIComponent(part)))
      .join("/");
    return encodedDir.startsWith("/") ? `file://${encodedDir}/${encodedName}` : `file:///${encodedDir}/${encodedName}`;
  }

  function exportFCPXML(clips, sources = [], options = {}) {
    if (!clips.length) throw Error("No selected clips to export.");
    assertNoExportFilenameCollisions(clips, "FCPXML", sources);
    const fpsKey = String(options.fps || "30");
    const fpsInfo = SUPPORTED_FPS[fpsKey];
    if (!fpsInfo) throw Error("Unsupported frame rate: " + fpsKey);
    const width = Number.isInteger(options.width) ? options.width : 1920;
    const height = Number.isInteger(options.height) ? options.height : 1080;
    const projectName = String(options.projectName || "TakeSift Rough Cut").trim() || "TakeSift Rough Cut";

    const toFrames = (sec) => Math.max(0, Math.round((sec * fpsInfo.num) / fpsInfo.den));

    const sourceMap = new Map(sources.map((s) => [s.id, s]));
    const uniqueSources = [];
    const seen = new Set();
    for (const c of clips) {
      if (seen.has(c.sourceId)) continue;
      seen.add(c.sourceId);
      const meta = sourceMap.get(c.sourceId);
      const maxEnd = Math.max(...clips.filter((x) => x.sourceId === c.sourceId).map((x) => x.end));
      const assetDurSec = meta?.duration && meta.duration >= maxEnd ? meta.duration : maxEnd + 1;
      uniqueSources.push({
        refId: "r" + (uniqueSources.length + 2),
        id: c.sourceId,
        name: c.sourceName || c.fileName,
        fileName: safeBasename(c.fileName, c.sourceId + ".mp4"),
        durFrames: toFrames(assetDurSec),
      });
    }
    const refBySource = new Map(uniqueSources.map((s) => [s.id, s.refId]));

    let cursorFrames = 0;
    const spineItems = clips.map((c) => {
      const startFrames = toFrames(c.start);
      const endFrames = toFrames(c.end);
      const durFrames = Math.max(1, endFrames - startFrames);
      const offsetStr = rationalTime(cursorFrames, fpsInfo);
      const startStr = rationalTime(startFrames, fpsInfo);
      const durStr = rationalTime(durFrames, fpsInfo);
      cursorFrames += durFrames;
      const markers = c.flags.length
        ? `\n                <marker start="${startStr}" duration="${rationalTime(1, fpsInfo)}" value="${xmlEscape("Review: " + c.flags.join("; "))}"/>`
        : "";
      const noteEl = c.note
        ? `\n                <note>${xmlEscape(c.note)}</note>`
        : "";
      return `              <asset-clip name="${xmlEscape("S" + (c.sectionIndex + 1) + " - " + c.sourceName)}" ref="${refBySource.get(c.sourceId)}" offset="${offsetStr}" start="${startStr}" duration="${durStr}" format="r1">${markers}${noteEl}\n              </asset-clip>`;
    });

    const totalDurStr = rationalTime(cursorFrames, fpsInfo);
    const assetsXml = uniqueSources
      .map(
        (s) =>
          `    <asset id="${s.refId}" name="${xmlEscape(s.name)}" start="0s" duration="${rationalTime(s.durFrames, fpsInfo)}" hasVideo="1" hasAudio="1" format="r1">\n      <media-rep kind="original-media" src="${xmlEscape(formatMediaUri(s.fileName, options.mediaDir))}"/>\n    </asset>`,
      )
      .join("\n");

    return [
      '<?xml version="1.0" encoding="UTF-8"?>',
      "<!DOCTYPE fcpxml>",
      '<fcpxml version="1.9">',
      "  <resources>",
      `    <format id="r1" name="FFVideoFormat${height}p${fpsKey}" frameDuration="${fpsInfo.frameDuration}" width="${width}" height="${height}"/>`,
      assetsXml,
      "  </resources>",
      '  <library location="">',
      `    <event name="${xmlEscape(projectName)}">`,
      `      <project name="${xmlEscape(projectName)}">`,
      `        <sequence format="r1" duration="${totalDurStr}" tcStart="0s" tcFormat="NDF">`,
      "          <spine>",
      spineItems.join("\n"),
      "          </spine>",
      "        </sequence>",
      "      </project>",
      "    </event>",
      "  </library>",
      "</fcpxml>",
      "",
    ].join("\n");
  }

  function restoreSessionV1(data) {
    if (
      !data || typeof data !== "object" || Array.isArray(data) ||
      Object.keys(data).some((k) => !["format", "version", "script", "captions", "reviewing", "picks", "current"].includes(k)) ||
      data.format !== "TakeSift session" || data.version !== 1 ||
      typeof data.script !== "string" || typeof data.captions !== "string" ||
      data.script.length > MAX_SCRIPT_CHARS || data.captions.length > MAX_CAPTIONS_CHARS ||
      typeof data.reviewing !== "boolean" || !Array.isArray(data.picks) ||
      !Number.isInteger(data.current) || data.current < 0
    )
      throw Error("Invalid or unsupported TakeSift session.");
    const rows = data.reviewing ? rank(data.script, parse(data.captions)) : [];
    if (
      data.picks.length !== rows.length ||
      (rows.length ? data.current >= rows.length : data.current !== 0)
    )
      throw Error("Invalid session position or picks.");
    const chosen = [];
    data.picks.forEach((p, i) => {
      if (p === null) return;
      if (!Number.isInteger(p) || p < 0 || !rows[i].takes[p])
        throw Error("Invalid pick for line " + (i + 1));
      const t = rows[i].takes[p];
      if (chosen.some((u) => overlapsTime(t, u))) throw Error("Session picks overlap.");
      chosen.push(t);
    });
    return {
      script: data.script,
      captions: data.captions,
      rows,
      picks: data.picks.slice(),
      current: data.current,
    };
  }

  function restoreSessionV2(data) {
    const allowedTop = ["format", "version", "script", "sources", "reviewing", "picks", "current", "ui"];
    if (
      !data || typeof data !== "object" || Array.isArray(data) ||
      Object.keys(data).some((k) => !allowedTop.includes(k)) ||
      data.format !== "TakeSift session" || data.version !== 2 ||
      typeof data.script !== "string" || data.script.length > MAX_SCRIPT_CHARS ||
      !Array.isArray(data.sources) || data.sources.length > MAX_SOURCES ||
      typeof data.reviewing !== "boolean" || !Array.isArray(data.picks) ||
      !Number.isInteger(data.current) || data.current < 0
    )
      throw Error("Invalid or unsupported TakeSift v2 session.");

    const allowedSourceKeys = ["id", "name", "fileName", "captionName", "duration", "captions", "enabled"];
    const seenIds = new Set();
    const sources = data.sources.map((s, idx) => {
      if (
        !s || typeof s !== "object" || Array.isArray(s) ||
        Object.keys(s).some((k) => !allowedSourceKeys.includes(k))
      )
        throw Error("Invalid source metadata in session.");
      if (typeof s.id !== "string" || !s.id.trim() || seenIds.has(s.id))
        throw Error("Invalid or duplicate source ID in session.");
      seenIds.add(s.id);
      if (s.captions !== undefined && (typeof s.captions !== "string" || s.captions.length > MAX_CAPTIONS_CHARS))
        throw Error("Invalid captions in source " + s.id);
      if (s.duration != null && (typeof s.duration !== "number" || !Number.isFinite(s.duration) || s.duration <= 0))
        throw Error("Invalid duration in source " + s.id);
      return {
        id: s.id,
        name: typeof s.name === "string" && s.name.trim() ? s.name.trim() : "Source " + (idx + 1),
        fileName: typeof s.fileName === "string" ? safeBasename(s.fileName, s.id + ".mp4") : s.id + ".mp4",
        captionName: typeof s.captionName === "string" ? safeBasename(s.captionName, "") : "",
        duration: s.duration ?? null,
        captions: typeof s.captions === "string" ? s.captions : "",
        enabled: s.enabled !== false,
      };
    });

    const rows = data.reviewing ? rankMulti(data.script, sources) : [];
    if (
      data.picks.length !== rows.length ||
      (rows.length ? data.current >= rows.length : data.current !== 0)
    )
      throw Error("Invalid session position or selections.");

    const allowedPickKeys = ["sourceId", "start", "end", "trimStart", "trimEnd", "note", "reviewed"];
    const picks = data.picks.map((p, i) => {
      if (p === null) return null;
      if (
        !p || typeof p !== "object" || Array.isArray(p) ||
        Object.keys(p).some((k) => !allowedPickKeys.includes(k)) ||
        typeof p.sourceId !== "string" || !seenIds.has(p.sourceId) ||
        typeof p.start !== "number" || !Number.isFinite(p.start) ||
        typeof p.end !== "number" || !Number.isFinite(p.end) || p.end <= p.start
      )
        throw Error("Invalid pick for section " + (i + 1));
      if (p.trimStart !== undefined && (typeof p.trimStart !== "number" || !Number.isFinite(p.trimStart) || p.trimStart < 0))
        throw Error("Invalid trimStart for section " + (i + 1));
      if (p.trimEnd !== undefined && (typeof p.trimEnd !== "number" || !Number.isFinite(p.trimEnd)))
        throw Error("Invalid trimEnd for section " + (i + 1));
      if (p.note !== undefined && (typeof p.note !== "string" || p.note.length > 2000))
        throw Error("Invalid note for section " + (i + 1));
      if (p.reviewed !== undefined && typeof p.reviewed !== "boolean")
        throw Error("Invalid reviewed flag for section " + (i + 1));
      const clean = {
        sourceId: p.sourceId,
        start: p.start,
        end: p.end,
        ...(p.trimStart !== undefined ? { trimStart: p.trimStart } : {}),
        ...(p.trimEnd !== undefined ? { trimEnd: p.trimEnd } : {}),
        ...(p.note ? { note: p.note } : {}),
        ...(p.reviewed ? { reviewed: true } : {}),
      };
      const resolved = resolveSelection(rows[i], clean);
      if (!resolved) throw Error("Saved take not found for section " + (i + 1));
      return clean;
    });

    // Reject overlapping selections within the same source.
    planMulti(rows, picks, sources, { allowPartial: true });

    const ui = data.ui && typeof data.ui === "object" && !Array.isArray(data.ui)
      ? {
          filter: ["all", "unpicked", "warnings", "selected"].includes(data.ui.filter) ? data.ui.filter : "all",
          activeTakeIndex: Number.isInteger(data.ui.activeTakeIndex) && data.ui.activeTakeIndex >= 0 ? data.ui.activeTakeIndex : 0,
        }
      : { filter: "all", activeTakeIndex: 0 };

    return {
      version: 2,
      script: data.script,
      sources,
      rows,
      picks,
      current: data.current,
      ui,
    };
  }

  function restoreSession(data) {
    if (data && typeof data === "object" && !Array.isArray(data) && data.version === 2) {
      return restoreSessionV2(data);
    }
    return restoreSessionV1(data);
  }

  function session(script, captions, rows, picks, current) {
    const data = {
      format: "TakeSift session",
      version: 1,
      script,
      captions,
      reviewing: rows.length > 0,
      picks: picks.slice(),
      current,
    };
    restoreSessionV1(data);
    return data;
  }

  function sessionV2({ script, sources, rows, picks, current, ui }) {
    const cleanSources = sources.map((s) => ({
      id: s.id,
      name: s.name,
      fileName: safeBasename(s.fileName, s.id + ".mp4"),
      captionName: safeBasename(s.captionName || "", ""),
      duration: Number.isFinite(s.duration) && s.duration > 0 ? clampSec(s.duration) : null,
      captions: s.captions || "",
      enabled: s.enabled !== false,
    }));
    const data = {
      format: "TakeSift session",
      version: 2,
      script,
      sources: cleanSources,
      reviewing: Array.isArray(rows) && rows.length > 0,
      picks: picks.map((p) => (p ? { ...p } : null)),
      current,
      ...(ui ? { ui } : {}),
    };
    restoreSessionV2(data);
    return data;
  }

  function upgradeV1ToV2(v1) {
    const src = {
      id: "src_1",
      name: "Recording 1",
      fileName: "source.mp4",
      captionName: "captions.srt",
      duration: null,
      captions: v1.captions,
      enabled: true,
    };
    const rows = v1.rows.length ? rankMulti(v1.script, [src]) : [];
    const picks = v1.picks.map((idx, i) => {
      if (idx === null) return null;
      const oldTake = v1.rows[i]?.takes[idx];
      if (!oldTake) return null;
      return {
        sourceId: "src_1",
        start: oldTake.start,
        end: oldTake.end,
      };
    });
    return {
      version: 2,
      script: v1.script,
      sources: [src],
      rows,
      picks,
      current: v1.current,
      ui: { filter: "all", activeTakeIndex: 0 },
    };
  }

  return {
    VERSION,
    SESSION_LIMIT,
    SUPPORTED_FPS,
    parse,
    tokens,
    splitScript,
    compare,
    alignWords,
    overlaps,
    overlapsTime,
    candidateId,
    sanitizeId,
    safeBasename,
    stemOf,
    planBatchPairing,
    checkDurationMismatch,
    findExportFilenameCollisions,
    formatExportCollisionMessage,
    rank,
    rankMulti,
    resolveSelection,
    plan,
    planMulti,
    concat,
    exportCutListV2,
    exportCueFold,
    exportSRT,
    exportFFconcat,
    exportFFmpegScript,
    exportFCPXML,
    session,
    sessionV2,
    restoreSession,
    upgradeV1ToV2,
  };
})();
if (typeof module !== "undefined") module.exports = TakeSift;
