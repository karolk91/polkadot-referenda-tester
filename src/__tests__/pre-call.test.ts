import { describe, expect, it } from 'vitest';
import { parseOriginString } from '../referendum/pre-call';
import { createTestLogger } from './helpers';

const ALICE_ACCOUNT = '0xd43593c715fdd31c61141abd04a99fd6822c8558854ccde39a5684e7a56da27d';
const ALICE_POLKADOT_ADDRESS = '15oF4uVJwmo4TdGW7VfQxNLavjCXviqxT9S1MgbjMNHr6Sp5';

describe('parseOriginString', () => {
  it.each([
    ['Root', { System: 'Root' }],
    ['Origins.Treasurer', { Origins: 'Treasurer' }],
    ['Council.Members', { Council: 'Members' }],
    ['WhitelistedCaller', { Origins: 'WhitelistedCaller' }],
    ['WishForChange', { Origins: 'WishForChange' }],
  ])('origin of %s', (originString, expected) => {
    expect(parseOriginString(originString, createTestLogger())).toEqual(expected);
  });

  it('Origins variant of TechnicalMaintenance and ProsperityEmergency', () => {
    for (const origin of ['TechnicalMaintenance', 'ProsperityEmergency']) {
      expect(
        parseOriginString(origin, createTestLogger()),
        'Asset Hub Polkadot has both tracks since fellows v2.5.0, and System has no origin with such a name'
      ).toEqual({ Origins: origin });
    }
  });

  it('signed origin of Alice', () => {
    expect(
      parseOriginString('Alice', createTestLogger()),
      'a pre-call such as Preimage.note_preimage runs as a regular account and pays its deposit'
    ).toEqual({ System: { Signed: ALICE_ACCOUNT } });
  });

  it('signed origin of an account given as an SS58 address of any network or as hex', () => {
    for (const account of [ALICE_POLKADOT_ADDRESS, ALICE_ACCOUNT]) {
      expect(parseOriginString(`Signed:${account}`, createTestLogger())).toEqual({
        System: { Signed: ALICE_ACCOUNT },
      });
    }
  });

  it('error for a signed origin without a valid account', () => {
    expect(() => parseOriginString('Signed:not-an-account', createTestLogger())).toThrow(
      'Invalid account in --pre-origin "Signed:not-an-account"'
    );
  });

  it('System origin with a warning for an unknown name', () => {
    const logger = createTestLogger();
    expect(parseOriginString('NonExistentOrigin', logger)).toEqual({ System: 'NonExistentOrigin' });
    expect(logger.warn, 'the integration tests rely on this warning').toHaveBeenCalledWith(
      expect.stringContaining('Unknown origin format')
    );
  });
});
