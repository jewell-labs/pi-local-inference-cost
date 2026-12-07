/**
 * Records Apple Silicon package power around each Pi turn, tool call, and `!` command.
 *
 * One macmon process per Pi session. chip_joules is the average of macmon's
 * chip_power samples inside the window, times the window length. parts_joules
 * is the same average over the published rails. Those two numbers are not a
 * calibration, and neither one is wall power.
 *
 * A window with no sample records zeros. That is a reading, not a failure.
 * Pi loads this file with jiti. Do not start macmon from this factory.
 */
import { spawn } from "node:child_process";
import { appendFileSync, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { delimiter, join } from "node:path";
import { mergeModelCards, priceClassifier } from "./card.js";

const INTERVAL_MS = 200;
const RAILS = [
  "cpu_power",
  "gpu_power",
  "ane_power",
  "ram_power",
  "gpu_ram_power",
  "dcs_power",
  "media_power",
  "display_power",
];
const MISSING = "macmon is not installed. Install it with brew install macmon";

let child = null;
let buffer = "";
let samplerError = "";
let ui = null;
const samples = [];
const windows = new Map();

function resolveMacmon() {
  const dirs = `${process.env.PATH || ""}${delimiter}/opt/homebrew/bin${delimiter}/usr/local/bin`.split(delimiter);
  for (const dir of dirs) {
    if (!dir) continue;
    const candidate = `${dir}/macmon`;
    if (existsSync(candidate)) return candidate;
  }
  return "macmon";
}

function watts(value) {
  const number = Number(value);
  return Number.isFinite(number) ? number : 0;
}

function startSampler() {
  if (child || samplerError) return;
  const proc = spawn(resolveMacmon(), ["pipe", "-i", String(INTERVAL_MS)], {
    stdio: ["ignore", "pipe", "ignore"],
  });
  child = proc;
  proc.once("error", (error) => {
    samplerError = error.code === "ENOENT" ? MISSING : error.message;
    if (child === proc) child = null;
    try {
      ui?.notify(samplerError, "warning");
    } catch {
      // A missing status line must not stop the session.
    }
  });
  proc.once("exit", () => {
    if (child === proc) child = null;
  });
  proc.stdout?.on("data", (chunk) => {
    buffer += String(chunk);
    const lines = buffer.split("\n");
    buffer = lines.pop() ?? "";
    const now = Date.now();
    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed.startsWith("{")) continue;
      try {
        samples.push({ t: now, row: JSON.parse(trimmed) });
      } catch {
        // A partial line is not a sample.
      }
    }
    const cutoff = now - 120_000;
    while (samples.length && samples[0].t < cutoff) samples.shift();
  });
}

function stopSampler() {
  child?.kill("SIGTERM");
  child = null;
  buffer = "";
}

function energyBetween(start, end) {
  const span = Math.max(0, end - start) / 1000;
  let partsWatts = 0;
  let chipWatts = 0;
  let count = 0;
  for (const sample of samples) {
    if (sample.t < start || sample.t > end) continue;
    count += 1;
    let rail = 0;
    for (const key of RAILS) rail += watts(sample.row[key]);
    partsWatts += rail;
    chipWatts += watts(sample.row.chip_power);
  }
  const parts = count ? (partsWatts / count) * span : 0;
  const chip = count ? (chipWatts / count) * span : 0;
  const within = chip > 0 && parts > 0 ? Math.abs(parts - chip) / chip <= 0.10 : null;
  return {
    samples: count,
    parts_joules: parts,
    chip_joules: chip,
    coverage: chip > 0 ? parts / chip : 0,
    parts_within_10_percent_of_chip: within,
  };
}

function log(entry) {
  try {
    mkdirSync(".pi", { recursive: true });
    appendFileSync(".pi/power.jsonl", `${JSON.stringify({ at: new Date().toISOString(), ...entry })}\n`);
  } catch {
    // A missing log must not stop the agent.
  }
}

function openWindow(id, kind, name) {
  startSampler();
  windows.set(id, { kind, name, start: Date.now() });
}

