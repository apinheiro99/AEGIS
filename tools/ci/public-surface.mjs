// Public-surface guard: fails when tracked files contain private material.
// Reports file, line and category only; matched values are never printed.
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

const FORBIDDEN_PATHS = [/(^|\/)\.env(?!\.example$)(\.[^/]*)?$/, /\.(pem|key|p12|pfx|crt|cer)$/i];
// The checker and its test necessarily contain the patterns they detect.
const PATTERN_FILES = new Set(["tools/ci/public-surface.mjs", "tools/tests/public-surface.test.mjs"]);
// Documentation examples shown in the UI.
const EXAMPLES = /192\.168\.1\.0\/24|192\.168\.1\.10(?!\d)|10\.0\.0\.0\/8/g;

const RULES = [
  ["private-key-block", /-----BEGIN [A-Z ]*PRIVATE KEY-----/],
  ["token-format", /\b(ghp_[A-Za-z0-9]{20,}|glpat-[A-Za-z0-9_-]{16,}|sk-[A-Za-z0-9]{20,}|AKIA[0-9A-Z]{16})\b/],
  ["private-network-address", /(?<![\d.])(192\.168|10\.\d{1,3}|172\.(1[6-9]|2\d|3[01]))\.\d{1,3}\.\d{1,3}(?![\d.])/],
  ["private-hostname", /\b[a-z0-9-]+\.lab\b|(?:\/\/|@)[a-z0-9.-]+\.internal\b/i],
];

export function scanText(text) {
  return text.split("\n").flatMap((raw, i) => {
    const line = raw.replace(EXAMPLES, "");
    return RULES.filter(([, re]) => re.test(line)).map(([category]) => ({ line: i + 1, category }));
  });
}

export function scanFiles(files, read = (f) => readFileSync(f, "utf8")) {
  return files.flatMap((file) => {
    if (FORBIDDEN_PATHS.some((re) => re.test(file))) return [{ file, line: 0, category: "forbidden-path" }];
    return PATTERN_FILES.has(file) ? [] : scanText(read(file)).map((hit) => ({ file, ...hit }));
  });
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const files = execFileSync("git", ["ls-files", "-z"], { encoding: "utf8" }).split("\0").filter(Boolean);
  const findings = scanFiles(files);
  for (const f of findings) console.error(`public-surface: ${f.file}:${f.line} ${f.category}`);
  if (findings.length) process.exit(1);
  console.log(`public-surface: ${files.length} tracked files clean`);
}
