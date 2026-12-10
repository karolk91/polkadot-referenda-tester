import { describe, expect, it } from 'vitest';
import type { PreCall, ReferendumStep } from '../types';
import { describeStep, storageInjections } from '../utils/referendum-steps';

const GOVERNANCE_EXISTING: ReferendumStep = {
  referenda: { kind: 'governance', governance: { kind: 'existing', id: 1944 } },
};
const FELLOWSHIP_EXISTING: ReferendumStep = {
  referenda: { kind: 'fellowship', fellowship: { kind: 'existing', id: 613 } },
};
const GOVERNANCE_CREATION: ReferendumStep = {
  referenda: { kind: 'governance', governance: { kind: 'create', submitCall: '0xaa' } },
  postTest: { module: 'post-tests/dump.mjs' },
};
const FELLOWSHIP_CREATION_THEN_GOVERNANCE: ReferendumStep = {
  referenda: {
    kind: 'fellowshipThenGovernance',
    fellowship: { kind: 'create', submitCall: '0xbb' },
    governance: { kind: 'existing', id: 1942 },
  },
};

function governancePreCall(origin: string): ReferendumStep {
  const preCall: PreCall = { call: '0x0500', origin };
  return { referenda: { kind: 'governance', governance: { kind: 'existing', id: 1 }, preCall } };
}

function fellowshipPreCall(origin: string): ReferendumStep {
  const preCall: PreCall = { call: '0x0500', origin };
  return { referenda: { kind: 'fellowship', fellowship: { kind: 'existing', id: 2 }, preCall } };
}

describe('storageInjections', () => {
  it('funded Alice for a governance creation and a ranked Alice for a fellowship creation', () => {
    expect(
      storageInjections([GOVERNANCE_EXISTING, FELLOWSHIP_CREATION_THEN_GOVERNANCE]),
      'the fork of each chain must prepare Alice before the first step, for a creation in any later step'
    ).toEqual({ governance: undefined, fellowship: 'fellowship' });
    expect(storageInjections([FELLOWSHIP_EXISTING, GOVERNANCE_CREATION])).toEqual({
      governance: 'alice-account',
      fellowship: undefined,
    });
  });

  it('funded Alice on the chain of a pre-call with the Alice origin', () => {
    expect(
      storageInjections([governancePreCall('Alice')]),
      'Alice pays the deposits of her pre-call, for example of Preimage.note_preimage'
    ).toEqual({ governance: 'alice-account', fellowship: undefined });
    expect(storageInjections([fellowshipPreCall('Alice')])).toEqual({
      governance: undefined,
      fellowship: 'alice-account',
    });
  });

  it('no injection for pre-calls with other origins', () => {
    expect(
      storageInjections([
        governancePreCall('Root'),
        fellowshipPreCall('Signed:15oF4uVJwmo4TdGW7VfQxNLavjCXviqxT9S1MgbjMNHr6Sp5'),
      ]),
      'an account given by address pays from its own balance on the forked chain'
    ).toEqual({ governance: undefined, fellowship: undefined });
  });
});

describe('describeStep', () => {
  it('fellowship before governance, then the post-test file name', () => {
    expect(
      describeStep({
        referenda: {
          kind: 'fellowshipThenGovernance',
          fellowship: { kind: 'existing', id: 612 },
          governance: { kind: 'existing', id: 1942 },
        },
      })
    ).toBe('fellowship #612 + governance #1942');
    expect(describeStep(GOVERNANCE_CREATION)).toBe(
      'create governance referendum + post-test dump.mjs'
    );
  });
});
