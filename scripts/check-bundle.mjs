// Fails the build if the output contains something that must never ship:
// the local sign-in bypass, a secret's name in browser files, or a secret's value.
import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { parseEnv } from "node:util";

const root = path.join(import.meta.dirname, "..");
const dist = path.join(root, "dist");
const client = path.join(dist, "client");
const worker = path.join(dist, "darshan");

for (const dir of [client, worker]) {
  if (!existsSync(dir)) throw new Error(`Expected build output in ${dir}. Run vite build first.`);
}

/** @param {string} dir */
const filesIn = (dir) =>
  readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile() && !entry.name.startsWith(".dev.vars"))
    .map((entry) => path.join(entry.parentPath, entry.name));

const secretNames = Object.keys(parseEnv(readFileSync(path.join(root, ".dev.vars.example"), "utf8")));
const localVars = path.join(root, ".dev.vars");
const secretValues = existsSync(localVars)
  ? Object.values(parseEnv(readFileSync(localVars, "utf8"))).filter((value) => value !== undefined && value.length >= 6)
  : [];

/** @type {string[]} */
const problems = [];

for (const file of filesIn(dist)) {
  const text = readFileSync(file, "latin1");
  const name = path.relative(root, file);
  if (text.includes("DEV_USER_EMAIL")) problems.push(`${name}: contains the local sign-in bypass`);
  if (file.startsWith(client + path.sep)) {
    for (const secret of secretNames) if (text.includes(secret)) problems.push(`${name}: names the secret ${secret}`);
    if (file.endsWith(".map")) problems.push(`${name}: source map in the public files`);
  }
  // Report the file only. Printing the value would put it in the CI log.
  if (secretValues.some((value) => text.includes(/** @type {string} */ (value)))) problems.push(`${name}: contains a value from .dev.vars`);
}
for (const file of readdirSync(client, { recursive: true })) {
  if (path.basename(String(file)).startsWith(".dev.vars")) problems.push(`dist/client/${String(file)}: secrets file in the public files`);
}

if (problems.length > 0) {
  console.error(`Bundle check failed:\n${problems.map((problem) => `  - ${problem}`).join("\n")}`);
  process.exit(1);
}
console.log(`Bundle check passed: ${filesIn(dist).length} files, no sign-in bypass and no secrets.`);
