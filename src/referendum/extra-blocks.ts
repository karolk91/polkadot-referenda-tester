import type { ChopsticksManager } from '../network/chopsticks-manager';
import type { SubstrateApi } from '../types/substrate-api';
import { blockEvents, type ParsedEvent } from '../utils/events';
import type { Logger } from '../utils/logger';

const MAX_EXTRA_BLOCKS = 2;

export interface BlockBuilderChain {
  api: SubstrateApi;
  chopsticks: ChopsticksManager;
}

export async function eventsWithExtraBlocks(
  { api, chopsticks }: BlockBuilderChain,
  logger: Logger,
  isComplete: (events: ParsedEvent[]) => boolean,
  extraBlockMessage: string
): Promise<ParsedEvent[]> {
  const events = await blockEvents(api);
  for (let extraBlocks = 0; extraBlocks < MAX_EXTRA_BLOCKS && !isComplete(events); extraBlocks++) {
    logger.info(extraBlockMessage);
    await chopsticks.newBlock();
    events.push(...(await blockEvents(api)));
  }
  return events;
}
