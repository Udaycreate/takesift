"use strict";
const E = TakeSift;
const D = TakeSiftDemos.multi;
const C = CueFold;
const $ = (id) => document.getElementById(id);

const sourceClass = {
  src_main: "src-main",
  src_pickup: "src-pickup",
  src_vo: "src-vo",
};

const DEFAULT_KEEP_CSV = [
  "start,end,name",
  "0.000,5.500,Intro & battery (cuts mid-take)",
  "10.700,21.700,Inverter through close",
].join("\n");

const parsedSources = D.sources.map((s) => ({
  id: s.id,
  name: s.name,
  fileName: s.fileName,
  captionName: s.captionName,
  duration: s.duration,
  enabled: true,
  cues: E.parse(s.captions),
}));

const rows = E.rankMulti(D.script, parsedSources);
let selections = [];
let cutObj = null;
let cutText = "";
let ready = [];
let valid = false;

function el(tag, text, cls) {
  const n = document.createElement(tag);
  if (text !== undefined) n.textContent = text;
  if (cls) n.className = cls;
  return n;
}

function download(name, text, type) {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = el("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

function renderSources() {
  const wrap = $("sources");
  wrap.replaceChildren();
  for (const s of parsedSources) {
    const pill = el("span", "", "src-pill " + (sourceClass[s.id] || ""));
    pill.append(el("span", "", "src-dot"), `${s.name} (${s.fileName}, ${s.duration}s)`);
    wrap.append(pill);
  }
  const sourceDump = [
    "SCRIPT:",
    D.script,
    "",
    ...D.sources.map((s) => `--- ${s.name} (${s.captionName}) ---\n${s.captions}`),
  ].join("\n");
  $("source").textContent = sourceDump;
}

function defaultSelections() {
  // Start with one flagged pick on line 2 (wrong number: 20 vs 12) so visitors immediately
  // see TakeSift's warning flags and CueFold's review-markers workflow, plus exact ties on line 1.
  return rows.map((r, i) => {
    if (i === 1) {
      const alt = r.takes.find((t) => t.flags.length > 0);
      if (alt) return { sourceId: alt.sourceId, start: alt.start, end: alt.end };
    }
    const t = r.takes[0];
    return { sourceId: t.sourceId, start: t.start, end: t.end };
  });
}

function bestSelections() {
  return rows.map((r) => {
    const clean = r.takes.find((t) => t.score === 1 && !t.flags.length) || r.takes[0];
    return { sourceId: clean.sourceId, start: clean.start, end: clean.end };
  });
}

function showChoices() {
  const c = $("choices");
  c.replaceChildren();
  rows.forEach((r, i) => {
    const box = el("div", "", "line");
    box.append(el("h3", `${i + 1}. ${r.line}`));
    const chosen = selections[i];
    r.takes.slice(0, 4).forEach((t) => {
      const label = el("label", "", "option");
      const radio = document.createElement("input");
      radio.type = "radio";
      radio.name = "line" + i;
      radio.checked =
        Boolean(chosen) &&
        chosen.sourceId === t.sourceId &&
        chosen.start === t.start &&
        chosen.end === t.end;
      radio.onchange = () => {
        selections[i] = { sourceId: t.sourceId, start: t.start, end: t.end };
        updatePlan();
      };
      const textWrap = el("span", t.text);
      const tag = el("span", t.sourceName || t.sourceId, "src-tag " + (sourceClass[t.sourceId] || ""));
      textWrap.append(tag);
      const meta = el(
        "small",
        `${t.start.toFixed(3)}–${t.end.toFixed(3)} s · ${Math.round(t.score * 100)}% match`,
      );
      if (t.flags.length) {
        meta.append(" · ", el("span", t.flags.join(", "), "flag-warn"));
      }
      textWrap.append(meta);
      label.append(radio, textWrap);
      box.append(label);
    });
    c.append(box);
  });
  updatePlan();
}

function updatePlan() {
  try {
    const clips = E.planMulti(rows, selections, parsedSources);
    cutObj = E.exportCutListV2(clips, parsedSources);
    cutText = JSON.stringify(cutObj, null, 2);
    const info = C.cutListInfo(cutObj);
    valid = true;
    const extras = info.flaggedCount ? ` · ${info.flaggedCount} flagged` : " · 0 flagged";
    $("status").textContent =
      `TakeSift v2 cut ready · ${info.sourceCount} sources · ${info.clipCount} clips · ${(cutObj.totalDurationMs / 1000).toFixed(3)} s${extras}.`;
  } catch (e) {
    valid = false;
    cutObj = null;
    cutText = "";
    $("status").textContent = e.message;
  }
  $("json").disabled = $("transfer").disabled = !valid;
  renderCueFold();
}

function renderQA(items) {
  const bar = $("qaBar");
  bar.replaceChildren();
  if (!items.length) {
    bar.hidden = true;
    return;
  }
  const qa = C.inspect(items);
  bar.hidden = false;
  if (!qa.warnings.length) {
    bar.className = "qa-bar ok";
    bar.textContent =
      `QA: OK · ${qa.summary.total} cue${qa.summary.total === 1 ? "" : "s"}` +
      (qa.summary.maxCps ? ` · peak ${qa.summary.maxCps} cps` : "") +
      (qa.summary.maxLineLength ? ` · max ${qa.summary.maxLineLength} chars/line` : "");
    return;
  }
  bar.className = "qa-bar";
  bar.textContent =
    `QA: ${qa.summary.warningCount} warning${qa.summary.warningCount === 1 ? "" : "s"}` +
    (qa.summary.maxCps ? ` · peak ${qa.summary.maxCps} cps` : "") +
    (qa.summary.maxLineLength ? ` · max ${qa.summary.maxLineLength} chars/line` : "");
  const ul = el("ul");
  for (const w of qa.warnings.slice(0, 6)) ul.append(el("li", w.message));
  bar.append(ul);
}

function renderCueFold() {
  const p = $("preview");
  p.replaceChildren();
  ready = [];
  $("hold").hidden = true;
  $("qaBar").hidden = true;
  const changeMode = $("change").value;
  $("atWrap").hidden = changeMode === "0" || changeMode === "keep";
  $("keepBox").hidden = changeMode !== "keep";
  $("srt").disabled = $("vtt").disabled = $("edl").disabled = true;

  if (!valid || !cutText) return;

  try {
    const tsMode = $("tsMode").value === "markers" ? "markers" : "subtitles";
    const notes = C.parse(cutText, undefined, { mode: tsMode });
    let result;
    if (changeMode === "keep") {
      result = C.retimeByKeepList(notes, C.parseKeepList($("keepCsv").value), {
        allowTrimmed: $("allowTrimmed").checked,
      });
    } else {
      const delta = Number(changeMode);
      result =
        delta === 0
          ? { ready: notes, review: [], dropped: [] }
          : C.retime(notes, C.ms($("at").value.trim()), delta * 1000);
    }

    ready = result.ready;
    const dropped = result.dropped || [];
    const review = result.review || [];
    const hasClipped = review.some((n) => n.reason === "clipped");
    $("hold").hidden = !(changeMode === "keep" && (hasClipped || $("allowTrimmed").checked));

    renderQA(ready);

    for (const n of ready) {
      const card = el("div", "", "cue");
      const timeLabel = `${C.clock(n.start)} – ${C.clock(n.end)}`;
      const head = el("small", timeLabel);
      if (n.meta?.sourceName) {
        head.append(el("span", n.meta.sourceName, "src-tag " + (sourceClass[n.meta.sourceId] || "")));
      }
      if (n.meta?.clippedFromCut) {
        head.append(el("span", "Clipped", "src-tag flag-warn"));
      }
      card.append(head, el("div", n.text));
      p.append(card);
    }

    for (const n of review) {
      const card = el("div", "", "cue warn");
      card.append(
        el("small", `${C.clock(n.start)} – ${C.clock(n.end ?? n.start)} · Flagged (${n.reason || "intersects edit"})`),
        el("div", n.text),
      );
      p.append(card);
    }

    for (const n of dropped) {
      const card = el("div", "", "cue dropped");
      card.append(
        el("small", `${C.clock(n.start)} – ${C.clock(n.end)} · Dropped (outside kept ranges)`),
        el("div", n.text),
      );
      p.append(card);
    }

    const blocked = review.length > 0 || !ready.length;
    $("srt").disabled = $("vtt").disabled = blocked;
    if (!blocked) {
      try {
        C.render(ready, "edl", 30, 1);
        $("edl").disabled = false;
      } catch {
        $("edl").disabled = true;
      }
    }
  } catch (e) {
    p.append(el("p", e.message, "flag-warn"));
  }
}

function route() {
  const cue = location.hash === "#cuefold";
  $("takesift").hidden = cue;
  $("cuefold").hidden = !cue;
  $("tab-t").setAttribute("aria-current", cue ? "false" : "page");
  $("tab-c").setAttribute("aria-current", cue ? "page" : "false");
}

function reset() {
  selections = defaultSelections();
  $("tsMode").value = "subtitles";
  $("change").value = "0";
  $("at").value = "0:03.600";
  $("keepCsv").value = DEFAULT_KEEP_CSV;
  $("allowTrimmed").checked = false;
  showChoices();
}

renderSources();
$("reset").onclick = reset;
$("best").onclick = () => {
  selections = bestSelections();
  showChoices();
};
$("json").onclick = () => download("takes-v2.json", cutText, "application/json");
$("transfer").onclick = () => {
  location.hash = "cuefold";
  route();
};
$("tsMode").onchange = renderCueFold;
$("change").onchange = () => {
  $("allowTrimmed").checked = false;
  renderCueFold();
};
$("at").oninput = renderCueFold;
$("keepCsv").oninput = () => {
  $("allowTrimmed").checked = false;
  renderCueFold();
};
$("allowTrimmed").onchange = renderCueFold;
$("srt").onclick = () => download("rough-cut.srt", C.render(ready, "srt"), "application/x-subrip");
$("vtt").onclick = () => download("rough-cut.vtt", C.render(ready, "vtt"), "text/vtt");
$("edl").onclick = () => download("review-markers.edl", C.render(ready, "edl", 30, 1), "text/plain");
addEventListener("hashchange", route);
reset();
route();
