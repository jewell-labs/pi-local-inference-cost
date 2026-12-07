/**
 * Applies a measured local-model cost card.
 *
 * Pi 1.8.0 merges modelOverrides into chat models only. Decision models are
 * classifiers, so classify() stamps the same card onto the model before Pi bills it.
 * The card file is this machine's calibration. This package does not ship a rate.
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
    return parsed.models || parsed;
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
    const tmp = `${MODELS_PATH}.${process.pid}.tmp`;
    writeFileSync(tmp, `${JSON.stringify(next, null, 2)}\n`);
    renameSync(tmp, MODELS_PATH);
  } catch {
    // A missing card must not stop the session.
  }
}

export default function piPower(pi) {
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
