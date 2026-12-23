"use strict";
const $ = (s) => document.querySelector(s),
  v = $("video"),
  E = TakeSift;
const sample = [
  "The library opens at nine.",
  "You can borrow 12 books at a time.",
  "You don't need a card to visit.",
  "Bring a friend this Saturday.",
];
const speech = [
  "The library opens at night.",
  sample[0],
  sample[1].replace("12", "20"),
  sample[2].replace("don't ", ""),
  sample[1],
  sample[2],
  sample[3].replace("Saturday", "Sunday"),
  sample[0],
  sample[3],
];
let rows = [],
  picks = [],
  current = 0,
  until = null,
  url = "";
function say(s, error = false) {
  $("#msg").textContent = s;
  $("#msg").className = error ? "error" : "";
}
function stop() {
  v.pause();
  until = null;
}
function reset() {
  stop();
  rows = [];
  picks = [];
  current = 0;
  $("#review").hidden = true;
  say("");
}
function stamp(t) {
  const ms = Math.round(t * 1000);
  return (
    String(Math.floor(ms / 3600000)).padStart(2, "0") +
    new Date(ms % 3600000).toISOString().slice(13, 23)
  );
}
function el(tag, s) {
  const n = document.createElement(tag);
  n.textContent = s;
  return n;
}
function button(s, fn) {
  const b = el("button", s);
  b.onclick = fn;
  return b;
}
function detach() {
  stop();
  v.removeAttribute("src");
  v.load();
  URL.revokeObjectURL(url);
  url = "";
  $("#media").value = "";
  $("#player").hidden = true;
  if (rows.length) render();
}
$("#remove").onclick = detach;
$("#example").onclick = () => {
  if (
    ($("#script").value || $("#subs").value || url) &&
    !confirm("Replace the current session with the example?")
  )
    return;
  reset();
  detach();
  $("#script").value = sample.join("\n");
  $("#subs").value = speech
    .map((s, i) =>
      [
        i + 1,
        stamp(i * 5).replace(".", ",") +
          " --> " +
          stamp(i * 5 + 3.2).replace(".", ","),
        s,
      ].join("\n"),
    )
    .join("\n\n");
  find();
  say(
    "Fictional example · Two readings of the opening match exactly. Choose one, then check the changed number on line 2.",
  );
};
function find() {
  reset();
  try {
    rows = E.rank($("#script").value, E.parse($("#subs").value));
    picks = rows.map(() => null);
    $("#input").open = false;
    $("#review").hidden = false;
    render();
  } catch (e) {
    say(e.message, true);
  }
}
$("#match").onclick = find;
for (const box of [$("#script"), $("#subs")]) box.oninput = reset;
$("#captions").onchange = async (e) => {
  const f = e.target.files[0];
  if (!f) return;
  e.target.value = "";
  if (f.size > 2000000)
    return say("Please use a caption file smaller than 2 MB.", true);
  try {
    const s = await f.text();
    E.parse(s);
    reset();
    $("#subs").value = s;
  } catch (e) {
    say(e.message, true);
  }
};
$("#media").onchange = (e) => {
  const file = e.target.files[0];
  if (!file) return;
  stop();
  URL.revokeObjectURL(url);
  url = URL.createObjectURL(file);
  v.src = url;
  $("#player").hidden = false;
  say("Recording attached. Check caption timing before exporting.");
  if (rows.length) render();
};
v.onerror = () => {
  if (url) say("This browser cannot play the recording. Try MP4 or WAV.", true);
};
v.ontimeupdate = () => {
  if (until !== null && v.currentTime >= until) stop();
};
async function play(t) {
  stop();
  if (!Number.isFinite(v.duration) || t.start >= v.duration)
    return say("Check the recording duration and caption timing.", true);
  v.currentTime = t.start;
  until = t.end;
  try {
    await v.play();
  } catch {
    say("Could not play this clip.", true);
  }
}
function choose(i) {
  stop();
  const t = rows[current].takes[i];
  const conflict = rows.findIndex(
    (r, k) =>
      current !== k && picks[k] != null && E.overlaps(t, r.takes[picks[k]]),
  );
  if (conflict >= 0)
    return say(
      "This overlaps your pick for line " +
        (conflict + 1) +
        ". Clear that pick first.",
      true,
    );
  picks[current] = picks[current] === i ? null : i;
  say("");
  render();
}
function render() {
  const nav = $("nav"),
    cards = $("#cards"),
    r = rows[current];
  nav.replaceChildren();
  cards.replaceChildren();
  rows.forEach(({ line }, k) => {
    const b = button(
      (picks[k] != null ? "✓ " : String(k + 1).padStart(2, "0") + "  ") + line,
      () => {
        stop();
        current = k;
        say("");
        render();
      },
    );
    b.setAttribute("aria-current", String(current === k));
    nav.append(b);
  });
  $("#line").textContent = r.line;
  $("#hint").textContent = !r.takes.length
    ? "No close match. Check captions or split the script line."
    : (url ? "Preview each option. " : "Attach a recording to listen. ") +
      "Scores measure word overlap only.";
  r.takes.forEach((t, i) => {
    const card = el("div", ""),
      top = el("div", ""),
      actions = el("div", ""),
      active = picks[current] === i;
    card.className = "take" + (active ? " chosen" : "");
    top.className = "bar";
    top.append(
      el("time", stamp(t.start) + " – " + stamp(t.end)),
      el("b", Math.round(t.score * 100) + "% match"),
    );
    card.append(top, el("p", t.text));
    for (const f of t.flags) card.append(el("span", f));
    if (r.takes.filter((o) => o.score === t.score).length > 1)
      card.append(el("span", "Tied score · review"));
    if (url) actions.append(button("▶ Preview", () => play(t)));
    actions.append(
      button(active ? "✓ Clear pick" : "Choose take", () => choose(i)),
    );
    card.append(actions);
    cards.append(card);
  });
  const n = picks.filter((i) => i != null).length;
  $("#progress").textContent = n + " / " + rows.length + " selected";
  $("#total").textContent =
    rows
      .reduce((s, r, k) => {
        const t = r.takes[picks[k]];
        return t ? s + t.end - t.start : s;
      }, 0)
      .toFixed(2) + " s selected";
  $("#json").disabled = $("#ff").disabled = n !== rows.length;
}
function save(ff) {
  try {
    const cuts = E.plan(rows, picks);
    if (
      url &&
      (!Number.isFinite(v.duration) ||
        cuts.some((t) => t.end > v.duration + 0.05))
    )
      throw Error("Selected captions extend beyond this recording.");
    const a = el("a", "");
    a.href = URL.createObjectURL(
      new Blob([ff ? E.concat(cuts) : JSON.stringify(cuts, null, 2)], {
        type: "text/plain",
      }),
    );
    a.download = ff ? "takes.ffconcat" : "takes.json";
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
    say(
      ff
        ? "Place takes.ffconcat beside a copy of your recording named source.mp4. See README for the command."
        : "Saved cut list in script order.",
    );
  } catch (e) {
    say(e.message, true);
  }
}
$("#json").onclick = () => save(false);
$("#ff").onclick = () => save(true);
$("#save-session").onclick = () => {
  try {
    const data = E.session($("#script").value, $("#subs").value, rows, picks, current);
    const a = el("a", "");
    a.href = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }));
    a.download = "takesift-session.json";
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
    say("Session saved locally. It includes script and captions, but no recording.");
  } catch (e) { say(e.message, true); }
};
$("#open-session").onchange = async (e) => {
  const f = e.target.files[0];
  if (!f) return;
  e.target.value = "";
  try {
    if (f.size > E.SESSION_LIMIT) throw Error("Session file is too large.");
    const restored = E.restoreSession(JSON.parse(await f.text()));
    if (($("#script").value || $("#subs").value || url) &&
        !confirm("Replace the current work with this session?")) return;
    reset();
    detach();
    $("#script").value = restored.script;
    $("#subs").value = restored.captions;
    rows = restored.rows;
    picks = restored.picks;
    current = restored.current;
    $("#input").open = !rows.length;
    if (rows.length) {
      $("#review").hidden = false;
      render();
    }
    say("Session opened. Expand Script & timed captions and choose Attach recording to preview the original recording.");
  } catch (e) { say("Could not open session. " + e.message, true); }
};
