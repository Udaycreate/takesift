"use strict";
const fs = require("node:fs");
const path = require("node:path");
const out = path.join(__dirname, "site");
fs.mkdirSync(path.join(out, "vendor"), { recursive: true });
for (const f of ["index.html", "style.css", "demo.js", "vendor/cuefold.js", "vendor/LICENSE-CueFold"]) {
  fs.copyFileSync(path.join(__dirname, f), path.join(out, f));
}
for (const f of ["engine.js", "demos.js"]) {
  fs.copyFileSync(path.join(__dirname, "..", f), path.join(out, f));
}
const read = (f) => fs.readFileSync(path.join(out, f), "utf8").replace(/^\uFEFF/, "");
const inline = (f) => "<script>" + read(f).replace(/<\/script/gi, "<\\/script") + "</script>";
let html = read("index.html").replace(
  '<link rel="stylesheet" href="style.css">',
  () => "<style>" + read("style.css") + "</style>",
);
for (const f of ["engine.js", "demos.js", "vendor/cuefold.js", "demo.js"]) {
  html = html.replace('<script src="' + f + '"></script>', () => inline(f));
}
if (html.includes('<script src=')) throw Error("Incomplete standalone build");
fs.writeFileSync(path.join(out, "preview.html"), html);
console.log(out);
