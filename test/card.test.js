import assert from "node:assert/strict";
import { test } from "node:test";
import { costFields, mergeModelCards, priceClassifier } from "../extensions/card.js";

test("cost card uses one rate and a zero cache", () => {
  assert.deepEqual(costFields(0.05), { input: 0.05, output: 0.05, cacheRead: 0, cacheWrite: 0 });
});

test("classifier stamp copies a positive card and leaves other models", () => {
  const priced = priceClassifier(
    { id: "Clef-Flash-Q4_K_M", cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 } },
    { "Clef-Flash-Q4_K_M": { usdPerMillion: 0.010344 } },
  );
  assert.equal(priced.cost.input, 0.010344);
  assert.equal(priceClassifier({ id: "other", cost: { input: 0 } }, {}).cost.input, 0);
  assert.equal(priceClassifier({ id: "Clef-Flash-Q4_K_M" }, { "Clef-Flash-Q4_K_M": { usdPerMillion: 0 } }).cost, undefined);
});

test("merge writes llama.cpp modelOverrides and keeps other providers", () => {
  const next = mergeModelCards(
    { providers: { anthropic: { baseUrl: "https://api.example" } } },
    { "granite-4.0-h-micro-Q4_K_M": { usdPerMillion: 0.051312 } },
  );
  assert.equal(next.providers.anthropic.baseUrl, "https://api.example");
  assert.deepEqual(
    next.providers["llama.cpp"].modelOverrides["granite-4.0-h-micro-Q4_K_M"].cost,
    costFields(0.051312),
  );
});
