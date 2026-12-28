"use strict";
(() => {
  const $ = (s) => document.querySelector(s);
  const E = TakeSift;
  const video = $("#video");

  const PALETTE = [
    "#1f6f5b",
    "#2f5ea8",
    "#9e4a1f",
    "#6d3f8f",
    "#1e6b7b",
    "#8c3b5c",
    "#5c6f1d",
    "#46566e",
  ];

  // State
  let sources = []; // [{ id, name, fileName, captionName, captions, duration, expectedDuration, mediaDuration, durationMismatch, enabled, url, file, cueCount, editingCaptions }]
  let pendingRelinks = []; // [{ id, kind, file, fileName, text?, cueCount?, reason, candidates }]
  let rows = [];
  let picks = []; // Array of null | { sourceId, start, end, trimStart?, trimEnd?, note?, reviewed? }
  let current = 0;
  let activeTakeIndex = 0;
  let sectionFilter = "all";
  let sourceFilter = "all";
  let loopEnabled = false;
  let sourceCounter = 1;
  let relinkCounter = 1;

  // Playback state
  let currentVideoSourceId = null;
  let stopAt = null;
  let roughCutQueue = null;
  let roughCutPos = 0;
  let pendingPlayToken = 0;

  function say(text, kind = "") {
    const el = $("#msg");
    el.textContent = text;
    el.className = kind;
  }

  function makeEl(tag, text = "", className = "") {
    const n = document.createElement(tag);
    if (text) n.textContent = text;
    if (className) n.className = className;
    return n;
  }

  function btn(text, fn, className = "") {
    const b = makeEl("button", text, className);
    b.type = "button";
    b.onclick = fn;
    return b;
  }

  function stamp(t) {
    const ms = Math.max(0, Math.round(t * 1000));
    const h = Math.floor(ms / 3600000);
    const m = Math.floor((ms % 3600000) / 60000);
    const s = Math.floor((ms % 60000) / 1000);
    const f = ms % 1000;
    return (
      String(h).padStart(2, "0") + ":" +
      String(m).padStart(2, "0") + ":" +
      String(s).padStart(2, "0") + "." +
      String(f).padStart(3, "0")
    );
  }

  function shortStamp(t) {
    const ms = Math.max(0, Math.round(t * 1000));
    const m = Math.floor(ms / 60000);
    const s = Math.floor((ms % 60000) / 1000);
    const d = Math.floor((ms % 1000) / 100);
    return `${m}:${String(s).padStart(2, "0")}.${d}`;
  }

  function sourceColor(sourceId) {
    const idx = sources.findIndex((s) => s.id === sourceId);
    return PALETTE[(idx >= 0 ? idx : 0) % PALETTE.length];
  }

  function getSource(id) {
    return sources.find((s) => s.id === id) || null;
  }

  function nextSourceId() {
    while (sources.some((s) => s.id === "src_" + sourceCounter)) sourceCounter++;
    return "src_" + sourceCounter++;
  }

  function stopPlayback() {
    pendingPlayToken++;
    stopAt = null;
    roughCutQueue = null;
    roughCutPos = 0;
    video.pause();
    $("#timeline-status").textContent = "";
  }

  function clearReview() {
    stopPlayback();
    rows = [];
    picks = [];
    current = 0;
    activeTakeIndex = 0;
    sourceFilter = "all";
    $("#review").hidden = true;
  }

  function syncSourceFileNameInRows(src) {
    if (!rows.length || !src) return;
    for (const r of rows) {
      for (const t of r.takes) {
        if (t.sourceId === src.id) t.fileName = src.fileName;
      }
    }
  }

  function detachSourceMedia(src) {
    if (src.url) {
      if (currentVideoSourceId === src.id) {
        stopPlayback();
        video.removeAttribute("src");
        video.load();
        currentVideoSourceId = null;
      }
      URL.revokeObjectURL(src.url);
      src.url = "";
      src.file = null;
    }
    if (src.durationMismatch && src.expectedFileName) {
      src.fileName = src.expectedFileName;
      syncSourceFileNameInRows(src);
    }
    src.expectedFileName = null;
    src.mediaDuration = null;
    src.durationMismatch = null;
  }

  function detachAllMedia() {
    for (const s of sources) detachSourceMedia(s);
    currentVideoSourceId = null;
    video.removeAttribute("src");
    video.load();
  }

  function hasDuplicateFileStem(src) {
    const stem = src && src.fileName ? E.stemOf(src.fileName) : "";
    if (!stem) return false;
    return sources.some((o) => o.id !== src.id && o.fileName && E.stemOf(o.fileName) === stem);
  }

  function maxPickEndForSource(sourceId) {
    let maxEnd = null;
    for (let i = 0; i < rows.length; i++) {
      const rp = resolvedPick(i);
      if (rp && rp.sourceId === sourceId) {
        if (maxEnd === null || rp.end > maxEnd) maxEnd = rp.end;
      }
    }
    return maxEnd;
  }

  function mismatchMessage(src) {
    if (!src?.durationMismatch) return "";
    const m = src.durationMismatch;
    let msg = `Duration mismatch on ${src.name}: expected ${shortStamp(m.expected)}, attached file is ${shortStamp(m.actual)}. Possible wrong recording.`;
    if (m.exceedsPickEnd != null) {
      msg += ` A selected take ends at ${shortStamp(m.exceedsPickEnd)}.`;
    }
    return msg;
  }

  function acceptAttachedDuration(src) {
    if (!src || !Number.isFinite(src.mediaDuration) || src.mediaDuration <= 0) return;
    src.duration = src.mediaDuration;
    src.expectedDuration = src.mediaDuration;
    src.expectedFileName = null;
    src.durationMismatch = null;
    say(`Accepted ${shortStamp(src.duration)} duration for ${src.name}.`, "ok");
    renderSources();
    if (rows.length) renderAllReview();
  }

  function probeDuration(url, src) {
    const probe = document.createElement("video");
    probe.preload = "metadata";
    probe.muted = true;
    probe.onloadedmetadata = () => {
      if (src.url === url && Number.isFinite(probe.duration) && probe.duration > 0) {
        const actual = Math.round(probe.duration * 1000) / 1000;
        src.mediaDuration = actual;
        const expected = Number.isFinite(src.expectedDuration) && src.expectedDuration > 0 ? src.expectedDuration : null;
        const mismatch = E.checkDurationMismatch(expected, actual);
        if (mismatch) {
          const maxPickEnd = maxPickEndForSource(src.id);
          src.durationMismatch = {
            ...mismatch,
            exceedsPickEnd: maxPickEnd != null && maxPickEnd > actual + 0.05 ? maxPickEnd : null,
          };
          say(mismatchMessage(src), "error");
        } else {
          src.duration = actual;
          src.expectedDuration = actual;
          src.durationMismatch = null;
        }
        renderSources();
        if (rows.length) renderCenter();
      }
      probe.removeAttribute("src");
      probe.load();
    };
    probe.onerror = () => {
      probe.removeAttribute("src");
      probe.load();
    };
    probe.src = url;
  }

  function attachMediaToSource(src, file) {
    if (src.expectedDuration == null && Number.isFinite(src.duration) && src.duration > 0) {
      src.expectedDuration = src.duration;
    }
    const priorFileName = src.expectedFileName || src.fileName;
    detachSourceMedia(src);
    src.expectedFileName = priorFileName;
    src.url = URL.createObjectURL(file);
    src.file = file;
    src.fileName = E.safeBasename(file.name, src.id + ".mp4");
    syncSourceFileNameInRows(src);
    if (!src.name || /^Recording \d+$/.test(src.name)) {
      src.name = E.stemOf(file.name)
        .replace(/-/g, " ")
        .replace(/\b\w/g, (c) => c.toUpperCase()) || src.name;
    }
    probeDuration(src.url, src);
  }

  function createMediaSource(file) {
    const id = nextSourceId();
    const src = {
      id,
      name: E.stemOf(file.name).replace(/-/g, " ").replace(/\b\w/g, (c) => c.toUpperCase()) || "Recording " + (sources.length + 1),
      fileName: E.safeBasename(file.name, id + ".mp4"),
      captionName: "",
      captions: "",
      duration: null,
      expectedDuration: null,
      mediaDuration: null,
      durationMismatch: null,
      enabled: true,
      url: "",
      file: null,
      cueCount: 0,
      editingCaptions: false,
    };
    attachMediaToSource(src, file);
    sources.push(src);
    return src;
  }

  function createCaptionSource(fileName, text, cueCount) {
    const id = nextSourceId();
    const stem = E.stemOf(fileName);
    const src = {
      id,
      name: stem.replace(/-/g, " ").replace(/\b\w/g, (c) => c.toUpperCase()) || "Transcript " + (sources.length + 1),
      fileName: (stem || id) + ".mp4",
      captionName: E.safeBasename(fileName, id + ".srt"),
      captions: text,
      duration: null,
      expectedDuration: null,
      mediaDuration: null,
      durationMismatch: null,
      enabled: true,
      url: "",
      file: null,
      cueCount,
      editingCaptions: false,
    };
    sources.push(src);
    return src;
  }

  function attachCaptionsToSource(src, captionName, text) {
    const parsed = E.parse(text);
    src.captionName = E.safeBasename(captionName, src.id + ".srt");
    src.captions = text;
    src.cueCount = parsed.length;
    return parsed.length;
  }

  function countCuesSafe(text) {
    if (!text || !text.trim()) return 0;
    try { return E.parse(text).length; } catch { return -1; }
  }

  function updateScriptCount() {
    const lines = E.splitScript($("#script").value);
    $("#script-count").textContent = lines.length + (lines.length === 1 ? " section" : " sections");
  }

  function pairingStatus(src) {
    const hasMedia = Boolean(src.url);
    const hasCaps = Boolean(src.captions && src.captions.trim() && src.cueCount > 0);
    if (hasMedia && hasCaps) return { cls: "paired", label: "Paired" };
    if (!hasMedia && hasCaps) return { cls: "missing-media", label: "Captions ready · attach media" };
    if (hasMedia && !hasCaps) return { cls: "missing-captions", label: "Media only · add captions" };
    return { cls: "missing-captions", label: "Incomplete" };
  }

  function relinkReasonText(item) {
    const noun = item.kind === "media" ? "recording" : "transcript";
    if (item.reason === "duplicate_source_stem") {
      return `Multiple unattached sources share filename/stem "${item.stem}". Pick which source this ${noun} belongs to.`;
    }
    if (item.reason === "duplicate_batch_stem") {
      return `Multiple selected files in this batch share stem "${item.stem}". Assign each ${noun} explicitly.`;
    }
    return `Another selected file also matches the same source. Confirm the assignment explicitly.`;
  }

  function matchTypeLabel(matchType) {
    if (matchType === "exact_filename") return "exact filename";
    if (matchType === "caption_stem") return "caption stem";
    return "stem match";
  }

  function renderRelinkQueue() {
    const box = $("#relink-queue");
    const badge = $("#relink-pending-btn");
    box.replaceChildren();

    const count = pendingRelinks.length;
    badge.hidden = count === 0;
    badge.textContent = `${count} relink${count === 1 ? "" : "s"} to resolve`;
    box.hidden = count === 0;
    if (!count) return;

    const head = makeEl("div", "", "relink-head");
    head.append(
      makeEl("strong", `Resolve ${count} ambiguous file${count === 1 ? "" : "s"} before pairing`),
      btn("Skip all", () => {
        pendingRelinks = [];
        say("Skipped remaining ambiguous files. No sources were modified.");
        renderRelinkQueue();
      }, "btn-sm"),
    );
    box.append(head);

    for (const item of pendingRelinks) {
      const card = makeEl("div", "", "relink-item");
      const top = makeEl("div", "", "relink-item-top");
      top.append(
        makeEl("span", item.kind === "media" ? "Ambiguous media" : "Ambiguous captions", "pair-pill missing-media"),
        makeEl("strong", item.fileName),
      );
      const reason = makeEl("div", relinkReasonText(item), "relink-item-reason");

      // Dynamically hide candidates that were already removed or linked manually/earlier in the queue.
      const available = item.candidates.filter((c) => {
        const s = getSource(c.sourceId);
        if (!s) return false;
        return item.kind === "media" ? !s.url : !(s.captions && s.captions.trim());
      });

      const controls = makeEl("div", "", "relink-item-controls");
      const sel = document.createElement("select");
      sel.setAttribute("aria-label", `Choose target source for ${item.fileName}`);
      const placeholder = makeEl("option", available.length ? "Choose target source…" : "No unmatched sources left…");
      placeholder.value = "";
      sel.append(placeholder);
      for (const c of available) {
        const s = getSource(c.sourceId);
        const bits = [s.id];
        if (s.fileName) bits.push(s.fileName);
        if (Number.isFinite(s.duration) && s.duration > 0) bits.push(shortStamp(s.duration));
        if (s.cueCount > 0) bits.push(`${s.cueCount} cues`);
        const opt = makeEl("option", `${s.name} (${bits.join(" · ")}) — ${matchTypeLabel(c.matchType)}`);
        opt.value = s.id;
        sel.append(opt);
      }
      const addNewOpt = makeEl("option", "Add as new separate source");
      addNewOpt.value = "__new__";
      sel.append(addNewOpt);

      const assignBtn = btn("Assign", () => {
        const choice = sel.value;
        if (!choice) return;
        if (choice === "__new__") {
          if (item.kind === "media") {
            const created = createMediaSource(item.file);
            say(`Added ${item.fileName} as new source "${created.name}".`, "ok");
          } else {
            const created = createCaptionSource(item.fileName, item.text, item.cueCount);
            clearReview();
            say(`Added ${item.fileName} as new source "${created.name}".`, "ok");
          }
        } else {
          const target = getSource(choice);
          if (!target) return;
          if (item.kind === "media") {
            attachMediaToSource(target, item.file);
            say(`Linked ${item.fileName} to ${target.name} (${target.id}).`, "ok");
          } else {
            attachCaptionsToSource(target, item.fileName, item.text);
            clearReview();
            say(`Linked ${item.fileName} to ${target.name} (${target.id}).`, "ok");
          }
        }
        pendingRelinks = pendingRelinks.filter((p) => p.id !== item.id);
        renderSources();
        if (rows.length) renderAllReview();
      }, "btn-sm primary");
      assignBtn.disabled = true;
      sel.onchange = () => {
        assignBtn.disabled = !sel.value;
      };

      const skipBtn = btn("Skip", () => {
        pendingRelinks = pendingRelinks.filter((p) => p.id !== item.id);
        renderRelinkQueue();
      }, "btn-sm");

      controls.append(sel, assignBtn, skipBtn);
      card.append(top, reason, controls);
      box.append(card);
    }
  }

  function renderSources() {
    renderRelinkQueue();
    const list = $("#sources-list");
    list.replaceChildren();

    const pairedCount = sources.filter((s) => s.enabled && s.cueCount > 0).length;
    const mediaCount = sources.filter((s) => s.url).length;
    $("#paired-count").textContent = `${sources.length} sources · ${pairedCount} searchable`;
    $("#source-summary").textContent = sources.length
      ? `${sources.length} source${sources.length === 1 ? "" : "s"} · ${pairedCount} with captions · ${mediaCount} media attached`
      : "No recordings yet · click Multi-source demo or add files below";

    if (!sources.length) {
      list.append(makeEl("p", "No sources added yet. Add recordings and SRT/WebVTT transcripts above, or load the built-in Multi-source demo.", "muted"));
      return;
    }

    sources.forEach((src) => {
      const card = makeEl("div", "", "source-row" + (src.enabled ? "" : " disabled"));
      const top = makeEl("div", "", "source-row-top");

      const dot = makeEl("span", "", "color-dot");
      dot.style.background = sourceColor(src.id);

      const enChk = document.createElement("input");
      enChk.type = "checkbox";
      enChk.checked = src.enabled;
      enChk.title = "Include this recording when matching";
      enChk.onchange = () => {
        src.enabled = enChk.checked;
        clearReview();
        renderSources();
      };

      const nameInput = document.createElement("input");
      nameInput.type = "text";
      nameInput.className = "source-name-input";
      nameInput.value = src.name;
      nameInput.setAttribute("aria-label", "Display name for " + src.fileName);
      nameInput.onchange = () => {
        const val = nameInput.value.trim();
        if (val) src.name = val;
        nameInput.value = src.name;
        if (rows.length) {
          for (const r of rows) {
            for (const t of r.takes) {
              if (t.sourceId === src.id) t.sourceName = src.name;
            }
          }
          renderAllReview();
        }
      };

      const status = pairingStatus(src);
      const pill = makeEl("span", status.label, "pair-pill " + status.cls);
      const dupStem = hasDuplicateFileStem(src);

      const actions = makeEl("div", "", "source-row-actions");
      const mediaLbl = makeEl("label", src.url ? "Replace media" : "Attach media", "btn btn-sm");
      const mediaIn = document.createElement("input");
      mediaIn.type = "file";
      mediaIn.accept = "video/*,audio/*";
      mediaIn.onchange = (e) => {
        const f = e.target.files[0];
        if (!f) return;
        e.target.value = "";
        attachMediaToSource(src, f);
        say(`Attached ${f.name} to ${src.name}.`, "ok");
        renderSources();
        if (rows.length) renderAllReview();
      };
      mediaLbl.append(mediaIn);
      actions.append(mediaLbl);

      if (src.url) {
        actions.append(btn("Detach", () => {
          detachSourceMedia(src);
          renderSources();
          if (rows.length) renderAllReview();
        }, "btn-sm"));
      }

      actions.append(btn("Remove", () => {
        detachSourceMedia(src);
        sources = sources.filter((x) => x.id !== src.id);
        clearReview();
        renderSources();
      }, "btn-sm danger-btn"));

      top.append(enChk, dot, nameInput, pill);
      if (src.durationMismatch) {
        top.append(makeEl("span", "Duration mismatch", "pair-pill mismatch"));
      }
      if (dupStem) {
        const sharedPill = makeEl("span", "Shared filename", "pair-pill shared");
        sharedPill.title = `Multiple sources share this filename/stem. Verify by source name and ID (${src.id}).`;
        top.append(sharedPill);
      }
      top.append(actions);

      const meta = makeEl("div", "", "source-row-meta");
      const fileSpan = makeEl(
        "span",
        `${dupStem ? src.id + " · " : ""}File: ${src.fileName || "—"}${src.duration ? " (" + shortStamp(src.duration) + ")" : ""}`,
      );
      const capSpan = makeEl(
        "span",
        src.cueCount > 0
          ? `Captions: ${src.captionName || "pasted"} (${src.cueCount} cues)`
          : src.cueCount === -1
            ? "Captions: invalid format"
            : "Captions: none",
      );

      const capLbl = makeEl("label", src.captions ? "Replace SRT/VTT" : "Attach SRT/VTT", "btn btn-sm");
      const capIn = document.createElement("input");
      capIn.type = "file";
      capIn.accept = ".srt,.vtt";
      capIn.onchange = async (e) => {
        const f = e.target.files[0];
        if (!f) return;
        e.target.value = "";
        if (f.size > 2000000) return say("Please use a caption file smaller than 2 MB.", "error");
        try {
          const text = await f.text();
          const n = attachCaptionsToSource(src, f.name, text);
          clearReview();
          say(`Loaded ${n} cues from ${f.name} into ${src.name}.`, "ok");
          renderSources();
        } catch (err) {
          say(`${f.name}: ${err.message}`, "error");
        }
      };
      capLbl.append(capIn);

      const togglePaste = btn(src.editingCaptions ? "Hide text" : "Edit text", () => {
        src.editingCaptions = !src.editingCaptions;
        renderSources();
      }, "btn-sm");

      meta.append(fileSpan, capSpan, capLbl, togglePaste);

      // Manual re-pairing dropdown: swap captions with another source if auto-pairing guessed wrong
      if (sources.length > 1) {
        const repair = document.createElement("select");
        repair.setAttribute("aria-label", "Swap captions with another source");
        const firstOpt = makeEl("option", "Swap captions with…");
        firstOpt.value = "";
        repair.append(firstOpt);
        for (const other of sources) {
          if (other.id === src.id) continue;
          const opt = makeEl("option", other.name);
          opt.value = other.id;
          repair.append(opt);
        }
        repair.onchange = () => {
          const target = getSource(repair.value);
          if (!target) return;
          const tmpCaps = src.captions, tmpName = src.captionName, tmpCues = src.cueCount;
          src.captions = target.captions;
          src.captionName = target.captionName;
          src.cueCount = target.cueCount;
          target.captions = tmpCaps;
          target.captionName = tmpName;
          target.cueCount = tmpCues;
          clearReview();
          say(`Swapped captions between ${src.name} and ${target.name}.`, "ok");
          renderSources();
        };
        meta.append(repair);
      }

      card.append(top, meta);

      if (src.durationMismatch) {
        const bar = makeEl("div", "", "source-mismatch-bar");
        bar.append(makeEl("span", mismatchMessage(src)));
        const act = makeEl("div", "", "source-mismatch-actions");
        act.append(
          btn("Keep file", () => acceptAttachedDuration(src), "btn-sm"),
          btn("Detach", () => {
            detachSourceMedia(src);
            renderSources();
            if (rows.length) renderAllReview();
          }, "btn-sm danger-btn"),
        );
        bar.append(act);
        card.append(bar);
      }

      if (src.editingCaptions) {
        const box = makeEl("div", "", "caption-edit-box");
        const ta = document.createElement("textarea");
        ta.placeholder = "Paste UTF-8 SRT or WebVTT captions for " + src.name;
        ta.value = src.captions;
        ta.oninput = () => {
          src.captions = ta.value;
          src.cueCount = countCuesSafe(ta.value);
          clearReview();
          if (!src.captionName) src.captionName = "pasted.srt";
        };
        ta.onblur = () => renderSources();
        box.append(ta);
        card.append(box);
      }

      list.append(card);
    });
  }

  // Batch add media with fail-closed filename/stem pairing.
  // Preserves active review rows, selections, trims, and notes when relinking.
  $("#add-media").onchange = (e) => {
    const files = [...e.target.files];
    e.target.value = "";
    if (!files.length) return;
    const plan = E.planBatchPairing(
      files,
      sources.map((s) => ({
        id: s.id,
        name: s.name,
        fileName: s.fileName,
        captionName: s.captionName,
        duration: s.expectedDuration ?? s.duration,
        cueCount: s.cueCount,
        hasMedia: Boolean(s.url),
        hasCaptions: Boolean(s.captions && s.captions.trim()),
      })),
      "media",
    );
    let paired = 0, added = 0;
    for (const p of plan.paired) {
      const target = getSource(p.sourceId);
      if (target) {
        attachMediaToSource(target, files[p.fileIndex]);
        paired++;
      }
    }
    for (const u of plan.unmatched) {
      createMediaSource(files[u.fileIndex]);
      added++;
    }
    for (const a of plan.ambiguous) {
      pendingRelinks.push({
        id: "rel_" + relinkCounter++,
        kind: "media",
        file: files[a.fileIndex],
        fileName: a.fileName,
        stem: a.stem,
        reason: a.reason,
        candidates: a.candidates,
      });
    }
    renderSources();
    if (rows.length) renderAllReview();
    if (plan.ambiguous.length) {
      $("#input-panel").open = true;
      say(
        `Paused ${plan.ambiguous.length} ambiguous recording${plan.ambiguous.length === 1 ? "" : "s"} for explicit assignment (${paired} paired, ${added} new).`,
        "error",
      );
    } else {
      say(`Added ${files.length} recording${files.length === 1 ? "" : "s"} (${paired} paired, ${added} new).`, "ok");
    }
  };

  // Batch add transcripts with fail-closed filename/stem pairing.
  $("#add-captions").onchange = async (e) => {
    const files = [...e.target.files];
    e.target.value = "";
    if (!files.length) return;
    const errors = [];
    const valid = [];
    for (const file of files) {
      if (file.size > 2000000) {
        errors.push(`${file.name} exceeds 2 MB`);
        continue;
      }
      try {
        const text = await file.text();
        const cues = E.parse(text);
        valid.push({ file, name: file.name, text, cueCount: cues.length });
      } catch (err) {
        errors.push(`${file.name}: ${err.message}`);
      }
    }
    const plan = E.planBatchPairing(
      valid,
      sources.map((s) => ({
        id: s.id,
        name: s.name,
        fileName: s.fileName,
        captionName: s.captionName,
        duration: s.expectedDuration ?? s.duration,
        cueCount: s.cueCount,
        hasMedia: Boolean(s.url),
        hasCaptions: Boolean(s.captions && s.captions.trim()),
      })),
      "captions",
    );
    let paired = 0, added = 0;
    for (const p of plan.paired) {
      const target = getSource(p.sourceId);
      const item = valid[p.fileIndex];
      if (target && item) {
        attachCaptionsToSource(target, item.name, item.text);
        paired++;
      }
    }
    for (const u of plan.unmatched) {
      const item = valid[u.fileIndex];
      if (item) {
        createCaptionSource(item.name, item.text, item.cueCount);
        added++;
      }
    }
    for (const a of plan.ambiguous) {
      const item = valid[a.fileIndex];
      if (item) {
        pendingRelinks.push({
          id: "rel_" + relinkCounter++,
          kind: "captions",
          file: item.file,
          fileName: a.fileName,
          stem: a.stem,
          text: item.text,
          cueCount: item.cueCount,
          reason: a.reason,
          candidates: a.candidates,
        });
      }
    }
    if (paired > 0 || added > 0) clearReview();
    renderSources();
    if (plan.ambiguous.length) {
      $("#input-panel").open = true;
      const errPart = errors.length ? " | Errors: " + errors.join(" | ") : "";
      say(
        `Paused ${plan.ambiguous.length} ambiguous transcript${plan.ambiguous.length === 1 ? "" : "s"} for explicit assignment (${paired} paired, ${added} new).${errPart}`,
        "error",
      );
    } else if (errors.length) {
      say("Some transcripts failed: " + errors.join(" | "), "error");
    } else {
      say(`Added ${valid.length} transcript${valid.length === 1 ? "" : "s"} (${paired} paired, ${added} new).`, "ok");
    }
  };

  $("#add-blank-source").onclick = () => {
    const id = nextSourceId();
    const num = sources.length + 1;
    sources.push({
      id,
      name: "Recording " + num,
      fileName: "recording-" + num + ".mp4",
      captionName: "",
      captions: "",
      duration: null,
      expectedDuration: null,
      mediaDuration: null,
      durationMismatch: null,
      enabled: true,
      url: "",
      file: null,
      cueCount: 0,
      editingCaptions: true,
    });
    clearReview();
    renderSources();
  };

  $("#relink-pending-btn").onclick = () => {
    $("#input-panel").open = true;
    $("#relink-queue").scrollIntoView({ behavior: "smooth", block: "nearest" });
  };

  $("#script").oninput = () => {
    updateScriptCount();
    clearReview();
  };

  // Load built-in demos
  function loadDemo(demo) {
    if ((sources.length || $("#script").value.trim()) && !confirm("Replace the current project with the demo?")) return;
    detachAllMedia();
    clearReview();
    pendingRelinks = [];
    sourceCounter = 1;
    $("#script").value = demo.script;
    sources = demo.sources.map((s) => ({
      ...s,
      expectedDuration: Number.isFinite(s.duration) && s.duration > 0 ? s.duration : null,
      mediaDuration: null,
      durationMismatch: null,
      enabled: true,
      url: "",
      file: null,
      cueCount: countCuesSafe(s.captions),
      editingCaptions: false,
    }));
    updateScriptCount();
    renderSources();
    findTakes();
    say(`Loaded fictional demo: ${demo.title}. Compare takes across recordings, inspect flags, adjust in/out bounds, or export.`, "ok");
  }

  $("#demo-multi").onclick = () => loadDemo(TakeSiftDemos.multi);
  $("#demo-classic").onclick = () => loadDemo(TakeSiftDemos.classic);

  function findTakes() {
    clearReview();
    try {
      rows = E.rankMulti($("#script").value, sources);
      picks = rows.map(() => null);
      current = 0;
      activeTakeIndex = 0;
      $("#input-panel").open = false;
      $("#review").hidden = false;
      populateSourceFilter();
      renderAllReview();
      const totalCands = rows.reduce((s, r) => s + r.takes.length, 0);
      say(`Found ${totalCands} candidate takes across ${sources.filter((s) => s.enabled && s.cueCount > 0).length} source(s).`, "ok");
    } catch (err) {
      say(err.message, "error");
      $("#input-panel").open = true;
    }
  }
  $("#match").onclick = findTakes;

  function populateSourceFilter() {
    const sel = $("#source-filter");
    sel.replaceChildren();
    const allOpt = makeEl("option", "All sources");
    allOpt.value = "all";
    sel.append(allOpt);
    for (const s of sources.filter((x) => x.enabled && x.cueCount > 0)) {
      const opt = makeEl("option", s.name);
      opt.value = s.id;
      sel.append(opt);
    }
    sel.value = sourceFilter;
  }

  $("#source-filter").onchange = () => {
    sourceFilter = $("#source-filter").value;
    renderRightPanel();
  };

  function resolvedPick(sectionIdx) {
    if (!rows[sectionIdx] || !picks[sectionIdx]) return null;
    try { return E.resolveSelection(rows[sectionIdx], picks[sectionIdx]); } catch { return null; }
  }

  function hasWarning(sectionIdx) {
    const r = rows[sectionIdx];
    const rp = resolvedPick(sectionIdx);
    if (r.missing) return true;
    if (rp && !rp.reviewed && rp.take.status !== "exact_transcript_match") return true;
    if (!rp && r.warnings.length) return true;
    return false;
  }

  function ensureActiveTakeIndex() {
    const r = rows[current];
    if (!r || !r.takes.length) {
      activeTakeIndex = 0;
      return;
    }
    const rp = resolvedPick(current);
    if (activeTakeIndex >= r.takes.length || activeTakeIndex < 0) {
      activeTakeIndex = rp ? rp.takeIndex : 0;
    }
  }

  function selectSection(idx) {
    if (idx < 0 || idx >= rows.length) return;
    stopPlayback();
    current = idx;
    const rp = resolvedPick(current);
    activeTakeIndex = rp ? rp.takeIndex : 0;
    renderAllReview();
  }

  function renderLeftPanel() {
    const nav = $("#section-nav");
    nav.replaceChildren();

    let doneCount = 0, warnCount = 0, missCount = 0;
    rows.forEach((r, idx) => {
      const rp = resolvedPick(idx);
      if (rp) doneCount++;
      if (r.missing) missCount++;
      if (hasWarning(idx)) warnCount++;

      if (sectionFilter === "unpicked" && rp) return;
      if (sectionFilter === "selected" && !rp) return;
      if (sectionFilter === "warnings" && !hasWarning(idx)) return;

      const item = makeEl("button", "", "nav-item");
      item.type = "button";
      item.setAttribute("aria-current", String(idx === current));
      item.onclick = () => selectSection(idx);

      const top = makeEl("div", "", "nav-item-top");
      const icon = rp
        ? (rp.take.status === "exact_transcript_match" || rp.reviewed ? "✓ " : "⚠ ")
        : r.missing
          ? "✕ "
          : "○ ";
      top.append(makeEl("span", icon + String(idx + 1).padStart(2, "0")));
      if (rp) {
        const badge = makeEl("span", rp.take.sourceName, "mini-src");
        badge.style.background = sourceColor(rp.sourceId);
        top.append(badge);
      } else if (r.missing) {
        top.append(makeEl("span", "NO MATCH"));
      } else {
        top.append(makeEl("span", `${r.takes.length} take${r.takes.length === 1 ? "" : "s"}`));
      }

      item.append(top, makeEl("span", r.line, "nav-item-text"));
      nav.append(item);
    });

    $("#progress").textContent = `${doneCount} / ${rows.length} selected`;
    const wEl = $("#warnings-count");
    wEl.textContent = `${warnCount} to review`;
    wEl.hidden = warnCount === 0;
    const mEl = $("#missing-count");
    mEl.textContent = `${missCount} missing`;
    mEl.hidden = missCount === 0;
  }

  function renderDiff(take) {
    const view = $("#diff-view");
    const list = $("#evidence-list");
    const statusEl = $("#active-status");
    view.replaceChildren();
    list.replaceChildren();

    if (!take) {
      statusEl.textContent = "No candidate";
      statusEl.className = "status-tag critical";
      view.append(makeEl("span", "No transcript window matched this script line above the 45% threshold.", "muted"));
      return;
    }

    if (take.status === "exact_transcript_match") {
      statusEl.textContent = "EXACT TRANSCRIPT MATCH · " + Math.round(take.score * 100) + "%";
      statusEl.className = "status-tag exact";
    } else if (take.status === "critical_review") {
      statusEl.textContent = "CRITICAL REVIEW · " + Math.round(take.score * 100) + "%";
      statusEl.className = "status-tag critical";
    } else {
      statusEl.textContent = "NEEDS REVIEW · " + Math.round(take.score * 100) + "%";
      statusEl.className = "status-tag warn";
    }

    for (const d of take.diff || []) {
      if (d.kind === "match") {
        view.append(makeEl("span", d.spoken, "tok tok-match"));
      } else if (d.kind === "missing") {
        const s = makeEl("span", d.script, "tok tok-missing");
        s.title = "Missing from spoken transcript";
        view.append(s);
      } else if (d.kind === "extra") {
        const s = makeEl("span", "+" + d.spoken, "tok tok-extra");
        s.title = "Extra spoken word";
        view.append(s);
      } else if (d.kind === "changed") {
        const s = makeEl("span", `${d.script}→${d.spoken}`, "tok tok-changed");
        s.title = `Script "${d.script}" heard as "${d.spoken}"`;
        view.append(s);
      }
    }

    for (const exp of take.explanations || []) {
      list.append(makeEl("li", exp));
    }
    if (take.tied) {
      list.append(makeEl("li", "Multiple candidates share this similarity score — listen to choose the best performance."));
    }
  }

  function effectiveRangeForActive() {
    const r = rows[current];
    const take = r?.takes[activeTakeIndex];
    if (!take) return null;
    const rp = resolvedPick(current);
    const isChosen = rp && rp.takeIndex === activeTakeIndex;
    return {
      start: isChosen ? rp.start : take.start,
      end: isChosen ? rp.end : take.end,
      originalStart: take.start,
      originalEnd: take.end,
      isChosen,
      note: isChosen ? rp.note : "",
      reviewed: isChosen ? rp.reviewed : false,
      trimmed: isChosen ? rp.trimmed : false,
    };
  }

  function renderCenter() {
    const r = rows[current];
    if (!r) return;
    ensureActiveTakeIndex();
    const take = r.takes[activeTakeIndex] || null;

    $("#section-badge").textContent = `SECTION ${current + 1} OF ${rows.length}`;
    $("#line").textContent = r.line;
    $("#prev-section").disabled = current <= 0;
    $("#next-section").disabled = current >= rows.length - 1;
    $("#prev-take").disabled = !take || activeTakeIndex <= 0;
    $("#next-take").disabled = !take || activeTakeIndex >= r.takes.length - 1;

    const pill = $("#player-source-pill");
    const fileLabel = $("#player-file-label");
    const reconnectLbl = $("#reconnect-label");
    const placeholder = $("#player-placeholder");
    const playerWarn = $("#player-warning");
    playerWarn.replaceChildren();
    playerWarn.hidden = true;

    if (take) {
      const src = getSource(take.sourceId);
      const dupStem = src ? hasDuplicateFileStem(src) : false;
      pill.textContent = take.sourceName;
      pill.style.background = sourceColor(take.sourceId);
      fileLabel.textContent = `${dupStem && src ? src.id + " · " : ""}${take.fileName} · ${stamp(take.start)} – ${stamp(take.end)}`;
      if (src?.url) {
        video.hidden = false;
        placeholder.hidden = true;
        reconnectLbl.hidden = true;
        if (currentVideoSourceId !== src.id) {
          video.src = src.url;
          currentVideoSourceId = src.id;
        }
        if (src.durationMismatch) {
          playerWarn.hidden = false;
          playerWarn.append(makeEl("span", mismatchMessage(src)));
          const warnActs = makeEl("div", "", "source-mismatch-actions");
          warnActs.append(
            btn("Keep file", () => acceptAttachedDuration(src), "btn-sm"),
            btn("Detach", () => {
              detachSourceMedia(src);
              renderSources();
              renderAllReview();
            }, "btn-sm danger-btn"),
          );
          playerWarn.append(warnActs);
        }
      } else {
        video.hidden = true;
        placeholder.hidden = false;
        reconnectLbl.hidden = !src;
        if (src && dupStem) {
          const hintDur = Number.isFinite(src.expectedDuration) && src.expectedDuration > 0
            ? `, ~${shortStamp(src.expectedDuration)}`
            : "";
          $("#placeholder-text").textContent =
            `Multiple sources share "${take.fileName}". Reconnect the recording for "${src.name}" (${src.id}${hintDur}) to avoid wrong-source preview.`;
        } else {
          $("#placeholder-text").textContent =
            `Attach "${take.fileName}" to preview this take locally. Text comparison works without media.`;
        }
      }
      $("#play-take").disabled = !src?.url;
      $("#nudge-back").disabled = !src?.url;
      $("#nudge-fwd").disabled = !src?.url;
    } else {
      pill.textContent = "No match";
      pill.style.background = "#9c2222";
      fileLabel.textContent = "";
      video.hidden = true;
      placeholder.hidden = false;
      reconnectLbl.hidden = true;
      $("#placeholder-text").textContent = "No candidate take matched this section. Check your captions or split the script line.";
      $("#play-take").disabled = true;
      $("#nudge-back").disabled = true;
      $("#nudge-fwd").disabled = true;
    }

    renderDiff(take);

    const eff = effectiveRangeForActive();
    const inEl = $("#in-input"), outEl = $("#out-input"), durEl = $("#trim-duration");
    const toggleBtn = $("#toggle-select"), resetBtn = $("#reset-trim");
    const noteEl = $("#review-note"), revEl = $("#mark-reviewed");

    if (eff) {
      inEl.value = eff.start.toFixed(3);
      outEl.value = eff.end.toFixed(3);
      inEl.disabled = outEl.disabled = !eff.isChosen;
      durEl.textContent = (eff.end - eff.start).toFixed(2) + "s" + (eff.trimmed ? " (trimmed)" : "");
      resetBtn.disabled = !eff.isChosen || !eff.trimmed;
      toggleBtn.disabled = false;
      toggleBtn.textContent = eff.isChosen ? "✓ Clear pick" : "Choose take";
      noteEl.value = eff.note;
      noteEl.disabled = !eff.isChosen;
      revEl.checked = eff.reviewed;
      revEl.disabled = !eff.isChosen;
      document.querySelectorAll("[data-trim]").forEach((b) => { b.disabled = !eff.isChosen; });
    } else {
      inEl.value = ""; outEl.value = "";
      inEl.disabled = outEl.disabled = true;
      durEl.textContent = "0.00s";
      resetBtn.disabled = true;
      toggleBtn.disabled = true;
      toggleBtn.textContent = "Choose take";
      noteEl.value = "";
      noteEl.disabled = true;
      revEl.checked = false;
      revEl.disabled = true;
      document.querySelectorAll("[data-trim]").forEach((b) => { b.disabled = true; });
    }
  }

  function renderRightPanel() {
    const r = rows[current];
    const cards = $("#cards");
    cards.replaceChildren();
    if (!r) return;

    const visible = r.takes
      .map((t, idx) => ({ t, idx }))
      .filter(({ t }) => sourceFilter === "all" || t.sourceId === sourceFilter);

    $("#take-count").textContent = `(${visible.length}${sourceFilter !== "all" ? "/" + r.takes.length : ""})`;
    $("#hint").textContent = !r.takes.length
      ? "No close match found across enabled recordings."
      : `Comparing ${r.sourceCount} source${r.sourceCount === 1 ? "" : "s"}. Scores measure word overlap only.`;

    const rp = resolvedPick(current);

    for (const { t, idx } of visible) {
      const isChosen = rp && rp.takeIndex === idx;
      const isInspecting = idx === activeTakeIndex;

      const card = makeEl("div", "", "take-card" + (isChosen ? " chosen" : "") + (isInspecting ? " inspecting" : ""));
      card.onclick = (e) => {
        if (e.target.tagName === "BUTTON") return;
        activeTakeIndex = idx;
        renderCenter();
        renderRightPanel();
      };

      const top = makeEl("div", "", "take-top");
      const sPill = makeEl("span", t.sourceName, "source-pill");
      sPill.style.background = sourceColor(t.sourceId);
      const score = makeEl("span", `${Math.round(t.score * 100)}% match`, "take-score");
      top.append(sPill, score);

      const times = makeEl("div", `${stamp(t.start)} – ${stamp(t.end)}  (${t.duration.toFixed(2)}s)`, "take-times");
      const text = makeEl("p", t.text, "take-text");

      const flagsWrap = makeEl("div", "", "flags-wrap");
      if (t.status === "exact_transcript_match") {
        flagsWrap.append(makeEl("span", "Exact transcript match", "flag-badge exact"));
      }
      for (const f of t.flags) {
        flagsWrap.append(makeEl("span", f, "flag-badge"));
      }
      if (t.tied) {
        flagsWrap.append(makeEl("span", "Tied score · listen", "flag-badge tie"));
      }

      const actions = makeEl("div", "", "take-actions");
      const src = getSource(t.sourceId);
      if (src?.url) {
        actions.append(btn("▶ Preview", () => {
          activeTakeIndex = idx;
          renderCenter();
          renderRightPanel();
          playRange(src, isChosen ? rp.start : t.start, isChosen ? rp.end : t.end);
        }, "btn-sm"));
      }
      actions.append(btn(isChosen ? "✓ Clear" : "Select", () => chooseTake(idx), "btn-sm" + (isChosen ? "" : " primary")));

      card.append(top, times, text, flagsWrap, actions);
      cards.append(card);
    }
  }

  function renderTimeline() {
    const track = $("#timeline-track");
    track.replaceChildren();

    let totalMs = 0;
    const validClips = [];
    rows.forEach((r, idx) => {
      const rp = resolvedPick(idx);
      if (rp) {
        const durMs = Math.max(0, Math.round((rp.end - rp.start) * 1000));
        totalMs += durMs;
        validClips.push({ idx, r, rp, durMs });
      }
    });

    rows.forEach((r, idx) => {
      const rp = resolvedPick(idx);
      const tile = makeEl("button", "", "tl-clip" + (rp ? "" : " empty") + (idx === current ? " active" : ""));
      tile.type = "button";
      tile.setAttribute("role", "listitem");
      tile.onclick = () => selectSection(idx);

      if (rp) {
        const dur = rp.end - rp.start;
        tile.style.background = sourceColor(rp.sourceId);
        tile.style.flex = `${Math.max(1, dur)} 1 90px`;
        tile.title = `Section ${idx + 1}: ${rp.take.sourceName} (${stamp(rp.start)}–${stamp(rp.end)})`;
        tile.append(
          makeEl("strong", `S${idx + 1} · ${dur.toFixed(1)}s`),
          makeEl("span", rp.take.sourceName),
        );
      } else {
        tile.style.flex = "0.7 1 76px";
        tile.title = `Section ${idx + 1}: not yet selected`;
        tile.append(
          makeEl("strong", `S${idx + 1}`),
          makeEl("span", r.missing ? "No match" : "Unpicked"),
        );
      }
      track.append(tile);
    });

    const ready = validClips.length === rows.length && rows.length > 0;
    $("#total").textContent = (totalMs / 1000).toFixed(2) + " s total";
    $("#play-rough-cut").disabled = validClips.length === 0;
    for (const id of ["#export-json", "#export-cuefold", "#export-srt", "#export-ffconcat", "#export-ffmpeg-script", "#export-fcpxml"]) {
      $(id).disabled = !ready;
    }

    const warnEl = $("#export-collision-warn");
    warnEl.replaceChildren();
    let collisions = [];
    if (validClips.length > 1) {
      try {
        const previewClips = E.planMulti(rows, picks, sources, { allowPartial: true });
        collisions = E.findExportFilenameCollisions(previewClips, sources);
      } catch {
        collisions = [];
      }
    }
    warnEl.hidden = collisions.length === 0;
    if (collisions.length) {
      warnEl.append(
        makeEl("span", E.formatExportCollisionMessage(collisions, "FFmpeg / FFconcat / FCPXML")),
        btn("Open sources", () => {
          $("#input-panel").open = true;
          $("#sources-list").scrollIntoView({ behavior: "smooth", block: "nearest" });
        }, "btn-sm"),
      );
    }
  }

  function renderAllReview() {
    if (!rows.length) return;
    renderLeftPanel();
    renderCenter();
    renderRightPanel();
    renderTimeline();
  }

  function chooseTake(idx) {
    stopPlayback();
    const r = rows[current];
    const take = r?.takes[idx];
    if (!take) return;
    const existing = picks[current];
    if (
      existing &&
      existing.sourceId === take.sourceId &&
      Math.abs(existing.start - take.start) < 0.001 &&
      Math.abs(existing.end - take.end) < 0.001
    ) {
      picks[current] = null;
      say(`Cleared pick for section ${current + 1}.`);
      renderAllReview();
      return;
    }

    // Check overlap within the SAME source only.
    for (let k = 0; k < rows.length; k++) {
      if (k === current || !picks[k]) continue;
      const other = resolvedPick(k);
      if (other && other.sourceId === take.sourceId && E.overlapsTime(take, other)) {
        say(`Overlaps section ${k + 1} inside ${take.sourceName}. Clear that pick or adjust bounds first.`, "error");
        return;
      }
    }

    picks[current] = {
      sourceId: take.sourceId,
      start: take.start,
      end: take.end,
    };
    activeTakeIndex = idx;
    say(`Selected ${take.sourceName} (${shortStamp(take.start)}–${shortStamp(take.end)}) for section ${current + 1}.`, "ok");
    renderAllReview();
  }

  function applyTrim(newStart, newEnd) {
    const rp = resolvedPick(current);
    if (!rp) return;
    const s = Math.max(0, Math.round(newStart * 1000) / 1000);
    const e = Math.round(newEnd * 1000) / 1000;
    if (!(e > s + 0.05)) return say("Out point must be at least 0.05s after In point.", "error");
    const src = getSource(rp.sourceId);
    if (src?.duration && e > src.duration + 0.05) {
      return say(`Out point exceeds ${src.name} duration (${src.duration.toFixed(2)}s).`, "error");
    }
    for (let k = 0; k < rows.length; k++) {
      if (k === current || !picks[k]) continue;
      const other = resolvedPick(k);
      if (other && other.sourceId === rp.sourceId && s < other.end && other.start < e) {
        return say(`Trimmed range overlaps section ${k + 1} inside ${src?.name || rp.sourceId}.`, "error");
      }
    }
    picks[current] = {
      ...picks[current],
      trimStart: s,
      trimEnd: e,
    };
    say("");
    renderAllReview();
  }

  async function waitForMetadata(el, token) {
    if (Number.isFinite(el.duration) && el.duration > 0 && el.readyState >= 1) return true;
    return new Promise((resolve) => {
      const done = (ok) => {
        el.removeEventListener("loadedmetadata", onLoad);
        el.removeEventListener("error", onErr);
        resolve(ok && token === pendingPlayToken);
      };
      const onLoad = () => done(true);
      const onErr = () => done(false);
      el.addEventListener("loadedmetadata", onLoad, { once: true });
      el.addEventListener("error", onErr, { once: true });
    });
  }

  async function playRange(src, start, end, isRoughCut = false) {
    if (!src?.url) {
      say(`Attach "${src?.fileName || "the recording"}" to preview playback.`, "error");
      if (isRoughCut) stopPlayback();
      return;
    }
    const token = ++pendingPlayToken;
    video.pause();
    video.hidden = false;
    $("#player-placeholder").hidden = true;
    if (currentVideoSourceId !== src.id) {
      video.src = src.url;
      currentVideoSourceId = src.id;
      const ok = await waitForMetadata(video, token);
      if (!ok) return;
    } else if (!Number.isFinite(video.duration)) {
      const ok = await waitForMetadata(video, token);
      if (!ok) return;
    }
    if (token !== pendingPlayToken) return;
    if (start >= video.duration) {
      say(`Timestamp ${start.toFixed(2)}s exceeds ${src.name} duration.`, "error");
      if (isRoughCut) stopPlayback();
      return;
    }
    video.currentTime = Math.max(0, start);
    stopAt = Math.min(end, video.duration);
    try {
      await video.play();
    } catch {
      say("Browser could not start playback for this file.", "error");
      if (isRoughCut) stopPlayback();
    }
  }

  video.ontimeupdate = () => {
    if (stopAt === null) return;
    if (video.currentTime >= stopAt - 0.02) {
      if (roughCutQueue) {
        const nextPos = roughCutPos + 1;
        if (nextPos < roughCutQueue.length) {
          roughCutPos = nextPos;
          const next = roughCutQueue[nextPos];
          $("#timeline-status").textContent = `Playing S${next.sectionIndex + 1} (${next.sourceName})…`;
          playRange(getSource(next.sourceId), next.start, next.end, true);
        } else {
          stopPlayback();
          $("#timeline-status").textContent = "Rough cut finished.";
        }
      } else if (loopEnabled) {
        const eff = effectiveRangeForActive();
        if (eff) video.currentTime = eff.start;
      } else {
        stopPlayback();
      }
    }
  };

  video.onerror = () => {
    if (currentVideoSourceId) {
      say("This browser cannot decode this recording format. Try MP4 (H.264/AAC), WebM, or WAV.", "error");
    }
  };

  // Transport controls
  $("#play-take").onclick = () => {
    const r = rows[current];
    const take = r?.takes[activeTakeIndex];
    const eff = effectiveRangeForActive();
    if (!take || !eff) return;
    playRange(getSource(take.sourceId), eff.start, eff.end);
  };
  $("#stop-play").onclick = stopPlayback;
  $("#loop-take").onclick = () => {
    loopEnabled = !loopEnabled;
    $("#loop-take").setAttribute("aria-pressed", String(loopEnabled));
  };
  $("#nudge-back").onclick = () => { video.currentTime = Math.max(0, video.currentTime - 1); };
  $("#nudge-fwd").onclick = () => { if (Number.isFinite(video.duration)) video.currentTime = Math.min(video.duration, video.currentTime + 1); };
  $("#prev-section").onclick = () => selectSection(current - 1);
  $("#next-section").onclick = () => selectSection(current + 1);
  $("#prev-take").onclick = () => {
    if (activeTakeIndex > 0) { activeTakeIndex--; renderCenter(); renderRightPanel(); }
  };
  $("#next-take").onclick = () => {
    if (rows[current] && activeTakeIndex < rows[current].takes.length - 1) {
      activeTakeIndex++;
      renderCenter();
      renderRightPanel();
    }
  };
  $("#toggle-select").onclick = () => chooseTake(activeTakeIndex);

  $("#reconnect-media").onchange = (e) => {
    const f = e.target.files[0];
    if (!f) return;
    e.target.value = "";
    const take = rows[current]?.takes[activeTakeIndex];
    const src = take ? getSource(take.sourceId) : null;
    if (!src) return;
    attachMediaToSource(src, f);
    renderSources();
    renderAllReview();
    say(`Reconnected ${f.name} to ${src.name}.`, "ok");
  };

  document.querySelectorAll("[data-trim]").forEach((b) => {
    b.onclick = () => {
      const eff = effectiveRangeForActive();
      if (!eff) return;
      const delta = Number(b.dataset.delta);
      if (b.dataset.trim === "in") applyTrim(eff.start + delta, eff.end);
      else applyTrim(eff.start, eff.end + delta);
    };
  });
  $("#in-input").onchange = () => {
    const eff = effectiveRangeForActive();
    if (!eff) return;
    applyTrim(Number($("#in-input").value), eff.end);
  };
  $("#out-input").onchange = () => {
    const eff = effectiveRangeForActive();
    if (!eff) return;
    applyTrim(eff.start, Number($("#out-input").value));
  };
  $("#reset-trim").onclick = () => {
    if (!picks[current]) return;
    const { trimStart, trimEnd, ...rest } = picks[current];
    picks[current] = rest;
    renderAllReview();
  };
  $("#review-note").oninput = () => {
    if (!picks[current]) return;
    picks[current] = { ...picks[current], note: $("#review-note").value };
  };
  $("#mark-reviewed").onchange = () => {
    if (!picks[current]) return;
    picks[current] = { ...picks[current], reviewed: $("#mark-reviewed").checked };
    renderLeftPanel();
  };

  // Filters
  document.querySelectorAll(".chip[data-filter]").forEach((chip) => {
    chip.onclick = () => {
      sectionFilter = chip.dataset.filter;
      document.querySelectorAll(".chip[data-filter]").forEach((c) => c.classList.toggle("active", c === chip));
      renderLeftPanel();
    };
  });

  // Rough cut sequential playback
  $("#play-rough-cut").onclick = () => {
    try {
      const clips = E.planMulti(rows, picks, sources, { allowPartial: true });
      if (!clips.length) return say("Select at least one take first.", "error");
      const missingMedia = clips.find((c) => !getSource(c.sourceId)?.url);
      if (missingMedia) {
        return say(`Attach "${missingMedia.fileName}" (${missingMedia.sourceName}) to play the rough cut.`, "error");
      }
      roughCutQueue = clips;
      roughCutPos = 0;
      const first = clips[0];
      $("#timeline-status").textContent = `Playing S${first.sectionIndex + 1} (${first.sourceName})…`;
      playRange(getSource(first.sourceId), first.start, first.end, true);
    } catch (err) {
      say(err.message, "error");
    }
  };
  $("#stop-rough-cut").onclick = stopPlayback;

  // Downloads helper
  function download(filename, content, type = "text/plain") {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([content], { type }));
    a.download = filename;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  }

  function runExport(kind) {
    try {
      const clips = E.planMulti(rows, picks, sources);
      const fps = $("#export-fps").value;
      if (kind === "json") {
        download("takesift-cut-list-v2.json", JSON.stringify(E.exportCutListV2(clips, sources), null, 2), "application/json");
        say("Exported multi-source cut list v2 JSON (no private file paths included).", "ok");
      } else if (kind === "cuefold") {
        download("takesift-cuefold.json", JSON.stringify(E.exportCueFold(clips), null, 2), "application/json");
        say("Exported CueFold-compatible cuefold/1 JSON using timeline-relative timestamps.", "ok");
      } else if (kind === "srt") {
        download("rough-cut.srt", E.exportSRT(clips), "text/plain");
        say("Exported synchronized rough-cut SRT using selected spoken text.", "ok");
      } else if (kind === "ffconcat") {
        download("takes.ffconcat", E.exportFFconcat(clips, sources), "text/plain");
        say("Exported FFconcat list. Place beside source recordings sharing the listed basenames.", "ok");
      } else if (kind === "ffmpeg-script") {
        download("render-rough-cut.txt", E.exportFFmpegScript(clips, { fps: Number(fps) || 30, sources }), "text/plain");
        say("Exported multi-source FFmpeg filter_complex command (handles mixed resolutions & frame rates).", "ok");
      } else if (kind === "fcpxml") {
        const mediaDir = ($("#export-media-dir")?.value || "").trim();
        download("takesift-timeline.fcpxml", E.exportFCPXML(clips, sources, { fps, mediaDir }), "application/xml");
        say(
          mediaDir
            ? "Exported FCPXML 1.9 timeline with <media-rep> paths (never saved in sessions). For timeline markers, use CueFold EDL."
            : "Exported FCPXML 1.9 timeline (basename-only URIs). Relink media in Resolve, or enter an optional Media folder path above for auto-import.",
          "ok",
        );
      }
    } catch (err) {
      say(err.message, "error");
    }
  }

  $("#export-json").onclick = () => runExport("json");
  $("#export-cuefold").onclick = () => runExport("cuefold");
  $("#export-srt").onclick = () => runExport("srt");
  $("#export-ffconcat").onclick = () => runExport("ffconcat");
  $("#export-ffmpeg-script").onclick = () => runExport("ffmpeg-script");
  $("#export-fcpxml").onclick = () => runExport("fcpxml");

  // Save / Open Session (v2 + v1 backward compat)
  $("#save-session").onclick = () => {
    try {
      const data = E.sessionV2({
        script: $("#script").value,
        sources,
        rows,
        picks,
        current,
        ui: { filter: sectionFilter, activeTakeIndex },
      });
      download("takesift-session.json", JSON.stringify(data, null, 2), "application/json");
      say("Session v2 saved locally. Script, transcripts, selections, trims, and notes are stored — no media or file paths.", "ok");
    } catch (err) {
      say("Could not save session: " + err.message, "error");
    }
  };

  $("#open-session").onchange = async (e) => {
    const f = e.target.files[0];
    if (!f) return;
    e.target.value = "";
    try {
      if (f.size > E.SESSION_LIMIT) throw Error("Session file is too large.");
      const raw = JSON.parse(await f.text());
      const restoredRaw = E.restoreSession(raw);
      const restored = restoredRaw.version === 2 ? restoredRaw : E.upgradeV1ToV2(restoredRaw);
      if ((sources.length || $("#script").value.trim()) && !confirm("Replace the current work with this session?")) return;
      detachAllMedia();
      clearReview();
      pendingRelinks = [];
      $("#script").value = restored.script;
      sources = restored.sources.map((s) => ({
        ...s,
        expectedDuration: Number.isFinite(s.duration) && s.duration > 0 ? s.duration : null,
        mediaDuration: null,
        durationMismatch: null,
        url: "",
        file: null,
        cueCount: countCuesSafe(s.captions),
        editingCaptions: false,
      }));
      rows = restored.rows;
      picks = restored.picks;
      current = restored.current;
      sectionFilter = restored.ui?.filter || "all";
      activeTakeIndex = restored.ui?.activeTakeIndex || 0;
      document.querySelectorAll(".chip[data-filter]").forEach((c) => c.classList.toggle("active", c.dataset.filter === sectionFilter));
      updateScriptCount();
      renderSources();
      if (rows.length) {
        $("#input-panel").open = false;
        $("#review").hidden = false;
        populateSourceFilter();
        renderAllReview();
      } else {
        $("#input-panel").open = true;
      }
      const upgraded = restoredRaw.version !== 2 ? " (upgraded from v1 session)" : "";
      say(`Session opened${upgraded}. Reconnect recordings under 01 / SOURCES or in the preview bar to listen.`, "ok");
    } catch (err) {
      say("Could not open session. " + err.message, "error");
    }
  };

  // Shortcuts dialog & global hotkeys
  const dlg = $("#shortcuts-dialog");
  $("#shortcuts-btn").onclick = () => dlg.showModal();
  $("#close-shortcuts").onclick = () => dlg.close();

  document.addEventListener("keydown", (e) => {
    const tag = e.target.tagName;
    if (tag === "TEXTAREA" || tag === "INPUT" || tag === "SELECT" || dlg.open) return;
    if (!rows.length) return;
    if (e.key === "j" || e.key === "ArrowDown") {
      e.preventDefault();
      selectSection(current + 1);
    } else if (e.key === "k" || e.key === "ArrowUp") {
      e.preventDefault();
      selectSection(current - 1);
    } else if (e.key === "]") {
      e.preventDefault();
      $("#next-take").click();
    } else if (e.key === "[") {
      e.preventDefault();
      $("#prev-take").click();
    } else if (e.key === " ") {
      e.preventDefault();
      if (video.paused) $("#play-take").click();
      else stopPlayback();
    } else if (e.key.toLowerCase() === "c") {
      e.preventDefault();
      chooseTake(activeTakeIndex);
    } else if (e.key.toLowerCase() === "p") {
      e.preventDefault();
      $("#play-rough-cut").click();
    } else if (e.key === "?") {
      e.preventDefault();
      if (dlg.open) dlg.close();
      else dlg.showModal();
    }
  });

  // Initial render
  updateScriptCount();
  renderSources();
})();
