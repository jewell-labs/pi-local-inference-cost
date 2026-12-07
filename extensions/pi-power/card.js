/** Dollars per million tokens from one measured call, and the modelOverrides merge. */

export const PRICE_PER_KWH = 0.3;

/** Chat completions use prompt/completion. Decision models use input/output, and output is often 0. */
export function tokensFromUsage(usage) {
  if (!usage || typeof usage !== "object") return 0;
  if (Number.isFinite(usage.prompt_tokens) || Number.isFinite(usage.completion_tokens)) {
    return (Number(usage.prompt_tokens) || 0) + (Number(usage.completion_tokens) || 0);
  }
  if (Number.isFinite(usage.input_tokens) || Number.isFinite(usage.output_tokens)) {
    return (Number(usage.input_tokens) || 0) + (Number(usage.output_tokens) || 0);
  }
  return 0;
}

export function usdPerMillion(joules, tokens, pricePerKwh = PRICE_PER_KWH) {
  if (!Number.isFinite(joules) || joules <= 0 || !Number.isFinite(tokens) || tokens <= 0) return 0;
  const rate = Number.isFinite(pricePerKwh) && pricePerKwh >= 0 ? pricePerKwh : PRICE_PER_KWH;
  return (joules / 3_600_000) * rate / tokens * 1_000_000;
}

/** One blended rate. This call did not split prefill from decode, and local cache is not priced. */
export function costFields(usdPerMillionTokens) {
  const rate = Number.isFinite(usdPerMillionTokens) && usdPerMillionTokens > 0 ? usdPerMillionTokens : 0;
  return { input: rate, output: rate, cacheRead: 0, cacheWrite: 0 };
}

/** Pi 1.8.0 applies modelOverrides to chat models only. Stamp the same card onto a classifier. */
export function priceClassifier(model, cards) {
  const rate = cards?.[model?.id]?.usdPerMillion;
  if (!model || !(rate > 0)) return model;
  return { ...model, cost: costFields(rate) };
}

export function mergeModelCards(config, cards) {
  const next = config && typeof config === "object" ? structuredClone(config) : {};
  next.providers = next.providers && typeof next.providers === "object" ? next.providers : {};
  const provider = next.providers["llama.cpp"] && typeof next.providers["llama.cpp"] === "object"
    ? next.providers["llama.cpp"]
    : {};
  const overrides = provider.modelOverrides && typeof provider.modelOverrides === "object"
    ? provider.modelOverrides
    : {};
  for (const [id, card] of Object.entries(cards || {})) {
    if (!id || !card || !(card.usdPerMillion > 0)) continue;
    const existing = overrides[id] && typeof overrides[id] === "object" ? overrides[id] : {};
    overrides[id] = { ...existing, cost: costFields(card.usdPerMillion) };
  }
  provider.modelOverrides = overrides;
  next.providers["llama.cpp"] = provider;
  return next;
}
