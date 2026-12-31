import assert from "node:assert/strict";
import test from "node:test";
import { scanFiles, scanText } from "../ci/public-surface.mjs";

test("flags private addresses and hostnames", () => {
  assert.deepEqual(scanText("url: http://192.168.7.9:80").map((h) => h.category), ["private-network-address"]);
  assert.deepEqual(scanText("https://git.prod.lab/x").map((h) => h.category), ["private-hostname"]);
});

test("accepts UI examples and public text", () => {
  assert.deepEqual(scanText("e.g. 192.168.1.0/24 or 192.168.1.10, version 10.2.1"), []);
});

test("rejects forbidden paths without reading them", () => {
  assert.equal(scanFiles([".env"], () => assert.fail())[0].category, "forbidden-path");
});
