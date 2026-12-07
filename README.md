# jewell-labs/pi-local-inference-cost

Pi extension that puts a measured dollar rate on local models.

It does not meter the machine. A calibration file on this computer, `~/.pi/agent/local-model-cards.json`, holds dollars per million tokens for models that passed the 10% rail check. On session start the extension writes those rates into `~/.pi/agent/models.json` for chat models, and stamps the same rate onto classifier calls. Pi 1.8.0 applies `modelOverrides` to chat models only, so decision models would otherwise stay at zero.

This package is not published to npm. It does not ship a rate. A machine without the calibration file gets no price.

## Install

```bash
pi install -l git:github.com/jewell-labs/pi-local-inference-cost
```

`-l` writes the package to that project's `.pi/settings.json`. Omit `-l` to install it for every project.

Remove it with the same source string:

```bash
pi remove git:github.com/jewell-labs/pi-local-inference-cost
```

## Requirements

- [Pi](https://pi.dev) 1.8.0 is the version this release was written against.
- The host provides `@earendil-works/pi-coding-agent`. It is a peer dependency. Do not install a second copy.
- `~/.pi/agent/local-model-cards.json` with `models[<id>].usdPerMillion` greater than 0 for each model to price.

## What you see

A chat model gets `cost.input` and `cost.output` set to that rate, and cache rates set to 0. A decision-model `classify()` call uses the same rate, including when the server reports `output_tokens: 0` and the count is all input.

One call does not split prefill from decode, so both sides share one rate.

## What it cannot do

- It does not measure joules, and it does not start macmon.
- It does not invent a rate. An id missing from the card stays at Pi's zero.
- It does not claim the rate is wall power or a utility bill. The rate is whatever the calibration recorded.
- It does not price a model that failed the 10% check. Those ids are simply absent.

The check itself is `node test/prove-macmon.mjs`. That script is not loaded by Pi. It compares a three-rail IOReport sample with macmon and writes `proof/macmon-10.md`. Generated captures under `proof/` are gitignored.

## Layout

```text
extensions/pi-power/index.js    the extension
extensions/pi-power/card.js     rate math and the classifier stamp
test/card.test.js               unit tests
test/prove-macmon.mjs           host proof, not part of the install
```

## License

MIT. See [LICENSE](LICENSE).
