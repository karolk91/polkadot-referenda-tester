import { u8aToHex } from '@polkadot/util';
import { decodeAddress } from '@polkadot/util-crypto';
import type { HexString } from 'polkadot-api';
import { blockNumber } from '../network/chain-client';
import type { ChopsticksManager } from '../network/chopsticks-manager';
import type { PreCall, TaskAddress } from '../types';
import type { SubstrateApi } from '../types/substrate-api';
import { ALICE_PRE_ORIGIN } from '../utils/alice';
import { isEvent, type ParsedEvent, printEvents } from '../utils/events';
import { stringify } from '../utils/json';
import type { Logger } from '../utils/logger';
import { ALICE_ADDRESS } from '../utils/storage-constants';
import { executionFailures } from './execution-result-checker';
import { eventsWithExtraBlocks } from './extra-blocks';
import type { SchedulerManager } from './scheduler-manager';

const SIGNED_ORIGIN_PREFIX = 'Signed:';
const ACCOUNT_ID_LENGTH = 32;

const GOVERNANCE_ORIGINS = new Set([
  'WhitelistedCaller',
  'WishForChange',
  'StakingAdmin',
  'Treasurer',
  'LeaseAdmin',
  'FellowshipAdmin',
  'GeneralAdmin',
  'AuctionAdmin',
  'ReferendumCanceller',
  'ReferendumKiller',
  'SmallTipper',
  'BigTipper',
  'SmallSpender',
  'MediumSpender',
  'BigSpender',
  'TechnicalMaintenance',
  'ProsperityEmergency',
]);

export interface PreCallChain {
  api: SubstrateApi;
  chopsticks: ChopsticksManager;
  scheduler: SchedulerManager;
}

function accountId(account: string, originString: string): HexString {
  let bytes: Uint8Array;
  try {
    bytes = decodeAddress(account);
  } catch (error) {
    throw new Error(
      `Invalid account in --pre-origin "${originString}": ${(error as Error).message}`
    );
  }
  if (bytes.length !== ACCOUNT_ID_LENGTH) {
    throw new Error(
      `Invalid account in --pre-origin "${originString}": ${bytes.length} bytes instead of ${ACCOUNT_ID_LENGTH}`
    );
  }
  return u8aToHex(bytes) as HexString;
}

export function signedOriginAccount(originString: string): HexString | undefined {
  if (originString === ALICE_PRE_ORIGIN) return accountId(ALICE_ADDRESS, originString);
  if (!originString.startsWith(SIGNED_ORIGIN_PREFIX)) return undefined;
  return accountId(originString.slice(SIGNED_ORIGIN_PREFIX.length), originString);
}

export function parseOriginString(originString: string, logger: Logger): Record<string, unknown> {
  if (originString === 'Root') {
    return { System: 'Root' };
  }
  const signer = signedOriginAccount(originString);
  if (signer) {
    return { System: { Signed: signer } };
  }
  if (originString.includes('.')) {
    const [palletOrType, variant] = originString.split('.');
    return { [palletOrType]: variant };
  }
  if (GOVERNANCE_ORIGINS.has(originString)) {
    return { Origins: originString };
  }
  logger.warn(`Unknown origin format "${originString}", treating as System origin`);
  return { System: originString };
}

function isDispatchOf(event: ParsedEvent, task: TaskAddress): boolean {
  if (!isEvent(event, 'Scheduler', 'Dispatched')) return false;
  const [block, index] = (event.data as { task: [number, number] }).task;
  return block === task.block && index === task.index;
}

export async function executePreCall(
  preCall: PreCall,
  { api, chopsticks, scheduler }: PreCallChain,
  logger: Logger
): Promise<void> {
  logger.section('Executing Pre-Call');
  logger.debug(`Pre-call hex: ${preCall.call.substring(0, 66)}...`);
  const origin = parseOriginString(preCall.origin ?? 'Root', logger);
  logger.info(`Pre-call origin: ${stringify(origin)}`);

  const preCallBlock = await scheduler.nextAgendaBlock();
  logger.startSpinner(`Injecting pre-call into Scheduler at block ${preCallBlock}...`);
  const task = await scheduler.appendInlineCall(preCall.call, origin, preCallBlock);
  logger.succeedSpinner(`Pre-call injected into Scheduler at block ${preCallBlock}`);

  logger.startSpinner('Creating block to execute pre-call...');
  await chopsticks.newBlock();
  const events = await eventsWithExtraBlocks(
    { api, chopsticks },
    logger,
    (blockEvents) => blockEvents.some((event) => isDispatchOf(event, task)),
    'No Scheduler.Dispatched event for the pre-call in this block (in the first block after the fork the scheduler block number can be below Scheduler.IncompleteSince) — building another block'
  );
  logger.succeedSpinner(`Pre-call executed at block ${await blockNumber(api)}`);

  printEvents('Pre-call events:', events, logger);
  const failures = executionFailures(events, task, logger);
  if (failures.length === 0) {
    logger.success('Pre-call executed successfully');
  } else {
    logger.warn(`Pre-call dispatch failed: ${failures.join('; ')}`);
  }
}
