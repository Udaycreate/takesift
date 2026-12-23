# TakeSift

Turn repeated readings into a rough cut. Give TakeSift your script and timed captions from one recording. Compare the takes for each line, listen to the recording locally, then export your choices in script order.

**[Download TakeSift.html](https://github.com/Udaycreate/takesift/releases/latest/download/TakeSift.html)** · [Source bundle](dist/TakeSift.html) · [Example captions](examples/takes.srt)  [Try in your browser](https://udaycreate.github.io/takesift/#takesift).

Open the downloaded file in a modern browser and click **Load example**. The fictional library announcement has two identical openings. On line 2, a take changes 12 books to 20. On line 3, a missing “don't” reverses the meaning. The example is text only.

![TakeSift showing two readings of a library rule and flagging a changed number](preview.png)

## Use your own material

1. Paste a script with one short section per line. Open the corresponding UTF-8 SRT or WebVTT captions in time order. Use the same zero point for both the recording and captions.
2. Optionally attach the recording for local preview. Click **Find takes**. The app uses your existing captions and does no transcription.
3. Select each line, listen to candidate takes and pick one. Clear a pick to reuse its range elsewhere. If nothing matches, split the line or correct the captions. Editing inputs clears selections.
4. Use **Save session** to download a versioned JSON file before closing or refreshing. **Open session** restores the script, captions, picks and current line after validation. Attach the original recording again under **Script & timed captions** to preview takes. Recordings and file paths are never saved in the session.
5. Export the cut list JSON for CueFold or an FFconcat list for FFmpeg when every line has a pick. Session files and cut lists contain private script or caption text and timings. Keep them secure and review them before sharing. The app has no network dependencies or automatic session storage.

## Render a draft

Place the exported `takes.ffconcat` alongside a copy of the original named `source.mp4`. For a file with one audio and one video track starting at zero, run this in that directory with FFmpeg installed.

```sh
ffmpeg -copyts -segment_time_metadata 1 -f concat -safe 1 -i takes.ffconcat -vf "select=concatdec_select" -af "aselect=concatdec_select" -fps_mode vfr -c:v libx264 -c:a aac rough.mp4
```

The filters discard extra frames decoded around seek points. Stream copying can leak neighbouring footage. Check the first and last words of each cut. Subtitle boundaries and browser preview stops are approximate. Keep the original.

## How matching works

TakeSift joins up to four adjacent captions across gaps of at most 1.5 seconds. It shortlists up to 160 ranges per line using shared distinct tokens relative to combined length. It scores ordered word matches using twice the longest common subsequence length divided by the combined word count. It keeps up to eight non-overlapping alternatives above or at 45%. A score is a text similarity measure. It cannot tell a rehearsal from a final performance.

Digit and English negation checks are heuristics. Spelled-out numbers, changed meaning, speaker changes and transcription errors can slip through. Text without word spaces has limited matching support. Use up to 150 lines, 3,000 cues and 100 tokens per line or candidate. Every line needs a pick and picks cannot overlap. This first version handles one recording at a time.

## Develop

Use Node.js 22 or later. No package install required.

```sh
node --test
node build.js
```

For an optional offline browser smoke test, run `node tools/browser-smoke.cjs` after building. It uses Chrome or Edge on Windows, or the Chromium executable specified by `CHROME_BIN`. It opens the standalone file with a temporary browser profile and checks partial session saving, invalid input handling and recording detachment.

Edit `engine.js`, `app.js`, `index.html` or `style.css`, then rebuild and commit `dist/TakeSift.html`. For a browser smoke test, open the build and choose takes beginning at 35, 20, 25 and 40 seconds in the example. Expect a 12.80-second cut in that order. Check that the number and negation warnings appear and the exported JSON retains both the script and spoken text.

Bug reports and pull requests are welcome. Please include a minimal invented caption sample, the expected result and what happened. Keep private recordings and transcripts out of issues.

MIT licensed. Developed with assistance from OpenAI Codex.
