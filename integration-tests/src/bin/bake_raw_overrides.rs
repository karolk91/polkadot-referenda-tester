use anyhow::{Context, Result};
use serde_json::{Map, Value};
use std::path::Path;

use harness::calls::hex_of;
use harness::chains::{ChainDef, SPEC_GENERATION_NETWORKS};
use harness::network_config::{cached_spec_path, runtime_path};

const CHECK_FLAG: &str = "--check";
const RAW_TOP_POINTER: &str = "/genesis/raw/top";
const RUNTIME_CODE_KEY: &str = "0x3a636f6465";

fn spec_file(path: &Path) -> Result<(String, Value)> {
    let text = std::fs::read_to_string(path)
        .with_context(|| format!("failed to read {}", path.display()))?;
    let spec = serde_json::from_str(&text)
        .with_context(|| format!("failed to parse {}", path.display()))?;
    Ok((text, spec))
}

fn raw_top(spec: &Value) -> Result<&Map<String, Value>> {
    spec.pointer(RAW_TOP_POINTER)
        .and_then(Value::as_object)
        .context("no genesis.raw.top object")
}

fn raw_top_mut(spec: &mut Value) -> Result<&mut Map<String, Value>> {
    spec.pointer_mut(RAW_TOP_POINTER)
        .and_then(Value::as_object_mut)
        .context("no genesis.raw.top object")
}

fn out_of_sync_entries(spec: &Value, raw_override: &Value) -> Result<Map<String, Value>> {
    let top = raw_top(spec)?;
    Ok(raw_top(raw_override)?
        .iter()
        .filter(|(key, value)| top.get(*key) != Some(*value))
        .map(|(key, value)| (key.clone(), value.clone()))
        .collect())
}

fn has_current_runtime(chain: &ChainDef) -> Result<bool> {
    let path = cached_spec_path(chain);
    let (_, spec) = spec_file(&path)?;
    let code = raw_top(&spec)?
        .get(RUNTIME_CODE_KEY)
        .and_then(Value::as_str)
        .with_context(|| format!("no runtime code in {}", path.display()))?;
    let wasm_path = runtime_path(chain)?;
    let wasm = std::fs::read(&wasm_path).with_context(|| format!("failed to read {wasm_path}"))?;
    Ok(code == hex_of(&wasm))
}

fn bake(path: &Path, raw_override: &Value, rewrite: bool) -> Result<usize> {
    let (original, mut spec) = spec_file(path)?;
    anyhow::ensure!(
        serde_json::to_string_pretty(&spec)? == original,
        "{} changes under a serde_json round trip, so a rewrite would reformat the whole file",
        path.display()
    );

    let stale = out_of_sync_entries(&spec, raw_override)?;
    for key in stale.keys() {
        log::info!("{}: out of sync key {key}", path.display());
    }
    let stale_count = stale.len();
    if !rewrite || stale_count == 0 {
        return Ok(stale_count);
    }
    raw_top_mut(&mut spec)?.extend(stale);
    std::fs::write(path, serde_json::to_string_pretty(&spec)?)
        .with_context(|| format!("failed to write {}", path.display()))?;
    Ok(stale_count)
}

fn main() -> Result<()> {
    env_logger::Builder::from_env(env_logger::Env::default().default_filter_or("info")).init();
    let check_only = std::env::args().any(|arg| arg == CHECK_FLAG);

    let mut stale_runtime_specs = Vec::new();
    for chain in SPEC_GENERATION_NETWORKS
        .iter()
        .flat_map(|network| network.chains())
    {
        if !has_current_runtime(chain)? {
            stale_runtime_specs.push(chain.chain_name);
        }
    }
    anyhow::ensure!(
        stale_runtime_specs.is_empty(),
        "runtime code of the cached specs of {stale_runtime_specs:?} differs from the fast-runtime WASM files; regenerate all specs with generate_chain_specs"
    );

    let mut unwritten_count = 0;
    for network in SPEC_GENERATION_NETWORKS {
        let chains = std::iter::once((&network.relay.chain, !check_only)).chain(
            network
                .parachains
                .iter()
                .map(|parachain| (&parachain.chain, false)),
        );
        for (chain, rewrite) in chains {
            let Some(raw_override) = chain.raw_override else {
                continue;
            };
            let path = cached_spec_path(chain);
            anyhow::ensure!(path.exists(), "no cached spec {}", path.display());
            let stale_count = bake(&path, &raw_override(), rewrite)?;
            if !rewrite {
                unwritten_count += stale_count;
            }
        }
    }
    anyhow::ensure!(
        unwritten_count == 0,
        "{unwritten_count} raw override key(s) out of sync with the cached specs; a parachain spec change desyncs it from the relay spec, so regenerate all specs with generate_chain_specs"
    );
    log::info!("cached specs in sync with the fast-runtime WASM files and the raw overrides");
    Ok(())
}