function closeWindow(id) {
  const window = windows.get(id);
  if (!window) return null;
  windows.delete(id);
  const end = Date.now();
  const entry = {
    kind: window.kind,
    name: window.name,
    ms: end - window.start,
    ...energyBetween(window.start, end),
  };
  if (samplerError) entry.error = samplerError;
  log(entry);
  return entry;
}

function status(ctx, entry) {
  if (!entry) return;
  const text = entry.error
    ? entry.error
    : entry.samples
      ? `${entry.kind} ${entry.name} ${entry.chip_joules.toFixed(3)} J package`
      : `${entry.kind} ${entry.name} no sample`;
  ctx.ui.setStatus("pi-power", text.slice(0, 80));
}

function measureExec(local) {
  return (command, cwd, options) => {
    const start = Date.now();
    const finish = (value) => {
      const entry = {
        kind: "bash",
        name: String(command).slice(0, 120),
        ms: Date.now() - start,
        ...energyBetween(start, Date.now()),
      };
      if (samplerError) entry.error = samplerError;
      log(entry);
      return value;
    };
    try {
      const result = local.exec(command, cwd, options);
      if (result && typeof result.then === "function") {
        return result.then(finish, (error) => {
          finish(undefined);
          throw error;
        });
      }
      return finish(result);
    } catch (error) {
      finish(undefined);
      throw error;
    }
  };
}

const CARDS_PATH = join(homedir(), ".pi", "agent", "local-model-cards.json");
const MODELS_PATH = join(homedir(), ".pi", "agent", "models.json");

function applyModelCards() {
  try {
    if (!existsSync(CARDS_PATH)) return;
    const cards = JSON.parse(readFileSync(CARDS_PATH, "utf8"));
    const current = existsSync(MODELS_PATH) ? JSON.parse(readFileSync(MODELS_PATH, "utf8")) : {};
    const next = mergeModelCards(current, cards.models || cards);
    const tmp = `${MODELS_PATH}.${process.pid}.tmp`;
    writeFileSync(tmp, `${JSON.stringify(next, null, 2)}\n`);
    renameSync(tmp, MODELS_PATH);
  } catch {
    // A missing card must not stop the session.
  }
}

function readCards() {
  try {
    if (!existsSync(CARDS_PATH)) return {};
    const parsed = JSON.parse(readFileSync(CARDS_PATH, "utf8"));
    return parsed.models || parsed;
  } catch {
    return {};
  }
}

export default function piPower(pi) {

  pi.on("session_start", async (_event, ctx) => {
    const registry = ctx.modelRegistry;
    if (!registry.classify.__priced) {
      const original = registry.classify.bind(registry);
      const wrapped = (model, context, options) => original(priceClassifier(model, readCards()), context, options);
      wrapped.__priced = true;
      registry.classify = wrapped;
    }
    ui = ctx.ui;
    samplerError = "";
    startSampler();
    applyModelCards();
  });

  pi.on("session_shutdown", () => {
    for (const id of [...windows.keys()]) closeWindow(id);
    stopSampler();
    ui = null;
  });

  pi.on("before_agent_start", () => {
    openWindow("turn", "turn", "agent");
  });

  pi.on("agent_end", (_event, ctx) => {
    status(ctx, closeWindow("turn"));
  });

  pi.on("tool_call", (event) => {
    openWindow(event.toolCallId, "tool", event.toolName);
  });

  pi.on("tool_execution_start", (event) => {
    openWindow(event.toolCallId, "tool", event.toolName);
  });

  pi.on("tool_execution_end", (event, ctx) => {
    status(ctx, closeWindow(event.toolCallId));
  });

  pi.on("user_bash", async () => {
    startSampler();
    try {
      const { createLocalBashOperations } = await import("@earendil-works/pi-coding-agent");
      const local = createLocalBashOperations();
      return { operations: { exec: measureExec(local) } };
    } catch (error) {
      samplerError = error instanceof Error ? error.message : String(error);
      log({
        kind: "bash",
        name: "user_bash",
        ms: 0,
        samples: 0,
        parts_joules: 0,
        chip_joules: 0,
        coverage: 0,
        parts_within_10_percent_of_chip: null,
        error: samplerError,
      });
      return undefined;
    }
  });
}
