# Polkadot Referenda Tester

CLI for dry-running Polkadot/Kusama referenda against local Chopsticks forks.

## Usage

Run with `npx` without installing (requires Node.js 22.12 or newer):

```bash
# Single-chain execution
npx polkadot-referenda-tester@latest test \
  --governance-chain-url wss://asset-hub-polkadot-rpc.n.dwellir.com \
  --referendum 1777

# With fellowship companion
npx polkadot-referenda-tester@latest test \
  --governance-chain-url wss://asset-hub-polkadot-rpc.n.dwellir.com \
  --fellowship-chain-url wss://polkadot-collectives-rpc.polkadot.io \
  --referendum 1777 \
  --fellowship 425

# With fellowship companion using state at specific blocks
npx polkadot-referenda-tester@latest test \
  --governance-chain-url wss://asset-hub-polkadot-rpc.n.dwellir.com \
  --fellowship-chain-url wss://polkadot-collectives-rpc.polkadot.io \
  --referendum 1777 \
  --fellowship 425

# List fellowship ongoing referendas at specific block
npx polkadot-referenda-tester@latest list \
  --fellowship-chain-url wss://polkadot-collectives-rpc.polkadot.io,7473112 \
  --status ongoing

# Test some fellowship ref alone
npx polkadot-referenda-tester@latest test \
  --fellowship-chain-url wss://polkadot-collectives-rpc.polkadot.io \
  --fellowship 425

# Create and test a governance referendum from call data
npx polkadot-referenda-tester@latest test \
  --governance-chain-url wss://asset-hub-polkadot-rpc.n.dwellir.com \
  --call-to-create-governance-referendum 0x1503...

# Create and test a governance referendum with a preimage
npx polkadot-referenda-tester@latest test \
  --governance-chain-url wss://asset-hub-polkadot-rpc.n.dwellir.com \
  --call-to-note-preimage-for-governance-referendum 0x1e00... \
  --call-to-create-governance-referendum 0x1503...

# Create and test a fellowship referendum from call data
npx polkadot-referenda-tester@latest test \
  --fellowship-chain-url wss://polkadot-collectives-rpc.polkadot.io \
  --call-to-create-fellowship-referendum 0x1703...

# Create and test a fellowship referendum with a preimage
npx polkadot-referenda-tester@latest test \
  --fellowship-chain-url wss://polkadot-collectives-rpc.polkadot.io \
  --call-to-note-preimage-for-fellowship-referendum 0x1e00... \
  --call-to-create-fellowship-referendum 0x1703...

# Create both governance and fellowship referenda from call data
npx polkadot-referenda-tester@latest test \
  --governance-chain-url wss://asset-hub-polkadot-rpc.n.dwellir.com \
  --fellowship-chain-url wss://polkadot-collectives-rpc.polkadot.io \
  --call-to-create-governance-referendum 0x1503... \
  --call-to-create-fellowship-referendum 0x1703...

# Chain referenda: run several steps, in order, on the same forked network.
# Each --then segment takes the same per-referendum flags as the first step
# (-r/-f, --call-to-create-*, --call-to-note-preimage-*, --pre-call, --pre-origin,
# --post-test, --post-test-args); chain URLs and other run-level flags go first.
# This example authorizes the v2.5.0 upgrade (1942, whitelisted by fellowship 612), applies
# the release WASMs with a post-test, then runs 1944, whose call only decodes on v2.5.0.
npx polkadot-referenda-tester@latest test \
  --governance-chain-url wss://asset-hub-polkadot-rpc.n.dwellir.com \
  --fellowship-chain-url wss://polkadot-collectives-rpc.polkadot.io \
  --referendum 1942 --fellowship 612 \
  --post-test apply-authorized-upgrade \
  --post-test-args '{"release":"https://github.com/polkadot-fellows/runtimes/releases/tag/v2.5.0"}' \
  --then --referendum 1944 --post-test dump-chain-events
```

A step may use an existing ID or a creation call, and a run may mix both (for example create a referendum first, then execute an existing one). A failing step stops the run, and the later steps do not execute. Each step's post-test receives `step: { index, count, referendumId, fellowshipReferendumId }` in its context.

