// Materialize the examples from the same source and lockfiles as the hosted build.
const { join, resolve } = require("node:path");
const { execFileSync } = require("node:child_process");
const { copyFileSync, cpSync } = require("node:fs");
const root = resolve(__dirname, "../../..");
const out = join(__dirname, "../public");
execFileSync(
  process.execPath,
  ["verification/export-household.cjs", join(out, "assets")],
  {
    cwd: root,
    stdio: "inherit",
  },
);
for (const asset of ["web-geist.woff2", "favicon.svg"]) {
  copyFileSync(join(root, "hosted/public", asset), join(out, asset));
}
copyFileSync(join(out, "web-geist.woff2"), join(out, "assets/web-geist.woff2"));
copyFileSync(join(out, "favicon.svg"), join(out, "assets/icon.svg"));
cpSync(join(root, "apps/web/public/payday"), join(out, "payday"), {
  recursive: true,
});
