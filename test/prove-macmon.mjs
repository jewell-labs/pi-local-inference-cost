#!/usr/bin/env node
// One proof run. Host captures a Granite call. An Apple container judges it.
// Run from the repo root: node test/prove-macmon.mjs
import { spawn, spawnSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const OUT = join(ROOT, "proof");
const SAMPLE = join(OUT, "sample.json");
const DOC = join(OUT, "macmon-10.md");
const LIMIT = 0.1;
const MODEL = "granite-4.0-h-micro-Q4_K_M";
const TOKENS = 180;
const READER = `
#include <CoreFoundation/CoreFoundation.h>
#include <IOKit/IOKitLib.h>
#include <mach/mach_time.h>
#include <stdio.h>
#include <unistd.h>
extern CFMutableDictionaryRef IOReportCreateSubscription(void*, CFMutableDictionaryRef, CFMutableDictionaryRef*, uint64_t, CFTypeRef);
extern CFDictionaryRef IOReportCreateSamples(CFDictionaryRef, CFMutableDictionaryRef, CFTypeRef, uint64_t, uint64_t);
extern CFDictionaryRef IOReportCreateSamplesDelta(CFDictionaryRef, CFDictionaryRef, CFTypeRef, uint64_t, uint64_t);
extern int64_t IOReportSimpleGetIntegerValue(CFDictionaryRef, int);
static CFMutableDictionaryRef chan(uint64_t driver, uint64_t id) {
  int64_t typ = 1 | (2LL<<16) | (1LL<<32), unit = (3LL<<56) | (118LL<<32), idn = (int64_t)id, drv = (int64_t)driver;
  CFNumberRef n0 = CFNumberCreate(NULL, kCFNumberSInt64Type, &idn);
  CFNumberRef n1 = CFNumberCreate(NULL, kCFNumberSInt64Type, &typ);
  CFArrayRef legend = CFArrayCreate(NULL, (const void*[]){n0, n1, CFSTR("e")}, 3, &kCFTypeArrayCallBacks);
  CFNumberRef un = CFNumberCreate(NULL, kCFNumberSInt64Type, &unit);
  CFDictionaryRef info = CFDictionaryCreate(NULL, (const void*[]){CFSTR("IOReportChannelUnit")}, (const void*[]){un}, 1, &kCFTypeDictionaryKeyCallBacks, &kCFTypeDictionaryValueCallBacks);
  CFNumberRef dn = CFNumberCreate(NULL, kCFNumberSInt64Type, &drv);
  const void *k[] = {CFSTR("DriverID"), CFSTR("DriverName"), CFSTR("IOReportGroupName"), CFSTR("IOReportSubGroupName"), CFSTR("IOReportChannelInfo"), CFSTR("LegendChannel")};
  const void *v[] = {dn, CFSTR("AppleCLPC"), CFSTR("CLPC"), CFSTR("Energy Counters"), info, legend};
  return CFDictionaryCreateMutableCopy(NULL, 0, CFDictionaryCreate(NULL, k, v, 6, &kCFTypeDictionaryKeyCallBacks, &kCFTypeDictionaryValueCallBacks));
}
int main(void) {
  io_service_t svc = IOServiceGetMatchingService(kIOMainPortDefault, IOServiceMatching("AppleCLPC"));
  uint64_t driver = 0; IORegistryEntryGetRegistryEntryID(svc, &driver);
  uint64_t ids[3] = {((uint64_t)25<<32)|0x4519bf1eULL, ((uint64_t)26<<32)|0xd6ca0cfbULL, ((uint64_t)27<<32)|0x05cac729ULL};
  CFMutableArrayRef arr = CFArrayCreateMutable(NULL, 3, &kCFTypeArrayCallBacks);
  for (int i = 0; i < 3; i++) CFArrayAppendValue(arr, chan(driver, ids[i]));
  CFMutableDictionaryRef req = CFDictionaryCreateMutable(NULL, 0, &kCFTypeDictionaryKeyCallBacks, &kCFTypeDictionaryValueCallBacks);
  CFDictionarySetValue(req, CFSTR("IOReportChannels"), arr);
  CFMutableDictionaryRef subch = NULL, sub = IOReportCreateSubscription(NULL, req, &subch, 0, NULL);
  mach_timebase_info_data_t tb; mach_timebase_info(&tb);
  CFDictionaryRef a = IOReportCreateSamples(sub, req, NULL, 0, 0);
  uint64_t t0 = mach_absolute_time();
  printf("READY\\n"); fflush(stdout);
  char b; if (read(0, &b, 1) < 0) return 1;
  uint64_t t1 = mach_absolute_time();
  CFDictionaryRef c = IOReportCreateSamples(sub, req, NULL, 0, 0);
  CFDictionaryRef d = IOReportCreateSamplesDelta(a, c, NULL, 0, 0);
  double secs = (t1 - t0) * (double)tb.numer / tb.denom / 1e9;
  CFArrayRef items = CFDictionaryGetValue(d, CFSTR("IOReportChannels"));
  const char *names[] = {"GPU", "DRAM", "DCS"};
  printf("SECS %.6f\\n", secs);
  for (CFIndex i = 0; i < 3; i++) printf("%s %.6f\\n", names[i], IOReportSimpleGetIntegerValue(CFArrayGetValueAtIndex(items, i), 0) / 1e9 / secs);
  return 0;
}
`;

function sh(cmd) {
  const r = spawnSync("sh", ["-c", cmd], { encoding: "utf8" });
  return (r.stdout || r.stderr || "").trim();
}

function judge(sample) {
  const rails = ["GPU", "DRAM", "DCS"];
  const rows = rails.map((name) => {
    const ours = sample.ours[name];
    const macmon = sample.macmon[name];
    const error = Math.abs(ours - macmon) / macmon;
    return { name, ours, macmon, error, pass: error <= LIMIT };
  });
  const pass = rows.every((row) => row.pass) && sample.gpuActive && sample.span >= 2;
  const dollars = pass ? ((sample.ours.GPU + sample.ours.DRAM + sample.ours.DCS) * sample.span) / 3_600_000 * 0.3 : null;
  return { pass, rows, dollars };
}

function document(sample, result) {
  const railRows = result.rows
    .map((row) => `| ${row.name} | ${row.ours.toFixed(2)} | ${row.macmon.toFixed(2)} | ${(row.error * 100).toFixed(2)}% | ${row.pass ? "yes" : "no"} |`)
    .join("\n");
  return `# Proof: three-rail query within 10% of macmon

Verdict: **${result.pass ? "PASS" : "FAIL"}**
Generated: ${sample.at}
Host: ${sample.host}

## Assumptions

- The reference is ${sample.macmonVersion} \`gpu_power\`, \`ram_power\`, and \`dcs_power\`. \`chip_power\` is not the target. Other CPU load moves \`chip_power\` and does not move these three rails.
- The machine is the host that captured this sample (${sample.chip}). The three channel ids are the macOS 27 table for \`com.apple.driver.AppleT6000CLPCv3\`. They are not a lookup for every Mac.
- These watts are package rails, not wall power, and not a calibration. The dollar line uses $0.30/kWh only after a pass. It is not the utility bill.
- An Apple container is a Linux VM. It cannot see the host's AppleCLPC counters. A measurement taken inside the container would read the VM and could not prove agreement with host macmon. The container only judges the host sample.
- A call under 2 seconds is not proof. Short windows miss on DRAM and DCS even when the GPU rail is close. This run requires a span of at least 2 seconds and a GPU rail above 5 W, so the call actually used the GPU.
- One run is one call. It does not claim the next call will pass.

## Strategy

1. On the host, subscribe once to three synthetic AppleCLPC channels: GPU \`(25<<32)|0x4519bf1e\`, DRAM \`(26<<32)|0xd6ca0cfb\`, DCS \`(27<<32)|0x05cac729\`.
2. Take a start sample, run \`${MODEL}\` for ${TOKENS} tokens, take an end sample.
3. Watts are the nanjoule delta divided by 1e9 and by the seconds between the snapshots.
4. macmon samples at 100 ms. The reference for each rail is the mean of the samples whose timestamps fall inside the call.
5. Price the call only if every rail is within 10% of that mean. Otherwise the verdict is FAIL and no dollar is produced.
6. Write the sample on the host. Run this same file inside \`container run\` against that sample. The container writes this document and does not remeasure.

## Result

| Rail | Ours (W) | macmon (W) | Error | Within 10% |
|---|---|---|---|---|
${railRows}

Span: ${sample.span.toFixed(3)} s. GPU active: ${sample.gpuActive}. Samples in window: ${sample.samples}.
${result.pass ? `Priced: ${((sample.ours.GPU + sample.ours.DRAM + sample.ours.DCS) * sample.span).toFixed(2)} J, $${result.dollars.toFixed(8)} at $0.30/kWh.` : "Not priced."}

Reproduce: \`node test/prove-macmon.mjs\`
`;
}

function assertChip() {
  const listed = sh("ioreg -r -c AppleCLPC -d 1");
  if (!listed.includes("com.apple.driver.AppleT6000CLPCv3")) {
    throw new Error("channel ids are for com.apple.driver.AppleT6000CLPCv3; this Mac is not that chip");
  }
}

async function capture() {
  assertChip();
  const dir = join(tmpdir(), `macmon-proof-${process.pid}`);
  mkdirSync(dir);
  writeFileSync(join(dir, "read.c"), READER);
  const cc = spawnSync("clang", ["-framework", "CoreFoundation", "-framework", "IOKit", "-lIOReport", "-o", join(dir, "read"), join(dir, "read.c")]);
  if (cc.status !== 0) throw new Error(cc.stderr.toString());
  const macPath = join(dir, "macmon.jsonl");
  const mac = spawn("macmon", ["pipe", "-i", "100", "-s", "80"], { stdio: ["ignore", "pipe", "ignore"] });
  const macLog = [];
  mac.stdout.on("data", (chunk) => macLog.push(chunk));
  await new Promise((r) => setTimeout(r, 400));
  const probe = spawn(join(dir, "read"), { stdio: ["pipe", "pipe", "inherit"] });
  let ready = "";
  await new Promise((resolve, reject) => {
    probe.stdout.on("data", (chunk) => {
      ready += chunk;
      if (ready.includes("READY\n")) resolve();
    });
    probe.once("exit", () => reject(new Error("reader exited before READY")));
  });
  const t0 = Date.now() / 1000;
  const response = await fetch("http://127.0.0.1:9931/v1/chat/completions", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      model: MODEL,
      messages: [{ role: "user", content: `Count from 1 to ${TOKENS}, one number per line.` }],
      max_tokens: TOKENS,
      temperature: 0,
    }),
  });
  if (!response.ok) throw new Error(`llama router ${response.status}`);
  await response.json();
  const t1 = Date.now() / 1000;
  probe.stdin.write("x");
  probe.stdin.end();
  const rest = await new Promise((resolve) => {
    let buf = ready.split("READY\n")[1] || "";
    probe.stdout.on("data", (chunk) => {
      buf += chunk;
    });
    probe.once("exit", () => resolve(buf));
  });
  mac.kill("SIGTERM");
  writeFileSync(macPath, Buffer.concat(macLog));
  const ours = {};
  let secs = 0;
  for (const line of rest.split("\n")) {
    const [name, value] = line.trim().split(/\s+/);
    if (name === "SECS") secs = Number(value);
    if (["GPU", "DRAM", "DCS"].includes(name)) ours[name] = Number(value);
  }
  const samples = macPath && readFileSync(macPath, "utf8").split("\n").filter((line) => line.startsWith("{")).map((line) => JSON.parse(line));
  const inside = samples.filter((row) => {
    const at = Date.parse(row.timestamp) / 1000;
    return at >= t0 && at <= t1;
  });
  const mean = (key) => inside.reduce((sum, row) => sum + (row[key] || 0), 0) / inside.length;
  rmSync(dir, { recursive: true, force: true });
  return {
    at: new Date().toISOString(),
    host: sh("sw_vers -productVersion"),
    chip: sh("sysctl -n machdep.cpu.brand_string"),
    macmonVersion: sh("macmon --version"),
    span: secs || t1 - t0,
    samples: inside.length,
    gpuActive: (ours.GPU || 0) > 5,
    ours,
    macmon: { GPU: mean("gpu_power"), DRAM: mean("ram_power"), DCS: mean("dcs_power") },
  };
}

function judgeInContainer() {
  const run = spawnSync("container", [
    "run", "--rm", "--name", "macmon-proof",
    "--mount", `type=bind,source=${ROOT},target=/work`,
    "-e", "PROOF_JUDGE=1",
    "-w", "/work",
    "node:26-bookworm",
    "node", "test/prove-macmon.mjs",
  ], { stdio: "inherit" });
  if (run.status !== 0) process.exit(run.status || 1);
}

if (process.env.PROOF_JUDGE === "1") {
  const sample = JSON.parse(readFileSync(SAMPLE, "utf8"));
  const result = judge(sample);
  mkdirSync(OUT, { recursive: true });
  writeFileSync(DOC, document(sample, result));
  console.log(result.pass ? "PASS" : "FAIL");
  process.exit(result.pass ? 0 : 1);
}

const sample = await capture();
mkdirSync(OUT, { recursive: true });
writeFileSync(SAMPLE, JSON.stringify(sample, null, 2));
judgeInContainer();
