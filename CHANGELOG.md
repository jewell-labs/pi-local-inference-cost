# Changelog

## [0.2.0] - 2026-12-07

- Remove the macmon turn, tool, and shell logger.
- Apply a measured dollars-per-million rate from `~/.pi/agent/local-model-cards.json`.
- Stamp that rate onto classifier calls. Pi 1.8.0 does not apply `modelOverrides` to them.
- The extension does not measure, and it does not reject a rate that failed a meter check.

## [0.1.0] - 2026-12-05

- Record Apple Silicon package power for each Pi turn, tool call, and `!` command.
- Log published-rail joules and package joules as separate fields.
- Leave the shell command unmeasured, and still running, when the Pi bash helper cannot be loaded.
