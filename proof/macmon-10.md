# Proof: three-rail query within 10% of macmon

Verdict: **PASS**
Generated: 2026-12-07T07:41:07.139Z
Host: 27.2.1

## Assumptions

- The reference is macmon macmon 0.12.2 `gpu_power`, `ram_power`, and `dcs_power`. `chip_power` is not the target. Other CPU load moves `chip_power` and does not move these three rails.
- The machine is the host that captured this sample (Apple M1 Max). The three channel ids are the macOS 27 table for `com.apple.driver.AppleT6000CLPCv3`. They are not a lookup for every Mac.
- These watts are package rails, not wall power, and not a calibration. The dollar line uses $0.30/kWh only after a pass. It is not the utility bill.
- An Apple container is a Linux VM. It cannot see the host's AppleCLPC counters. A measurement taken inside the container would read the VM and could not prove agreement with host macmon. The container only judges the host sample.
- A call under 2 seconds is not proof. Short windows miss on DRAM and DCS even when the GPU rail is close. This run requires a span of at least 2 seconds and a GPU rail above 5 W, so the call actually used the GPU.
- One run is one call. It does not claim the next call will pass.

## Strategy

1. On the host, subscribe once to three synthetic AppleCLPC channels: GPU `(25<<32)|0x4519bf1e`, DRAM `(26<<32)|0xd6ca0cfb`, DCS `(27<<32)|0x05cac729`.
2. Take a start sample, run `granite-4.0-h-micro-Q4_K_M` for 180 tokens, take an end sample.
3. Watts are the nanjoule delta divided by 1e9 and by the seconds between the snapshots.
4. macmon samples at 100 ms. The reference for each rail is the mean of the samples whose timestamps fall inside the call.
5. Price the call only if every rail is within 10% of that mean. Otherwise the verdict is FAIL and no dollar is produced.
6. Write the sample on the host. Run this same file inside `container run` against that sample. The container writes this document and does not remeasure.

## Result

| Rail | Ours (W) | macmon (W) | Error | Within 10% |
|---|---|---|---|---|
| GPU | 23.53 | 23.18 | 1.48% | yes |
| DRAM | 4.71 | 4.66 | 1.03% | yes |
| DCS | 4.62 | 4.58 | 0.80% | yes |

Span: 3.784 s. GPU active: true. Samples in window: 38.
Priced: 124.31 J, $0.00001036 at $0.30/kWh.

Reproduce: `node test/prove-macmon.mjs`
