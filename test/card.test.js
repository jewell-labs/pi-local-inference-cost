import assert from "node:assert/strict";
import { test } from "node:test";
import { costFields, mergeModelCards, priceClassifier, tokensFromUsage, usdPerMillion } from "../extensions/pi-power/card.js";

test("joules and tokens become dollars per million", () => {
  const rate = usdPerMillion(137.31, 223, 0.3);
  assert.ok(Math.abs(rate - 0.051311659) < 1e-9);
});

test("decision usage counts input tokens when output is zero", () => {
  assert.equal(tokensFromUsage({ input_tokens: 27, output_tokens: 0 }), 27);
  assert.equal(tokensFromUsage({ prompt_tokens: 43, completion_tokens: 180 }), 223);
  assert.equal(tokensFromUsage(undefined), 0);
});

test("zero tokens or joules do not invent a rate", () => {
  assert.equal(usdPerMillion(10, 0), 0);
  assert.equal(usdPerMillion(0, 100), 0);
});

test("cost card uses one blended rate and a free cache", () => {
  assert.deepEqual(costFields(0.05), { input: 0.05, output: 0.05, cacheRead: 0, cacheWrite: 0 });
});

test("classifier stamp copies the card Pi would ignore", () => {
  const priced = priceClassifier({ id: "Clef-Flash-Q4_K_M", cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 } }, {
    "Clef-Flash-Q4_K_M": { usdPerMillion: 0.010344 },
  });
  assert.equal(priced.cost.input, 0.010344);
  assert.equal(priceClassifier({ id: "other", cost: { input: 0 } }, {}).cost.input, 0);
});

test("merge writes llama.cpp modelOverrides and keeps other providers", () => {
  const next = mergeModelCards(
    { providers: { anthropic: { baseUrl: "https://api.example" } } },
    { "granite-4.0-h-micro-Q4_K_M": { usdPerMillion: 0.051312 } },
  );
  assert.equal(next.providers.anthropic.baseUrl, "https://api.example");
  assert.deepEqual(next.providers["llama.cpp"].modelOverrides["granite-4.0-h-micro-Q4_K_M"].cost, costFields(0.051312));
});
