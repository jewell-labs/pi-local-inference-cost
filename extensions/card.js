/** Cost card applied to local llama.cpp models. The rate comes from the card file, not from this module. */

export function costFields(usdPerMillionTokens) {
  return {
    input: usdPerMillionTokens,
    output: usdPerMillionTokens,
    cacheRead: 0,
    cacheWrite: 0,
  };
}

/** Pi 1.8.0 applies modelOverrides to chat models only. Stamp the card onto a classifier before classify(). */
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
