// Uploads dist-loopia to Loopia over encrypted FTP, using the curl that is part
// of Windows. Run: npm run upload:loopia
//
// You type the FTP password when asked. It goes to curl on its standard input,
// so it is never written to disk or shown in the list of running programs.
import { spawn } from "node:child_process";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { createInterface } from "node:readline";
import { Writable } from "node:stream";
import { fileURLToPath } from "node:url";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const dist = path.join(root, "dist-loopia");
const mailConfig = path.join(root, "loopia", "booking-config.php");
const host = "ftpcluster.loopia.se";
const user = process.env.LOOPIA_FTP_USER || "whitevelvet";
const site = "white-velvet.se";
const curlPath =
  process.platform === "win32" ? path.join(process.env.SystemRoot, "System32", "curl.exe") : "curl";

function ask(question, { hidden = false } = {}) {
  return new Promise((resolve) => {
    let muted = false;
    const output = new Writable({
      write(chunk, encoding, done) {
        if (!muted) process.stdout.write(chunk, encoding);
        done();
      },
    });
    const prompt = createInterface({ input: process.stdin, output, terminal: true });
    prompt.on("SIGINT", () => process.exit(130));
    prompt.question(question, (answer) => {
      prompt.close();
      if (hidden) process.stdout.write("\n");
      resolve(answer);
    });
    muted = hidden;
  });
}

function fail(message) {
  console.error(`\n${message}`);
  process.exit(1);
}

const quote = (value) => `"${value.replaceAll("\\", "\\\\").replaceAll('"', '\\"')}"`;
const ftpUrl = (...parts) => `ftp://${host}/${parts.map(encodeURIComponent).join("/")}`;

function curl(password, lines, onOutput) {
  const config = [
    "silent",
    "show-error",
    "ssl-reqd",
    // With TLS 1.3, larger files failed on Loopia's server with "451 Transfer
    // aborted" (compare curl issue 13507), so stay on TLS 1.2.
    'tls-max = "1.2"',
    "globoff",
    "connect-timeout = 30",
    `user = ${quote(`${user}:${password}`)}`,
    ...lines,
  ].join("\n");

  return new Promise((resolve, reject) => {
    const child = spawn(curlPath, ["-q", "--config", "-"]);
    let output = "";
    let errors = "";
    child.stdout.on("data", (chunk) => {
      output += chunk;
      onOutput?.(String(chunk));
    });
    child.stderr.on("data", (chunk) => (errors += chunk));
    child.on("error", reject);
    child.on("close", (code) => resolve({ code, output, errors: errors.trim() }));
    child.stdin.end(`${config}\n`);
  });
}

function explain({ code, errors }) {
  const reasons = {
    6: "Could not find the server. Check your internet connection.",
    7: "Could not connect to Loopia.",
    9: "Loopia refused access to that folder.",
    28: "Loopia did not answer in time.",
    35: "The encrypted connection could not be set up.",
    60: "The server's certificate could not be verified.",
    67: "Loopia refused the username or password.",
  };
  // Keep curl's own message and the server's error replies. Never anything sent.
  const details = errors
    .split(/\r?\n/)
    .filter((line) => /^(curl:|< [45]\d\d)/.test(line))
    .slice(-6)
    .join("\n");
  return `${reasons[code] ?? "The transfer failed."}\n${details}`;
}

async function list(password, ...folder) {
  const result = await curl(password, [`url = ${quote(ftpUrl(...folder, ""))}`, 'request = "LIST -a"']);
  if (result.code !== 0) fail(explain(result));
  return result.output
    .split(/\r?\n/)
    .map((line) => line.split(/\s+/).slice(8).join(" ").replace(/ -> .*$/, ""))
    .filter((name) => name && name !== "." && name !== "..");
}

if (!existsSync(path.join(dist, "index.html"))) {
  fail("The dist-loopia folder is missing. Run: npm run build:loopia");
}

const uploads = readdirSync(dist, { recursive: true, withFileTypes: true })
  .filter((entry) => entry.isFile())
  .map((entry) => {
    const local = path.join(entry.parentPath, entry.name);
    return { local, remote: [site, "public_html", ...path.relative(dist, local).split(path.sep)] };
  });

