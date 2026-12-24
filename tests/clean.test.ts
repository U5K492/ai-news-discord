import assert from "node:assert/strict";
import { test } from "node:test";
import { clean } from "../src/feeds";

test("閉じたタグだけを取り除く", () => {
  assert.equal(clean("a <b class='x'>b</b> < c"), "a b < c");
});

test("閉じていない < が大量にあっても、すぐに終わる", () => {
  const text = "<".repeat(100_000);
  const start = performance.now();
  assert.equal(clean(text), text);
  assert.ok(performance.now() - start < 1000);
});
