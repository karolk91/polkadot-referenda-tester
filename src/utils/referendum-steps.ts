import * as path from 'path';
import type { PreCall, ReferendumSource, ReferendumStep } from '../types';
import { ALICE_PRE_ORIGIN } from './alice';
import type { StorageInjection } from './chopsticks-config';

export function governanceSource(step: ReferendumStep): ReferendumSource | undefined {
  return 'governance' in step.referenda ? step.referenda.governance : undefined;
}

export function fellowshipSource(step: ReferendumStep): ReferendumSource | undefined {
  return 'fellowship' in step.referenda ? step.referenda.fellowship : undefined;
}

export function preCallOf(step: ReferendumStep): PreCall | undefined {
  return 'preCall' in step.referenda ? step.referenda.preCall : undefined;
}

export interface ReferendumRoles {
  governance: boolean;
  fellowship: boolean;
}

export function referendumPresence(steps: ReferendumStep[]): ReferendumRoles {
  return {
    governance: steps.some((step) => governanceSource(step) !== undefined),
    fellowship: steps.some((step) => fellowshipSource(step) !== undefined),
  };
}

export interface RoleInjections {
  governance?: StorageInjection;
  fellowship?: StorageInjection;
}

export function storageInjections(steps: ReferendumStep[]): RoleInjections {
  const creations = {
    governance: steps.some((step) => governanceSource(step)?.kind === 'create'),
    fellowship: steps.some((step) => fellowshipSource(step)?.kind === 'create'),
  };
  const alicePreCallKinds = new Set(
    steps
      .filter((step) => preCallOf(step)?.origin === ALICE_PRE_ORIGIN)
      .map((step) => step.referenda.kind)
  );
  return {
    governance:
      creations.governance || alicePreCallKinds.has('governance') ? 'alice-account' : undefined,
    fellowship: creations.fellowship
      ? 'fellowship'
      : alicePreCallKinds.has('fellowship')
        ? 'alice-account'
        : undefined,
  };
}

function sourceDescription(source: ReferendumSource | undefined, description: string): string[] {
  if (!source) return [];
  return [
    source.kind === 'existing'
      ? `${description} #${source.id}`
      : `create ${description} referendum`,
  ];
}

export function describeStep(step: ReferendumStep): string {
  return [
    ...sourceDescription(fellowshipSource(step), 'fellowship'),
    ...sourceDescription(governanceSource(step), 'governance'),
    ...(step.postTest ? [`post-test ${path.basename(step.postTest.module)}`] : []),
  ].join(' + ');
}
