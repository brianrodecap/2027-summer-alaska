import { describe, expect, it } from 'vitest';

import type { DayRow, Scenario, ScenarioTrack } from '../../model/types';
import { planChoices } from './scenarioSelection';

// Synthetic tracks: only the fields planChoices reads are meaningful.
const track = (id: string, groupKey: string, active: boolean, rows: DayRow[] = []) =>
  ({
    scenario: { _id: id } as Scenario,
    notes: [],
    rows,
    groupKey,
    active,
    members: { activityIds: [], transitIds: [], stayIds: [] },
  }) satisfies ScenarioTrack;

const box = (order: number, tracks: ScenarioTrack[]): DayRow => ({
  type: 'box',
  key: `box${order}`,
  zone: null,
  order,
  tracks,
});

const ids = (choices: ScenarioTrack[][]) => choices.map((g) => g.map((t) => t.scenario._id));

describe('planChoices: the choices a day offers, in timeline order', () => {
  // A day whose outer plans each lead somewhere; the backup has a retry inside.
  const retry = box(2, [track('flies', 'retry', true), track('grounded', 'retry', false)]);
  const outer = box(1, [track('relaxed', 'outer', false), track('backup', 'outer', true, [retry])]);

  it('offers each group, then the plans nested in its active plan', () => {
    expect(ids(planChoices([outer]))).toEqual([
      ['relaxed', 'backup'],
      ['flies', 'grounded'],
    ]);
  });

  it('offers the plans nested in a one-plan group, though not the group itself', () => {
    const backupOnly = box(1, [track('backup', 'solo', true, [retry])]);
    expect(ids(planChoices([backupOnly]))).toEqual([['flies', 'grounded']]);
  });

  it('offers nothing for a group with one plan, or one with no active plan', () => {
    const single = box(1, [track('bonus', 'solo', true)]);
    const gone = box(2, [track('a', 'g', false), track('b', 'g', false)]);
    expect(planChoices([single, gone])).toEqual([]);
  });

  it('offers several groups on one day as separate choices', () => {
    const both = box(1, [
      track('a1', 'a', true),
      track('a2', 'a', false),
      track('b1', 'b', false),
      track('b2', 'b', true),
    ]);
    expect(ids(planChoices([both]))).toEqual([
      ['a1', 'a2'],
      ['b1', 'b2'],
    ]);
  });
});
