"use strict";
const TakeSiftDemos = (() => {
  function fmt(sec) {
    const ms = Math.round(sec * 1000);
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
  function makeSrt(entries) {
    return entries
      .map((e, i) => `${i + 1}\n${fmt(e.start)} --> ${fmt(e.end)}\n${e.text}`)
      .join("\n\n");
  }

  // Fictional multi-recording educational script: "How Solar Microgrids Work"
  // Deliberately exercises:
  // - Identical timestamps (0.000–3.600) in different recordings
  // - Repeated exact readings across recordings (rehearsal vs final choice)
  // - Incorrect digits (12 -> 20, 30 -> 13)
  // - Missing negation ("don't need" -> "need")
  // - Repeated phrase / false start
  // - Filler words ("um", "uh")
  // - Sentence split across two caption cues
  const MULTI_SCRIPT = [
    "Solar microgrids keep local lights on when the main grid fails.",
    "One shared battery can power 12 households through the night.",
    "You don't need diesel generators for short evening outages.",
    "Smart inverters switch over in less than 30 milliseconds.",
    "Communities track daily solar output on a simple wall display.",
    "Clean backup power works best when neighbors plan it together.",
  ].join("\n");

  const MULTI_SOURCES = [
    {
      id: "src_main",
      name: "Studio Main",
      fileName: "studio-main.mp4",
      captionName: "studio-main.srt",
      duration: 28,
      captions: makeSrt([
        // Identical timestamp 0.000–3.600 as Studio Pickup!
        { start: 0.0, end: 3.6, text: "Solar microgrids keep local lights on when the main grid fails." },
        // Incorrect number: 12 -> 20
        { start: 4.5, end: 8.1, text: "One shared battery can power 20 households through the night." },
        // False start / repeated phrase
        { start: 9.2, end: 13.4, text: "One shared battery one shared battery can power 12 households through the night." },
        // Missing negation ("don't")
        { start: 14.5, end: 18.0, text: "You need diesel generators for short evening outages." },
        // Filler words
        { start: 19.0, end: 22.8, text: "Um, smart inverters switch over in, uh, less than 30 milliseconds." },
        // Split across two caption cues (clean ending reading)
        { start: 23.8, end: 25.4, text: "Clean backup power works best" },
        { start: 25.6, end: 27.6, text: "when neighbors plan it together." },
      ]),
    },
    {
      id: "src_pickup",
      name: "Studio Pickup",
      fileName: "studio-pickup.mp4",
      captionName: "studio-pickup.srt",
      duration: 22,
      captions: makeSrt([
        // Same 0.000–3.600 timestamp as Studio Main — exact reading tie!
        { start: 0.0, end: 3.6, text: "Solar microgrids keep local lights on when the main grid fails." },
        // Clean take for line 2
        { start: 4.8, end: 8.3, text: "One shared battery can power 12 households through the night." },
        // Clean take for line 3
        { start: 9.4, end: 12.9, text: "You don't need diesel generators for short evening outages." },
        // Wrong number: 30 -> 13
        { start: 14.0, end: 17.5, text: "Smart inverters switch over in less than 13 milliseconds." },
        // Alternate reading of line 5 (minor word diff: "phone" vs "wall")
        { start: 18.2, end: 21.8, text: "Communities track daily solar output on a simple phone display." },
      ]),
    },
    {
      id: "src_vo",
      name: "Desk Voiceover",
      fileName: "desk-voiceover.mp4",
      captionName: "desk-voiceover.srt",
      duration: 16,
      captions: makeSrt([
        // Exact clean take for line 4
        { start: 0.5, end: 4.0, text: "Smart inverters switch over in less than 30 milliseconds." },
        // Exact clean take for line 5
        { start: 5.0, end: 8.7, text: "Communities track daily solar output on a simple wall display." },
        // Partial reading of line 6
        { start: 9.6, end: 11.4, text: "Clean backup power works best." },
        // Exact alternate take of line 6
        { start: 12.0, end: 15.6, text: "Clean backup power works best when neighbors plan it together." },
      ]),
    },
  ];

  // Classic v0.2.0 single-recording library demo
  const CLASSIC_SCRIPT = [
    "The library opens at nine.",
    "You can borrow 12 books at a time.",
    "You don't need a card to visit.",
    "Bring a friend this Saturday.",
  ].join("\n");

  const CLASSIC_SPEECH = [
    "The library opens at night.",
    "The library opens at nine.",
    "You can borrow 20 books at a time.",
    "You need a card to visit.",
    "You can borrow 12 books at a time.",
    "You don't need a card to visit.",
    "Bring a friend this Sunday.",
    "The library opens at nine.",
    "Bring a friend this Saturday.",
  ];

  const CLASSIC_SOURCES = [
    {
      id: "src_1",
      name: "Library Recording",
      fileName: "source.mp4",
      captionName: "takes.srt",
      duration: 45,
      captions: makeSrt(
        CLASSIC_SPEECH.map((text, i) => ({
          start: i * 5,
          end: i * 5 + 3.2,
          text,
        })),
      ),
    },
  ];

  return {
    multi: {
      title: "Solar Microgrids (3 recordings, 6 sections)",
      script: MULTI_SCRIPT,
      sources: MULTI_SOURCES,
    },
    classic: {
      title: "Library Announcement (classic v0.2.0 demo)",
      script: CLASSIC_SCRIPT,
      sources: CLASSIC_SOURCES,
    },
  };
})();
if (typeof module !== "undefined") module.exports = TakeSiftDemos;