Each release on npm ships an `npm-shrinkwrap.json`, so `npx` installs exactly the dependency versions that were tested for that release, and each release is published from GitHub Actions with a provenance attestation showing which commit and workflow built it. Pin a version (`npx polkadot-referenda-tester@1.0.0 …`) to run the same tool every time.

## Post-tests

`--post-test` runs a module against the live forks after a referendum executes, so a run can check the effects of the proposal. The tool includes two post-tests. Reference them by bare name; this works from a clone, a global install, or `npx`:

| Name | What it does |
| --- | --- |
| `apply-authorized-upgrade` | Matches each fork's `System.AuthorizedUpgrade` against the blake2-256 of a GitHub release's WASM assets, applies the upgrade, builds the blocks where migrations run, then verifies `:code` and `spec_version`. Args: `release` (release URL, `owner/repo@tag`, or a bare fellows tag), `wasmDir`, `blocksAfterUpgrade`, `maxMigrationBlocks`, `only`, `failOnMissing`. |
| `dump-chain-events` | Prints decoded extrinsics and events per fork, read from the in-process Chopsticks chain. Args: `blocks`, `only`, `all`, `verbose`. |

A value containing a path separator or a file extension loads your own module instead, resolved against the working directory:

```bash
npx polkadot-referenda-tester@latest test --governance-chain-url <url> -r 1777 --post-test ./my-post-test.mjs
```

A post-test exports a function as `default`, `postTest`, or `run`, receives `{ main, chains, args, step }`, and throws to fail the run. Each entry in `chains` contains `{ label, specName, network, kind, wsEndpoint, chain }`, where `chain` is the live Chopsticks `Blockchain`. Build blocks with `chain.newBlock()` so cross-chain message delivery works. `.mjs`, `.js` and `.cjs` always load; `.ts` requires Node with type stripping (>= 22.18 or >= 23.6).

A post-test is ordinary JavaScript that runs with your user's permissions, so only run post-tests you trust.

## Bridged referenda (Polkadot Fellowship → Kusama governance)

When `--fellowship-chain-url` points at a Polkadot chain (Collectives) and `--governance-chain-url` points at a Kusama chain (Kusama Asset Hub), the tool auto-detects the bridged scenario and:

1. Forks five chains locally: Polkadot Collectives, Polkadot Asset Hub, Polkadot Bridge Hub, Kusama Asset Hub and Kusama Bridge Hub.
2. Runs the fellowship referendum on Polkadot Collectives, which sends the `whitelist_call` towards Kusama Asset Hub over the Polkadot↔Kusama bridge.
3. Relays the bridge message between the two Bridge Hubs and checks its delivery: `MessageAccepted` on Polkadot Bridge Hub, `MessagesReceived` on Kusama Bridge Hub and `MessageQueue.Processed { success: true }` on Kusama Asset Hub. A missing marker fails the run. A missing `Whitelist.CallWhitelisted` on Kusama Asset Hub only prints a warning, because a failed `Transact` does not fail the XCM message that carries it.
4. If `--call-to-create-governance-referendum` is also supplied, runs the Kusama Asset Hub WhitelistedCaller referendum so the whitelisted call actually dispatches.

```bash
npx polkadot-referenda-tester@latest test \
  --fellowship-chain-url 'wss://polkadot-collectives-rpc.polkadot.io' \
  --governance-chain-url 'wss://kusama-asset-hub-rpc.polkadot.io' \
  --bridge-hub-polkadot-url 'wss://polkadot-bridge-hub-rpc.polkadot.io' \
  --bridge-hub-kusama-url 'wss://kusama-bridge-hub-rpc.polkadot.io' \
  --call-to-create-fellowship-referendum '0x3d003e0201fc1f0005010100a10f05082f0000310202090300a10f00010004060300885e003ad2bf340fd1fe8c8434d8ac346d6afc77e7bb2d1c76340d47a0c2983225e64b010a000000' \
  --call-to-create-governance-referendum '0x5c005d0d02d183ea00b7326c6121ce8569a3d9ca4eb3a2bc2ab4cf1e326ac02bec712ff69223010000010a000000' \
  --verbose
```

Notes:

