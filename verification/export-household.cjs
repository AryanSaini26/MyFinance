// Run from the repository root. Output is hosted separately from private accounts.
const { buildSync } = require("esbuild");
const fs = require("node:fs");
const path = require("node:path");
const assert = require("node:assert/strict");
const destination = process.argv[2] || "dist/household";
const result = buildSync({
  bundle: true,
  minify: true,
  metafile: true,
  write: false,
  platform: "browser",
  jsx: "automatic",
  tsconfig: "hosted/tsconfig.json",
  alias: { "@": path.resolve("hosted") },
  define: { "process.env.NODE_ENV": '"production"' },
  stdin: {
    resolveDir: path.resolve("hosted"),
    loader: "tsx",
    contents: `
      import {createRoot} from "react-dom/client";
      import Demo from "./finance/demo";
      const copy=document.getElementById("copy");
      if(copy){
        copy.setAttribute("aria-live","polite");
        copy.onclick=async()=>{
          try {await navigator.clipboard.writeText(document.getElementById("email").textContent);copy.textContent="Copied"}
          catch {copy.textContent="Select the address to copy"}
        };
      }
      createRoot(document.getElementById("household")).render(<Demo><a href="/demo/myfinance/">Bank sync ↗</a></Demo>);
    `,
  },
});
for (const file of Object.keys(result.metafile.inputs)) {
  assert.doesNotMatch(file, /client-api|bank-sync|\/server\/|\/app\/api\//);
}
const code = result.outputFiles[0].text;
assert.doesNotMatch(
  code,
  /fetch\(|XMLHttpRequest|localStorage|sessionStorage|\/api\//,
);
const licenses = ["react", "react-dom", "scheduler"].map((pkg) =>
  fs.readFileSync(
    path.join(path.dirname(require.resolve(pkg + "/package.json")), "LICENSE"),
    "utf8",
  ),
);
fs.mkdirSync(destination, { recursive: true });
fs.writeFileSync(
  path.join(destination, "household.js"),
  code + "\n/*! " + [...new Set(licenses)].join("\n") + " */\n",
);
const css = fs
  .readFileSync("hosted/app/demo/demo.css", "utf8")
  .replaceAll("/web-geist.woff2", "/assets/web-geist.woff2")
  .replaceAll("/favicon.svg", "/terminal/mark.svg");
fs.writeFileSync(
  path.join(destination, "household.css"),
  "html{color-scheme:dark}body{margin:0;background:var(--mf-canvas,#0d1318)}*{box-sizing:border-box}button,input{font:inherit}\n" +
    css,
);
