// @vitest-environment node
import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { handlePitNotesRequest } from '../pitNotesHandler.mjs';
import { createPitNotesStore } from '../pitNotesStore.mjs';

function createMockRes() {
  const headers: Record<string, string> = {};
  let bodyText = '';
  return {
    statusCode: 200,
    setHeader(k: string, v: string) {
      headers[k.toLowerCase()] = String(v);
    },
    end(chunk?: Buffer | string) {
      if (chunk !== undefined) {
        bodyText += Buffer.isBuffer(chunk) ? chunk.toString('utf8') : String(chunk);
      }
    },
    get headers() {
      return headers;
    },
    get body() {
      return bodyText;
    },
  };
}

describe('SQLite-WAL shared pit notes server store & handler', () => {
  const tempFiles: string[] = [];

  afterEach(() => {
    for (const dbPath of tempFiles) {
      for (const suffix of ['', '-wal', '-shm']) {
        try {
          fs.unlinkSync(`${dbPath}${suffix}`);
        } catch {
          // ignore cleanup misses
        }
      }
    }
    tempFiles.length = 0;
  });

  function makeTempDbPath(name: string) {
    const dbPath = path.join(
      os.tmpdir(),
      `ftc-scout-pit-test-${name}-${Date.now()}-${Math.random().toString(36).slice(2)}.sqlite`,
    );
    tempFiles.push(dbPath);
    return dbPath;
  }

  it('enables WAL mode, persists teammate notes across restarts, and records revisions', async () => {
    const dbPath = makeTempDbPath('persist');
    const store1 = createPitNotesStore(dbPath);

    // Health check reports WAL mode
    const healthReq = Object.assign(new EventEmitter(), {
      url: '/api/pit-notes/health',
      method: 'GET',
      headers: {},
    });
    const healthRes = createMockRes();
    await handlePitNotesRequest(healthReq, healthRes, store1);
    expect(healthRes.statusCode).toBe(200);
    const health = JSON.parse(healthRes.body);
    expect(health.ok).toBe(true);
    expect(health.engine).toBe('sqlite-wal');
    expect(health.journalMode).toBe('wal');

    // Teammate A saves a pit observation
    const putReq = Object.assign(new EventEmitter(), {
      url: '/api/pit-notes',
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: {
        season: 2025,
        eventCode: 'usca-demo',
        teamNumber: 19901,
        note: {
          text: 'Fast 6-sec level-3 climb',
          drivetrain: 'mecanum',
          autoCapable: true,
          endgameCapable: true,
          tags: ['Endgame Carry', 'Clean Intake'],
          author: 'Alex',
          updatedAt: '2025-11-29T10:00:00.000Z',
        },
      },
    });
    const putRes = createMockRes();
    await handlePitNotesRequest(putReq, putRes, store1);
    expect(putRes.statusCode).toBe(200);
    store1.close();

    // Reopen fresh store on the same SQLite file to verify durable persistence
    const store2 = createPitNotesStore(dbPath);
    const getReq = Object.assign(new EventEmitter(), {
      url: '/api/pit-notes?season=2025&eventCode=USCA-DEMO',
      method: 'GET',
      headers: {},
    });
    const getRes = createMockRes();
    await handlePitNotesRequest(getReq, getRes, store2);
    expect(getRes.statusCode).toBe(200);
    const listed = JSON.parse(getRes.body);
    expect(listed.notes['19901'].text).toBe('Fast 6-sec level-3 climb');
    expect(listed.notes['19901'].author).toBe('Alex');

    // Check revision history
    const revReq = Object.assign(new EventEmitter(), {
      url: '/api/pit-notes/revisions?season=2025&eventCode=USCA-DEMO&teamNumber=19901',
      method: 'GET',
      headers: {},
    });
    const revRes = createMockRes();
    await handlePitNotesRequest(revReq, revRes, store2);
    const revJson = JSON.parse(revRes.body);
    expect(revJson.revisions).toHaveLength(1);
    expect(revJson.revisions[0].author).toBe('Alex');
    store2.close();
  });

  it('merges teammate sync batches using last-write-wins without overwriting newer server notes', async () => {
    const dbPath = makeTempDbPath('sync');
    const store = createPitNotesStore(dbPath);

    store.upsertNote(2025, 'USCA-DEMO', 16405, {
      text: 'Updated climb gearbox after Q-4',
      drivetrain: 'swerve',
      autoCapable: true,
      endgameCapable: true,
      tags: ['Swerve'],
      author: 'Maya',
      updatedAt: '2025-11-29T12:00:00.000Z',
    });

    const syncReq = Object.assign(new EventEmitter(), {
      url: '/api/pit-notes/sync',
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: {
        season: 2025,
        eventCode: 'USCA-DEMO',
        notes: {
          // Stale note (older timestamp) should NOT overwrite Maya's 12:00 note
          16405: {
            text: 'Older pre-match note',
            drivetrain: 'mecanum',
            autoCapable: false,
            endgameCapable: false,
            tags: [],
            author: 'Jordan',
            updatedAt: '2025-11-29T09:00:00.000Z',
          },
          // New team observation should be persisted
          25884: {
            text: 'Surprise 3-specimen auto!',
            drivetrain: 'mecanum',
            autoCapable: true,
            endgameCapable: false,
            tags: ['Sleeper Auto'],
            author: 'Jordan',
            updatedAt: '2025-11-29T12:05:00.000Z',
          },
        },
      },
    });
    const syncRes = createMockRes();
    await handlePitNotesRequest(syncReq, syncRes, store);
    expect(syncRes.statusCode).toBe(200);
    const synced = JSON.parse(syncRes.body);
    expect(synced.pushed).toBe(1);
    expect(synced.notes['16405'].text).toBe('Updated climb gearbox after Q-4');
    expect(synced.notes['16405'].author).toBe('Maya');
    expect(synced.notes['25884'].text).toBe('Surprise 3-specimen auto!');
    expect(synced.notes['25884'].author).toBe('Jordan');
    store.close();
  });

  it('persists granular match observations in SQLite-WAL and supports sync/delete', async () => {
    const dbPath = makeTempDbPath('matchobs');
    const store1 = createPitNotesStore(dbPath);

    const putReq = Object.assign(new EventEmitter(), {
      url: '/api/pit-notes/matches',
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: {
        season: 2026,
        eventCode: 'USCA-BIO',
        matchKey: 'QUALIFICATION:1:5',
        observation: {
          redHiveTips: 5,
          blueHiveTips: 2,
          redOwnedFlowers: 2,
          blueOwnedFlowers: 1,
          redSwarmRp: true,
          blueSwarmRp: false,
          matchNotes: 'Red double-tipped Hive in TeleOp',
          author: 'Alex',
          updatedAt: '2026-11-28T11:00:00.000Z',
        },
      },
    });
    const putRes = createMockRes();
    await handlePitNotesRequest(putReq, putRes, store1);
    expect(putRes.statusCode).toBe(200);
    store1.close();

    // Reopen store to verify durability & threshold auto-RP
    const store2 = createPitNotesStore(dbPath);
    const getReq = Object.assign(new EventEmitter(), {
      url: '/api/pit-notes/matches?season=2026&eventCode=USCA-BIO',
      method: 'GET',
      headers: {},
    });
    const getRes = createMockRes();
    await handlePitNotesRequest(getReq, getRes, store2);
    expect(getRes.statusCode).toBe(200);
    const got = JSON.parse(getRes.body);
    expect(got.observations['QUALIFICATION:1:5'].redHiveTips).toBe(5);
    expect(got.observations['QUALIFICATION:1:5'].redPollinator1Rp).toBe(true);
    expect(got.observations['QUALIFICATION:1:5'].redPollinator2Rp).toBe(false);

    // Delete match observation
    const delReq = Object.assign(new EventEmitter(), {
      url: '/api/pit-notes/matches?season=2026&eventCode=USCA-BIO&matchKey=QUALIFICATION%3A1%3A5',
      method: 'DELETE',
      headers: {},
    });
    const delRes = createMockRes();
    await handlePitNotesRequest(delReq, delRes, store2);
    expect(delRes.statusCode).toBe(200);
    expect(Object.keys(store2.listMatchObservations(2026, 'USCA-BIO'))).toHaveLength(0);
    store2.close();
  });
});
