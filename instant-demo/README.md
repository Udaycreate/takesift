# Instant editing demo

Try TakeSift and CueFold with fictional library readings. Select a caption match, download the cut list or open the actual selections in CueFold. CueFold previews subtitles and can retime an edit. No files or accounts are required.

Direct entries are `index.html#takesift` and `index.html#cuefold`. Reset restores the example. All processing stays in the browser.

## Build and preview

With Node 22 or later, run from the repository root

```sh
node instant-demo/build.cjs
python -m http.server 8080 --directory instant-demo/site
```

Open http://localhost:8080/ or open `instant-demo/site/preview.html` directly. The standalone file also supports the two hash entries.

Run `node --test` for the core tests and `node instant-demo/browser-qa.cjs` for the optional Chromium smoke test. Set `CHROME_BIN` to a Chromium executable if needed. Set `SCREENSHOT_PATH` to save the narrow screenshot.

## Deployment

Build with Node 22 and publish the contents of `instant-demo/site` as a GitHub Pages artifact. Asset URLs are relative and work under a project subpath. Preserve any existing Pages configuration and deployment workflow when reviewing the change.

## Source revisions

TakeSift engine from public main `2e8982068966b25cb39c439f3b5b3b51cf2a131b`, under the repository LICENSE. CueFold core from public main `2bbd8b5952c5a026b5a284ed19c9db74dfc6daa4`, with license in `vendor/LICENSE-CueFold`. Refresh the vendored core and its attribution when updating it.
