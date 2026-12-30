// Builds the site as plain files for Loopia's web hosting. Output: dist-loopia/
import { spawnSync } from "node:child_process";
import { cpSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const output = path.join(root, "dist-loopia");

rmSync(output, { recursive: true, force: true });

const nextBin = createRequire(import.meta.url).resolve("next/dist/bin/next");
const build = spawnSync(process.execPath, [nextBin, "build"], {
  cwd: root,
  stdio: "inherit",
  env: { ...process.env, BUILD_TARGET: "loopia" },
});
if (build.status !== 0) process.exit(build.status ?? 1);

// .htaccess and the PHP booking script.
cpSync(path.join(root, "loopia", "public_html"), output, { recursive: true });

// The script accepts the same services and times as the form offers.
const source = readFileSync(path.join(root, "lib", "content.ts"), "utf8");
const js = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.ESNext } }).outputText;
const { bookingServices, timeSlots } = await import(
  `data:text/javascript;base64,${Buffer.from(js).toString("base64")}`
);

const phpList = (items) =>
  `[${items.map((item) => `'${item.replaceAll("\\", "\\\\").replaceAll("'", "\\'")}'`).join(", ")}]`;

writeFileSync(
  path.join(output, "api", "booking-options.php"),
  `<?php
// Generated from lib/content.ts by npm run build:loopia.
return ['services' => ${phpList(bookingServices)}, 'times' => ${phpList(timeSlots)}];
`,
);

console.log(`\nDone. Upload the contents of ${output} to public_html. See loopia/README.md.`);