- A fellowship referendum is required (`--fellowship <id>` or `--call-to-create-fellowship-referendum`); the governance referendum is optional.
- `--asset-hub-polkadot-url`, `--bridge-hub-polkadot-url` and `--bridge-hub-kusama-url` default to the canonical polkadot.io RPCs (shown explicitly above) — override them to fork at a specific block (`url,block`) or use a chopsticks YAML config.
- Extra chains passed via `--additional-chains` (e.g. the Polkadot/Kusama relays) are auto-routed onto the correct side of the bridge.
- Only the Polkadot fellowship → Kusama governance direction is currently supported.

## Local Development

```bash
npm ci
npm run build

# Run locally
npm run cli -- test \
  --governance-chain-url wss://asset-hub-polkadot-rpc.n.dwellir.com \
  --referendum 1777
```

## Options

| Flag | Description |
| --- | --- |
| `--governance-chain-url <url>` | Governance chain RPC endpoint. Format: `url`, `url,block` (e.g., `wss://polkadot.io,12345`) or a path to a chopsticks YAML config |
| `-r, --referendum <id>` | Governance referendum ID to test |
| `--fellowship-chain-url <url>` | Fellowship chain RPC endpoint, in the same formats (required for a fellowship referendum) |
| `-f, --fellowship <id>` | Fellowship referendum ID for whitelisting scenarios |
| `--pre-call <hex>` | Hex string of a call to execute before the referendum of a step with one referendum (via Scheduler.Inline) |
| `--pre-origin <origin>` | Origin of the pre-call (e.g., `"Root"`, `"WhitelistedCaller"`, `"Origins.Treasurer"`), or a signed origin: `"Alice"` (the tool funds Alice on the fork) or `"Signed:<address>"` (SS58 or hex; pays from its balance on the fork), e.g. to note an extra preimage the way a proposer would; requires `--pre-call` |
| `--additional-chains <urls>` | Comma-separated list of additional chain URLs to monitor for XCM events. Format: `url` or `url,block` |
| `--call-to-create-governance-referendum <hex>` | Call data to create a governance referendum (hex). Mutually exclusive with `--referendum` |
| `--call-to-note-preimage-for-governance-referendum <hex>` | Call data to note preimage for governance referendum (hex, optional; requires `--call-to-create-governance-referendum`) |
| `--call-to-create-fellowship-referendum <hex>` | Call data to create a fellowship referendum (hex). Mutually exclusive with `--fellowship` |
| `--call-to-note-preimage-for-fellowship-referendum <hex>` | Call data to note preimage for fellowship referendum (hex, optional; requires `--call-to-create-fellowship-referendum`) |
| `--asset-hub-polkadot-url <url>` | Polkadot Asset Hub RPC endpoint (bridged scenario). Defaults to `wss://polkadot-asset-hub-rpc.polkadot.io` |
| `--bridge-hub-polkadot-url <url>` | Polkadot Bridge Hub RPC endpoint (bridged scenario). Defaults to `wss://polkadot-bridge-hub-rpc.polkadot.io` |
| `--bridge-hub-kusama-url <url>` | Kusama Bridge Hub RPC endpoint (bridged scenario). Defaults to `wss://kusama-bridge-hub-rpc.polkadot.io` |
| `--bridge-pump-rounds <n>` | Max bridge pump rounds before giving up (bridged scenario, default: `8`) |
| `--post-test <module>` | Module run against the live forks after the referendum executes: a bundled name (`apply-authorized-upgrade`, `dump-chain-events`) or a path to your own (`./my-post-test.mjs`). See [Post-tests](#post-tests) |
| `--post-test-args <json>` | Value passed to the post-test as `args` (parsed as JSON when possible); requires `--post-test` |
| `--then` | Separator starting another referendum step on the same forked network; repeat per step. Takes the same per-referendum flags as the first step |
| `-v, --verbose` | Enable verbose logging |
| `--no-cleanup` | Leave the Chopsticks forks running after the run for manual inspection |
| `-h, --help` | Display help for command |

## Dev Scripts

```bash
npm run build          # compile to dist/
npm run cli -- test    # run directly from source with tsx
npm run lint           # lint with Biome
npm run lint:fix       # fix lint issues with Biome
npm run format         # format with Biome
```

## Security

See [SECURITY.md](SECURITY.md) for how to report a vulnerability privately.

## License

[MIT-0](LICENSE) (MIT No Attribution): you may use, copy, modify and distribute this software for any purpose, without attribution. It is provided "as is", without warranty of any kind.
