const fs = require("node:fs");
const read = (p) => fs.readFileSync(p, "utf8");
let html = read("index.html").replace(
  /<link[^>]*style\.css[^>]*>/,
  () => "<style>" + read("style.css") + "</style>",
);
for (const file of ["engine.js", "demos.js", "app.js"])
  html = html.replace(
    new RegExp('<script\\s+src="' + file + '"\\s*></script>'),
    () => "<script>" + read(file) + "</script>",
  );
if (
  html.includes('src="app.js"') ||
  html.includes('src="demos.js"') ||
  html.includes('src="engine.js"') ||
  html.includes('href="style.css"')
)
  throw Error("Build incomplete");
fs.mkdirSync("dist", { recursive: true });
fs.writeFileSync("dist/TakeSift.html", html);
console.log("Built dist/TakeSift.html (" + html.length + " bytes)");
