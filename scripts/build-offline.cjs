const fs = require("node:fs");
const output = require("esbuild").buildSync({
  entryPoints: ["preview/offline.tsx"],
  tsconfig: "apps/web/tsconfig.json",
  jsx: "automatic",
  bundle: true,
  write: false,
  minify: true,
  define: { "process.env.NODE_ENV": '"production"' },
  outfile: "demo.js",
}).outputFiles;
let licenses = ["react", "react-dom", "scheduler", "zod"]
  .map(
    (m) => m + "\n" + fs.readFileSync("node_modules/" + m + "/LICENSE", "utf8"),
  )
  .join("\n");
fs.writeFileSync(
  process.argv[2] ?? "MyFinance_Workspace.html",
  `<!DOCTYPE html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>MyFinance | Workspace</title><style>body{background:#0c151e;margin:0 auto;max-width:1240px;padding:clamp(6px,2vw,30px)}button,input{font:inherit}${output.find((x) => x.path.endsWith(".css")).text}</style><main><noscript>Enable JavaScript to use MyFinance.</noscript></main><script>${output.find((x) => x.path.endsWith(".js")).text.replaceAll("</script", "<\\/script")}</script><!--${licenses.replaceAll("--", "- -")}--></html>`,
);