// The file with the mail password goes one level above public_html.
const hasMailPassword =
  existsSync(mailConfig) && !/'smtp_pass'\s*=>\s*(''|"")/.test(readFileSync(mailConfig, "utf8"));
if (hasMailPassword) uploads.push({ local: mailConfig, remote: [site, "booking-config.php"] });

console.log(`Uploading ${uploads.length} files to ${site} as FTP user ${user}.`);
const password = await ask("FTP password (nothing shows while you type): ", { hidden: true });
if (!password) fail("No password given. Nothing was uploaded.");

async function confirm(question) {
  if ((await ask(`${question} (y/n) `)).trim().toLowerCase() !== "y") {
    fail("Stopped. Nothing was uploaded.");
  }
}

const home = await list(password);
const domainFolder = home.includes(site) ? await list(password, site) : [];
if (domainFolder.includes("public_html")) {
  const existing = await list(password, site, "public_html");
  if (existing.length) {
    console.log(`\n${site}/public_html already contains:\n  ${existing.join("\n  ")}`);
    console.log("Files with the same name will be overwritten. Nothing is deleted.");
    await confirm("Continue?");
  }
} else {
  // Loopia may not have made the folder yet for a domain that runs on Sitebuilder.
  console.log(`\nThere is no ${site}/public_html folder yet.`);
  console.log(`Your FTP account contains: ${home.join(", ") || "nothing"}`);
  await confirm("Create the folder and upload into it?");
}

const lines = [
  "ftp-create-dirs",
  "fail-early",
  "retry = 4",
  "retry-delay = 2",
  // Needed to show what the server answered if a file fails.
  "verbose",
  'write-out = "%{exitcode} %{url_effective}\\n"',
];
for (const { local, remote } of uploads) {
  lines.push(`upload-file = ${quote(local)}`, `url = ${quote(ftpUrl(...remote))}`);
}

let done = 0;
let pending = "";
const result = await curl(password, lines, (chunk) => {
  const complete = (pending + chunk).split("\n");
  pending = complete.pop();
  for (const line of complete) {
    const [code, url] = line.trim().split(" ");
    if (code === "0") {
      console.log(`[${++done}/${uploads.length}] ${decodeURIComponent(url.split(`${host}/`)[1])}`);
    }
  }
});
if (result.code !== 0) {
  fail(`${explain(result)}\n${done} of ${uploads.length} files were uploaded. Run the command again.`);
}

// Read the folders back and compare sizes, so a half-written file cannot go unnoticed.
const folders = [...new Set(uploads.map(({ remote }) => remote.slice(0, -1).join("/")))];
const check = await curl(password, [
  'request = "LIST -a"',
  'write-out = "--end of folder--\\n"',
  ...folders.map((folder) => `url = ${quote(ftpUrl(...folder.split("/"), ""))}`),
]);
if (check.code !== 0) fail(`All files were sent, but they could not be checked.\n${explain(check)}`);

const sizes = new Map();
check.output.split(/--end of folder--\r?\n/).forEach((listing, index) => {
  for (const line of listing.split(/\r?\n/)) {
    const parts = line.split(/\s+/);
    if (parts.length > 8) sizes.set(`${folders[index]}/${parts.slice(8).join(" ")}`, Number(parts[4]));
  }
});
const wrong = uploads
  .filter(({ local, remote }) => sizes.get(remote.join("/")) !== statSync(local).size)
  .map(({ remote }) => remote.join("/"));
if (wrong.length) fail(`These files are missing or incomplete on Loopia:\n  ${wrong.join("\n  ")}\nRun the command again.`);

console.log(`\nDone. ${done} files uploaded and their sizes checked.`);
console.log(
  hasMailPassword
    ? "booking-config.php is in place above public_html."
    : "Booking email is NOT set up yet: put the mail password in loopia/booking-config.php and run this again.",
);
// The password prompt leaves the keyboard input open, which would keep this running.
process.stdin.destroy();
