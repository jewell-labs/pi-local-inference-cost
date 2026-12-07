/**
 * Writes a local cost card into Pi's model config and stamps it onto classifier calls.
 *
 * The card is ~/.pi/agent/local-model-cards.json. This package does not measure
 * and does not ship a rate. An id with no positive usdPerMillion is left alone.
 * Pi 1.8.0 applies modelOverrides to chat models only, so classify() is wrapped.
 */
import { existsSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { mergeModelCards, priceClassifier } from "./card.js";

const CARDS_PATH = join(homedir(), ".pi", "agent", "local-model-cards.json");
const MODELS_PATH = join(homedir(), ".pi", "agent", "models.json");

function readCards() {
  try {
    if (!existsSync(CARDS_PATH)) return {};
    const parsed = JSON.parse(readFileSync(CARDS_PATH, "utf8"));
    if (!parsed || typeof parsed !== "object" || !parsed.models || typeof parsed.models !== "object") return {};
    return parsed.models;
  } catch {
    return {};
  }
}

function applyModelCards() {
  try {
    const cards = readCards();
    if (!Object.keys(cards).length) return;
    const current = existsSync(MODELS_PATH) ? JSON.parse(readFileSync(MODELS_PATH, "utf8")) : {};
    const next = mergeModelCards(current, cards);
    const text = `${JSON.stringify(next, null, 2)}\n`;
    if (existsSync(MODELS_PATH) && readFileSync(MODELS_PATH, "utf8") === text) return;
    const tmp = `${MODELS_PATH}.${process.pid}.tmp`;
    writeFileSync(tmp, text);
    renameSync(tmp, MODELS_PATH);
  } catch {
    // A bad card file must not stop the session.
  }
}

export default function localInferenceCost(pi) {
  pi.on("session_start", (_event, ctx) => {
    const registry = ctx.modelRegistry;
    if (registry?.classify && !registry.classify.__priced) {
      const original = registry.classify.bind(registry);
      const wrapped = (model, context, options) => original(priceClassifier(model, readCards()), context, options);
      wrapped.__priced = true;
      registry.classify = wrapped;
    }
    applyModelCards();
  });
}
