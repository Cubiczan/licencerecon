import assert from "node:assert/strict";
import test from "node:test";
import { renderMarkdown } from "../web/markdown.js";

test("emphasis and tight lists become formatting", () => {
  const html = renderMarkdown("**Northshore** can reclaim `$792.00`.\n\n- Microsoft 365\n- Routeboard");
  assert.match(html, /<strong>Northshore<\/strong>/);
  assert.match(html, /<code>\$792\.00<\/code>/);
  assert.match(html, /<ul><li>Microsoft 365<\/li><li>Routeboard<\/li><\/ul>/);
  assert.equal(html.includes("**"), false);
});

test("raw HTML in an answer is shown as text", () => {
  const html = renderMarkdown('See <script>alert(1)</script> and <img src=x onerror="alert(1)">');
  assert.equal(html.includes("<script>"), false);
  assert.equal(html.includes("<img"), false);
  assert.match(html, /&lt;script&gt;alert\(1\)&lt;\/script&gt;/);
  assert.match(html, /&lt;img src=x onerror=&quot;alert\(1\)&quot;&gt;/);
});

test("a bold span cannot smuggle a tag", () => {
  const html = renderMarkdown("**<script>alert(1)</script>**");
  assert.match(html, /<strong>&lt;script&gt;alert\(1\)&lt;\/script&gt;<\/strong>/);
  assert.equal(html.includes("<script>"), false);
});

test("multiplication signs in formulas stay visible", () => {
  const html = renderMarkdown("Formula: unused_seats * monthly_unit_cost and on_demand_hours * (on_demand_rate - reserved_rate).");
  assert.match(html, /unused_seats \* monthly_unit_cost/);
  assert.match(html, /on_demand_hours \* \(on_demand_rate - reserved_rate\)/);
  assert.equal(html.includes("<em>"), false);
});

test("a word wrapped in single asterisks is still emphasis", () => {
  const html = renderMarkdown("The *unused* seats are reclaimable.");
  assert.match(html, /The <em>unused<\/em> seats/);
});

test("numbered lines separated by blank lines keep their numbers", () => {
  const html = renderMarkdown("1. First entitlement.\n\n2. Second entitlement.");
  assert.match(html, /<p>1\. First entitlement\.<\/p>/);
  assert.match(html, /<p>2\. Second entitlement\.<\/p>/);
  assert.equal(html.includes("<ol>"), false);
});
