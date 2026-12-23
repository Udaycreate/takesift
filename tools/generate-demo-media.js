"use strict";
const fs = require("node:fs");
const path = require("node:path");
const { execFileSync } = require("node:child_process");

const outDir = path.resolve(process.argv[2] || "examples/multi-source/media");
fs.mkdirSync(outDir, { recursive: true });

const specs = [
  { file: "studio-main.mp4", duration: 28, color: "0x1f6f5b", freq: 330 },
  { file: "studio-pickup.mp4", duration: 22, color: "0x2f5ea8", freq: 440 },
  { file: "desk-voiceover.mp4", duration: 16, color: "0x9e4a1f", freq: 523 },
];

for (const s of specs) {
  const dest = path.join(outDir, s.file);
  console.log(`Generating ${s.file} (${s.duration}s)...`);
  execFileSync(
    "ffmpeg",
    [
      "-y",
      "-f", "lavfi",
      "-i", `color=c=${s.color}:s=640x360:r=30:d=${s.duration}`,
      "-f", "lavfi",
      "-i", `sine=frequency=${s.freq}:sample_rate=48000:duration=${s.duration}`,
      "-c:v", "libx264",
      "-preset", "ultrafast",
      "-crf", "28",
      "-pix_fmt", "yuv420p",
      "-c:a", "aac",
      "-b:a", "64k",
      "-shortest",
      dest,
    ],
    { stdio: "ignore" },
  );
}
console.log("Generated synthetic test media in", outDir);
