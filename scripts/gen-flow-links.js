// scripts/gen-flow-links.js
//
// Keeps the "Follow one error through the system" table in README.md up to date.
//
// HOW IT WORKS
//   1. It scans src/ and demo-service/ for comments that start with
//          FLOW STEP <number> — <TITLE>: <one short sentence>
//      (for example "FLOW STEP 4 — FINGERPRINT: clean the text first (part 1 of 2).").
//   2. For every tag it finds, it builds a link to that exact place in the code on GitHub.
//   3. It rewrites the table between these two markers in README.md:
//          <!-- FLOW-TABLE:START -->   ...   <!-- FLOW-TABLE:END -->
//
// WHY: if you add or delete lines in a file, line numbers move and hand-written links
// break. Run this after editing code and the links are correct again.
//
// RUN (from the project root):   node scripts/gen-flow-links.js

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const BLOB_URL = "https://github.com/mohitk-patwari/microops-watchtower/blob/main/";
const SCAN_DIRS = ["src", "demo-service"];
const EXTENSIONS = new Set([".ts", ".tsx", ".js"]);
const EXPECTED_STEPS = 11; // the flow has 11 steps (see README)
const CODE_LINES_AFTER_COMMENT = 8; // how much code to highlight after the comment block

// Tag format:  FLOW STEP <number> — <TITLE>: <one short sentence>
//   e.g.  "FLOW STEP 7 — DEDUP: create-or-update the incident in MongoDB (part 2 of 2)."
// Keep the sentence on the SAME line as the tag; it becomes the table text.
const TAG = /FLOW STEP (\d+) — ([A-Z][A-Z ]*[A-Z]):\s*(.*)$/;

function walk(dir, out = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === "node_modules" || entry.name === ".next") continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full, out);
    else if (EXTENSIONS.has(path.extname(entry.name))) out.push(full);
  }
  return out;
}

const isCommentLine = (line) => /^\s*(\/\/|\/\*|\*)/.test(line);

function shorten(text, max = 115) {
  const clean = text.replace(/\s*\*\/\s*$/, "").replace(/[\s.:]+$/, "").trim();
  if (clean.length <= max) return clean;
  return clean.slice(0, max).replace(/\s+\S*$/, "") + "...";
}

// Collect every tag.
const tags = [];
for (const dir of SCAN_DIRS) {
  const abs = path.join(ROOT, dir);
  if (!fs.existsSync(abs)) continue;
  for (const file of walk(abs)) {
    const rel = path.relative(ROOT, file).split(path.sep).join("/");
    const lines = fs.readFileSync(file, "utf8").split("\n");
    lines.forEach((text, i) => {
      const clean = text.replace(/^\s*(\/\/|\/\*+|\*)\s?/, "");
      const m = TAG.exec(clean);
      if (!m) return;
      // Highlight from the tag to the end of its comment block, plus a few lines of code.
      let end = i;
      while (end + 1 < lines.length && isCommentLine(lines[end + 1])) end++;
      end = Math.min(lines.length - 1, end + CODE_LINES_AFTER_COMMENT);
      tags.push({
        step: Number(m[1]),
        title: m[2],
        description: shorten(m[3]),
        file: rel,
        start: i + 1,
        end: end + 1,
      });
    });
  }
}

tags.sort((a, b) => a.step - b.step || a.file.localeCompare(b.file) || a.start - b.start);

// Warn about steps with no tag.
const found = new Set(tags.map((t) => t.step));
for (let n = 1; n <= EXPECTED_STEPS; n++) {
  if (!found.has(n)) console.warn(`WARNING: no "FLOW STEP ${n} — ..." comment found in the code.`);
}

// Build the markdown table.
const link = (t) => `${BLOB_URL}${encodeURI(t.file)}#L${t.start}-L${t.end}`;
const rows = tags.map(
  (t) =>
    `| ${t.step} | **${t.title}** | ${t.description} | [\`${t.file}:${t.start}\`](${link(t)}) |`
);
const table = [
  "| Step | Stage | What happens here | Open the code |",
  "|---|---|---|---|",
  ...rows,
].join("\n");

// Write it into README.md between the markers.
const readmePath = path.join(ROOT, "README.md");
const readme = fs.readFileSync(readmePath, "utf8");
const START = "<!-- FLOW-TABLE:START -->";
const END = "<!-- FLOW-TABLE:END -->";
const a = readme.indexOf(START);
const b = readme.indexOf(END);
if (a === -1 || b === -1 || b < a) {
  console.error(`README.md needs the markers ${START} and ${END}.`);
  process.exit(1);
}
const updated =
  readme.slice(0, a + START.length) +
  "\n" +
  table +
  "\n" +
  readme.slice(b);
fs.writeFileSync(readmePath, updated);
console.log(`README.md updated: ${tags.length} links across ${found.size} steps.`);
