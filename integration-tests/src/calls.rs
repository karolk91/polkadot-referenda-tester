use anyhow::{Context, Result};
use sp_crypto_hashing::blake2_256;
use subxt::dynamic::{self, Value};
use subxt_signer::sr25519::dev;

use crate::context::{current_block, Client};

#[derive(Clone, Copy, Debug)]
pub enum ReferendaPallet {
    Governance,
    Fellowship,
}

impl ReferendaPallet {
    fn name(self) -> &'static str {
        match self {
            ReferendaPallet::Governance => "Referenda",
            ReferendaPallet::Fellowship => "FellowshipReferenda",
        }
    }
}

#[derive(Clone, Copy, Debug)]
pub struct Origin {
    pub caller: &'static str,
    pub variant: &'static str,
}

pub const ROOT: Origin = Origin {
    caller: "system",
    variant: "Root",
};

impl Origin {
    pub fn governance_track(track: &'static str) -> Origin {
        match track {
            "Root" => ROOT,
            variant => Origin {
                caller: "Origins",
                variant,
            },
        }
    }
}

#[derive(Clone, Copy, Debug)]
pub enum ProposalReference {
    Lookup,
    Inline,
}

#[derive(Clone, Debug)]
pub struct ReferendumCalls {
    pub preimage: Option<String>,
    pub submit: String,
}

pub struct SubmittedReferendum {
    pub referendum_id: u32,
    pub block_number: u32,
}

pub fn hex_of(bytes: &[u8]) -> String {
    format!("0x{}", hex::encode(bytes))
}

async fn call_bytes(
    client: &Client,
    pallet: &str,
    call: &str,
    fields: Vec<Value>,
) -> Result<Vec<u8>> {
    current_block(client)
        .await?
        .transactions()
        .call_data(&dynamic::transaction(pallet, call, fields))
        .with_context(|| format!("failed to encode {pallet}.{call}"))
}

pub async fn remark(client: &Client, text: &str) -> Result<Vec<u8>> {
    call_bytes(client, "System", "remark", vec![Value::from_bytes(text)]).await
}

pub async fn authorize_upgrade(client: &Client) -> Result<Vec<u8>> {
    call_bytes(
        client,
        "System",
        "authorize_upgrade",
        vec![Value::from_bytes([1u8; 32])],
    )
    .await
}

pub async fn authorize_upgrade_without_checks(
    client: &Client,
    code_hash: [u8; 32],
) -> Result<Vec<u8>> {
    call_bytes(
        client,
        "System",
        "authorize_upgrade_without_checks",
        vec![Value::from_bytes(code_hash)],
    )
    .await
}

pub async fn note_preimage(client: &Client, bytes: &[u8]) -> Result<Vec<u8>> {
    call_bytes(
        client,
        "Preimage",
        "note_preimage",
        vec![Value::from_bytes(bytes)],
    )
    .await
}

pub async fn fellowship_core_approve(client: &Client, who: [u8; 32], rank: u16) -> Result<Vec<u8>> {
    call_bytes(
        client,
        "FellowshipCore",
        "approve",
        vec![Value::from_bytes(who), Value::u128(rank.into())],
    )
    .await
}

pub async fn submit_call(
    client: &Client,
    pallet: ReferendaPallet,
    origin: Origin,
    proposal: Value,
) -> Result<String> {
    let bytes = call_bytes(
        client,
        pallet.name(),
        "submit",
        vec![
            Value::unnamed_variant(
                origin.caller,
                vec![Value::unnamed_variant(origin.variant, vec![])],
            ),
            proposal,
            Value::unnamed_variant("After", vec![Value::u128(0)]),
        ],
    )
    .await?;
    Ok(hex_of(&bytes))
}

pub fn lookup_proposal(hash: [u8; 32], len: u32) -> Value {
    Value::unnamed_variant(
        "Lookup",
        vec![Value::from_bytes(hash), Value::u128(len.into())],
    )
}

pub async fn referendum_calls(
    client: &Client,
    pallet: ReferendaPallet,
    origin: Origin,
    proposal: &[u8],
    reference: ProposalReference,
) -> Result<ReferendumCalls> {
    match reference {
        ProposalReference::Lookup => Ok(ReferendumCalls {
            preimage: Some(hex_of(&note_preimage(client, proposal).await?)),
            submit: submit_call(
                client,
                pallet,
                origin,
                lookup_proposal(blake2_256(proposal), proposal.len() as u32),
            )
            .await?,
        }),
        ProposalReference::Inline => Ok(ReferendumCalls {
            preimage: None,
            submit: submit_call(
                client,
                pallet,
                origin,
                Value::unnamed_variant("Inline", vec![Value::from_bytes(proposal)]),
            )
            .await?,
        }),
    }
}

fn decoded_hex(hex_call: &str) -> Result<Vec<u8>> {
    hex::decode(hex_call.trim_start_matches("0x"))
        .with_context(|| format!("invalid call hex {hex_call}"))
}

async fn alice_transaction_block(client: &Client, hex_call: &str) -> Result<u32> {
    let mut transactions = current_block(client).await?.transactions();
    let payload = transactions
        .from_call_data_bytes(&decoded_hex(hex_call)?)
        .context("failed to decode the call data")?;
    let transaction = transactions
        .sign_and_submit_then_watch_default(&payload, &dev::alice())
        .await
        .context("failed to submit the transaction")?
        .wait_for_finalized()
        .await
        .context("no finalized block with the transaction")?;
    let block_number = transaction
        .at()
        .await
        .context("failed to read the block of the transaction")?
        .block_number();
    transaction
        .wait_for_success()
        .await
        .context("transaction dispatch failed")?;
    Ok(u32::try_from(block_number)?)
}

pub async fn submit_referendum(
    client: &Client,
    pallet: ReferendaPallet,
    calls: &ReferendumCalls,
) -> Result<SubmittedReferendum> {
    if let Some(preimage) = &calls.preimage {
        alice_transaction_block(client, preimage)
            .await
            .context("Preimage.note_preimage failed")?;
    }
    let block_number = alice_transaction_block(client, &calls.submit)
        .await
        .with_context(|| format!("{}.submit failed", pallet.name()))?;

    let referendum_count = current_block(client)
        .await?
        .storage()
        .fetch(
            dynamic::storage::<(), u32>(pallet.name(), "ReferendumCount"),
            (),
        )
        .await
        .with_context(|| format!("no {}.ReferendumCount", pallet.name()))?
        .decode()
        .with_context(|| format!("failed to decode {}.ReferendumCount", pallet.name()))?;
    let referendum_id = referendum_count - 1;
    log::info!(
        "{} referendum #{referendum_id} submitted at block #{block_number}",
        pallet.name()
    );
    Ok(SubmittedReferendum {
        referendum_id,
        block_number,
    })
}
