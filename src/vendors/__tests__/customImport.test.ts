import { describe, expect, it } from 'vitest';
import { parseCustomDataset } from '../data/customImport';

describe('parseCustomDataset', () => {
  it('parses quoted CSV rows with flexible header names', () => {
    const csv = `teamNumber,Name,total_opr,drivetrain,pitNotes,tags
18422,"Iron, Foundry",118.5,mecanum,"Fast cycle; needs hang","Fast Cycle|Sample"
25410,Solstice Rookies,62,tank,"Watch auto lane","Rookie"`;

    const payload = parseCustomDataset(csv, 'pit.csv');
    expect(payload.vendor).toBe('custom');
    expect(payload.teams).toHaveLength(2);
    expect(payload.teams[0].name).toBe('Iron, Foundry');
    expect(payload.teams[0].stats?.totalOpr).toBe(118.5);
    expect(payload.teams[0].pitNotes?.drivetrain).toBe('mecanum');
    expect(payload.teams[0].pitNotes?.tags).toEqual(['Fast Cycle', 'Sample']);
  });

  it('parses JSON arrays cleanly', () => {
    const json = JSON.stringify([
      { team: 19901, name: 'Vector Works', opr: 130, notes: 'Level 3 climb' },
    ]);
    const payload = parseCustomDataset(json, 'data.json');
    expect(payload.teams[0].teamNumber).toBe(19901);
    expect(payload.teams[0].stats?.totalOpr).toBe(130);
    expect(payload.teams[0].pitNotes?.text).toBe('Level 3 climb');
  });
});
