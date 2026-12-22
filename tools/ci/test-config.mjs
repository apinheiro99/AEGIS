// What is this project's own: which tests exist and how one of them runs. The algorithm is test-split.mjs.
import { execFileSync } from "node:child_process";
import path from "node:path";

const vitest = "node_modules/vitest/vitest.mjs";
const list = () => execFileSync(process.execPath, [vitest, "list", "--filesOnly"], { encoding: "utf8" })
  .split("\n").map((l) => l.trim()).filter((l) => /\.test\.tsx?$/.test(l))
  .map((l) => path.relative(process.cwd(), l.replace(/^\[.*?\]\s*/, ""))).sort();

export default {
  default: {
    tags: ["aegis"],
    image: "node:26-bookworm",
    cache: { key: { files: ["package-lock.json"] }, paths: [".npm/"] },
    before_script: ["npm ci --cache .npm --prefer-offline --no-audit --no-fund"],
  },
  groups: {
    unit: { list, command: (file) => ({ cmd: process.execPath, args: [vitest, "run", file, "--reporter=default", "--reporter=junit", `--outputFile.junit=ci-summary/${file.replace(/[\\/]+/g, "_")}.xml`] }), job: {} },
  },
};
