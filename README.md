# jewell-labs/pi-local-inference-cost

Pi extension that copies a local cost card into Pi's model config.

The card is `~/.pi/agent/local-model-cards.json`. Each entry is `models[<model id>].usdPerMillion`. On session start the extension writes that rate into `providers.llama.cpp.modelOverrides[<id>].cost` in `~/.pi/agent/models.json`. `input` and `output` get the rate. `cacheRead` and `cacheWrite` are 0. It does not write the file again when the text is already the same.

Pi 1.8.0 applies those overrides to chat models only. Decision models are classifiers, so the extension also wraps `classify()` and puts the same rate on the model object for that call. Pi then bills the usage the call already reported. This extension does not count tokens.

This package does not measure joules, does not start macmon, and does not ship a rate. A missing card, a bad card, or an id with no positive rate leaves that model at Pi's own price, which is zero for local llama.cpp models until something else sets it.

It is not published to npm.

## Install

```bash
pi install -l git:github.com/jewell-labs/pi-local-inference-cost
```

`-l` writes the package to that project's `.pi/settings.json`. Omit `-l` to install it for every project. That URL tracks the default branch.

```bash
pi remove git:github.com/jewell-labs/pi-local-inference-cost
```

## Requirements

- [Pi](https://pi.dev) 1.8.0. That is the version these statements were checked against.
- The host provides `@earendil-works/pi-coding-agent`. It is a peer dependency. Do not install a second copy.

## Card file

```json
{
  "models": {
    "granite-4.0-h-micro-Q4_K_M": { "usdPerMillion": 0.0513 }
  }
}
```

The number is dollars per million tokens. One rate is used for input and output because the calibration this repo recorded did not split prefill from decode. The extension does not check how the number was measured.

`node test/prove-macmon.mjs` is a separate host check, not part of the install. It compares three AppleCLPC rails with macmon on this machine's chip and writes `proof/macmon-10.md`. The channel ids in that script are for `com.apple.driver.AppleT6000CLPCv3` on macOS 27. They are not a lookup for every Mac. Generated captures under `proof/` are gitignored.

## Layout

```text
extensions/index.js    loaded by Pi
extensions/card.js     rate copy and classifier stamp
test/card.test.js      unit tests
```

## License

MIT. See [LICENSE](LICENSE).
