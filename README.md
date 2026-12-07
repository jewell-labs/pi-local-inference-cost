# jewell-labs/pi-local-inference-cost

Pi extension that records Apple Silicon package power for each turn, tool call, and `!` command.

One macmon process. One JSON line per window. The number on the status line is package energy, in joules, for that window.

This package is not published to npm.

## Install

From any trusted project:

```bash
pi install -l git:github.com/jewell-labs/pi-local-inference-cost@v0.1.0
brew install macmon
```

`-l` writes the package to that project's `.pi/settings.json`. Pi loads project packages only after you trust the project. Omit `-l` to install it for every project, into `~/.pi/agent/settings.json`.

Try it once without saving the install:

```bash
pi -e git:github.com/jewell-labs/pi-local-inference-cost@v0.1.0
```

Remove it with the same source string:

```bash
pi remove git:github.com/jewell-labs/pi-local-inference-cost@v0.1.0
```

Add this to the project's `.gitignore`. The log stores the first 120 characters of each `!` command.

```
.pi/power.jsonl
```

## Requirements

- Apple Silicon Mac.
- [Pi](https://pi.dev) 1.8.0 is the version this release was written against.
- [macmon](https://github.com/vladkens/macmon) 0.12.2, installed with `brew install macmon`. No sudo. The extension looks on `PATH`, then `/opt/homebrew/bin/macmon`, then `/usr/local/bin/macmon`.
- The host provides `@earendil-works/pi-coding-agent`. It is a peer dependency. Do not install a second copy for this package.

## What you see

After a turn or a tool call, the status line looks like this:

```text
turn agent 0.708 J package
```

A command that finishes between samples:

```text
bash true no sample
```

macmon missing:

```text
macmon is not installed. Install it with brew install macmon
```

Each closed window appends one line to `.pi/power.jsonl` in the process working directory:

```json
{"at":"2026-12-05T18:59:08.000Z","kind":"tool","name":"bash","ms":840,"samples":4,"parts_joules":0.694,"chip_joules":0.708,"coverage":0.980,"parts_within_10_percent_of_chip":true}
```

The numbers above are the shape of a line. They are not a benchmark. `parts_within_10_percent_of_chip` is often false. See [What it cannot do](#what-it-cannot-do).

| Field | Meaning |
|---|---|
| `kind` | `turn`, `tool`, or `bash`. |
| `name` | The literal `agent` for a turn, the tool name for a tool, or the first 120 characters of a `!` command. Tool arguments are not stored. |
| `ms` | Wall clock of the window. |
| `samples` | macmon JSON lines whose read time fell inside the window. |
| `chip_joules` | Package energy. Average of `chip_power` over those samples, times `ms / 1000`. |
| `parts_joules` | Same average over the published rails listed below. |
| `coverage` | `parts_joules / chip_joules`, or `0` when package energy is `0`. |
| `parts_within_10_percent_of_chip` | `true` or `false` only when both energies are greater than `0` and the relative gap is at most 10%. Otherwise `null`. |
| `error` | Present when macmon could not be started. Absent on a clean reading, including a reading of zero samples. |

`chip_power` in macmon 0.12.2 is package power in watts. macmon sets it from the SoC "Package Energy" counter and floors it at the sum of CPU, GPU, ANE, RAM, DCS, and media. `all_power` is the same number. This extension reads `chip_power`.

`parts_joules` adds these macmon fields when they are finite numbers, and treats `null` or anything else as `0`:

- `cpu_power`
- `gpu_power`
- `ane_power`
- `ram_power`
- `gpu_ram_power` (deprecated by macmon; `0` on the machines used while writing this)
- `dcs_power`
- `media_power` (published on M6; `null` on earlier Apple Silicon)
- `display_power` (`null` on the machines used while writing this)

A sample is kept for 120 seconds. The sampler interval passed to macmon is 200 ms.

## What it can do

- Start one `macmon pipe -i 200` process when a Pi session starts, and stop it when that session shuts down.
- Open a window for each agent turn (`before_agent_start` through `agent_end`).
- Open a window for each tool call, including calls that end in an error (`tool_execution_end` closes it).
- Wrap `!` command execution and append a `bash` line when the command finishes or throws.
- Show the package joules for the window that just closed.
- Warn when macmon is not installed.
- Keep working when the log file cannot be written.

## What it cannot do

- It does not measure wall power. macmon also reports `sys_power` and `dc_in_power`. On a plugged-in MacBook Pro those can be several times `chip_power`. This extension does not read them.
- It does not measure one process, one pid, or one model. Pi's tool events do not include the child pid. The window is the whole package while that work happened to be running, plus everything else on the machine.
- It does not match `ri_energy_nj` or any other per-process energy counter. Those counters bill CPU energy and will not track a GPU-heavy package total.
- It does not prove that a meter is within 10% of another meter. `parts_within_10_percent_of_chip` compares the published rails with package energy on this one macmon stream. Unpublished package residual, including media power on chips where `media_power` is `null`, sits in `chip_power` and not in the rail sum. Coverage near 98% has been seen idle on a MacBook Pro. Coverage near 87% has been seen on a Mac Studio while the GPU was busy. In that second case the field is false. That is a description of the gap, not a failed meter.
- It does not compute dollars, tokens, or a price per kWh.
- It does not run in a browser, a Cloudflare Worker, or a guest that cannot spawn macmon.
- It does not run on Intel Macs, Linux, or Windows.
- It does not attribute a turn separately from the tools inside that turn. The windows overlap. Adding `chip_joules` across a turn and its tools counts the same samples more than once.
- It does not restart a dead macmon until the next `session_start` if the spawn failed. A later non-error exit clears the process. The next window starts it again.
- It does not read tool arguments, prompts, or file contents into the log.

## Known issues

- A window shorter than the 200 ms sample interval often contains no sample. The line is `samples: 0`, both joule fields are `0`, and `parts_within_10_percent_of_chip` is `null`. The status line says `no sample`. The command still ran.
- One sample inside a long window is treated as the average for the whole window. If macmon stalls, that one sample stands in for the gap.
- Samples are stamped when this process reads the line, not with macmon's own `timestamp`.
- `samplerError` stays set until the next `session_start`. Windows opened after a failed spawn repeat that error and do not spawn again.
- The `user_bash` handler replaces only `exec`. If loading `@earendil-works/pi-coding-agent` throws, the handler returns no operations, Pi runs the command itself, and the command is not measured. A throw from the handler would have swallowed the command. This package avoids that.
- Two Pi sessions mean two macmon processes. This package does not compare them.
- The status line is cut at 80 characters.

## Assumptions

- macmon 0.12.x prints one JSON object per line on `macmon pipe -i 200`, with `chip_power` in watts.
- Package energy is the quantity to show. The rail sum is context for that number.
- Each sample in the window has equal weight. Joules equal that average watts times the window length in seconds.
- A missing sample is zero energy for the window, not an estimate.
- Pi supplies the peer package, so the extension can wrap local bash.
- The process can create `.pi/` in its current working directory. If it cannot, readings still appear on the status line and are not logged.
- Homebrew's Apple Silicon prefix is `/opt/homebrew`.

## Roadmap

Nothing here is scheduled.

- If a future Pi event includes the child pid, record that pid and, separately, a per-process counter. Publish it beside package joules. Do not present the two as the same measurement.
- Let the user pass a price per kWh. Never invent the price.
- Make the sample interval configurable.
- Respawn macmon after a failed spawn without waiting for a new session.
- Intel, Linux, and Windows stay out until a meter with a documented package counter exists there.

## Troubleshooting

| What happened | What to check |
|---|---|
| Warning: macmon is not installed | `brew install macmon`, then start a new Pi session. `command -v macmon` should print a path. |
| Every line is `no sample` | The work is finishing between samples, or macmon is not printing. Run `macmon pipe -i 200` in a terminal and confirm a JSON line arrives about every 200 ms. |
| `parts_within_10_percent_of_chip` is false | Expected when `media_power` is `null` and the package still includes that residual. Read `chip_joules`. |
| `chip_joules` looks too small for the laptop | Compare with `sys_power` from macmon. This package does not report wall power. |
| No `.pi/power.jsonl` | The process could not create `.pi/` in the directory where Pi was started. The status line can still update. |
| `!` runs and the log has no bash line | The peer import failed. The error line uses `"name": "user_bash"`. The command itself still runs. |

## Layout

```text
extensions/pi-power/index.js    the extension
package.json                    pi.extensions points at that file
CHANGELOG.md                    version headings Pi can show after an update
```

The `pi-package` keyword is what makes an npm package eligible for the Pi package gallery. This repository is the install source. There is no gallery image and no gallery video.

## License

MIT. See [LICENSE](LICENSE).
