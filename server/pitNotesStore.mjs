import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const DEFAULT_PIT_NOTES_DB_PATH =
  process.env.FTC_SCOUT_DB_PATH ||
  path.resolve(__dirname, '../data/pit-notes.sqlite');

const VALID_DRIVETRAINS = new Set(['unknown', 'mecanum', 'swerve', 'tank', 'other']);

export function normalizePitNote(raw) {
  const obj = raw && typeof raw === 'object' ? raw : {};
  const text = typeof obj.text === 'string' ? obj.text : '';
  const drivetrain =
    typeof obj.drivetrain === 'string' && VALID_DRIVETRAINS.has(obj.drivetrain)
      ? obj.drivetrain
      : 'unknown';
  const autoCapable = Boolean(obj.autoCapable);
  const endgameCapable = Boolean(obj.endgameCapable);
  const rawTags = Array.isArray(obj.tags) ? obj.tags : [];
  const tags = Array.from(
    new Set(
      rawTags
        .filter((t) => typeof t === 'string')
        .map((t) => t.trim())
        .filter(Boolean),
    ),
  );
  const author =
    typeof obj.author === 'string' ? obj.author.trim().slice(0, 60) : '';
  const updatedAt =
    typeof obj.updatedAt === 'string' && obj.updatedAt.trim().length > 0
      ? obj.updatedAt
      : new Date().toISOString();

  return {
    text,
    drivetrain,
    autoCapable,
    endgameCapable,
    tags,
    author,
    updatedAt,
  };
}

export function isNonEmptyPitNote(note) {
  return (
    note.text.trim().length > 0 ||
    note.drivetrain !== 'unknown' ||
    note.autoCapable ||
    note.endgameCapable ||
    note.tags.length > 0
  );
}

function rowToPitNote(row) {
  let tags = [];
  try {
    const parsed = JSON.parse(row.tags_json || '[]');
    if (Array.isArray(parsed)) {
      tags = parsed.filter((x) => typeof x === 'string');
    }
  } catch {
    tags = [];
  }

  return {
    text: String(row.text ?? ''),
    drivetrain: VALID_DRIVETRAINS.has(row.drivetrain)
      ? row.drivetrain
      : 'unknown',
    autoCapable: Boolean(row.auto_capable),
    endgameCapable: Boolean(row.endgame_capable),
    tags,
    author: typeof row.author === 'string' ? row.author : '',
    updatedAt: String(row.updated_at ?? ''),
  };
}

export function createPitNotesStore(dbPath = DEFAULT_PIT_NOTES_DB_PATH) {
  if (dbPath !== ':memory:') {
    fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  }

  const db = new DatabaseSync(dbPath);
  db.exec('PRAGMA journal_mode = WAL;');
  db.exec('PRAGMA synchronous = NORMAL;');
  db.exec('PRAGMA busy_timeout = 5000;');
  db.exec('PRAGMA foreign_keys = ON;');

  const modeRow = db.prepare('PRAGMA journal_mode;').get();
  const journalMode = String(modeRow?.journal_mode ?? 'wal').toLowerCase();

  db.exec(`
    CREATE TABLE IF NOT EXISTS pit_notes (
      season INTEGER NOT NULL,
      event_code TEXT NOT NULL,
      team_number INTEGER NOT NULL,
      text TEXT NOT NULL DEFAULT '',
      drivetrain TEXT NOT NULL DEFAULT 'unknown',
      auto_capable INTEGER NOT NULL DEFAULT 0,
      endgame_capable INTEGER NOT NULL DEFAULT 0,
      tags_json TEXT NOT NULL DEFAULT '[]',
      author TEXT NOT NULL DEFAULT '',
      updated_at TEXT NOT NULL,
      PRIMARY KEY (season, event_code, team_number)
    );

    CREATE TABLE IF NOT EXISTS pit_note_revisions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      season INTEGER NOT NULL,
      event_code TEXT NOT NULL,
      team_number INTEGER NOT NULL,
      text TEXT NOT NULL DEFAULT '',
      drivetrain TEXT NOT NULL DEFAULT 'unknown',
      auto_capable INTEGER NOT NULL DEFAULT 0,
      endgame_capable INTEGER NOT NULL DEFAULT 0,
      tags_json TEXT NOT NULL DEFAULT '[]',
      author TEXT NOT NULL DEFAULT '',
      updated_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_pit_notes_event
      ON pit_notes (season, event_code);

    CREATE INDEX IF NOT EXISTS idx_pit_revisions_team
      ON pit_note_revisions (season, event_code, team_number, id DESC);

    CREATE TABLE IF NOT EXISTS match_observations (
      season INTEGER NOT NULL,
      event_code TEXT NOT NULL,
      match_key TEXT NOT NULL,
      data_json TEXT NOT NULL,
      author TEXT NOT NULL DEFAULT '',
      updated_at TEXT NOT NULL,
      PRIMARY KEY (season, event_code, match_key)
    );

    CREATE INDEX IF NOT EXISTS idx_match_obs_event
      ON match_observations (season, event_code);
  `);

  const countStmt = db.prepare('SELECT COUNT(*) AS cnt FROM pit_notes');
  const listEventStmt = db.prepare(
    `SELECT team_number, text, drivetrain, auto_capable, endgame_capable, tags_json, author, updated_at
     FROM pit_notes
     WHERE season = ? AND event_code = ?`,
  );
  const getOneStmt = db.prepare(
    `SELECT updated_at
     FROM pit_notes
     WHERE season = ? AND event_code = ? AND team_number = ?`,
  );
  const upsertStmt = db.prepare(
    `INSERT INTO pit_notes (
       season, event_code, team_number, text, drivetrain, auto_capable, endgame_capable, tags_json, author, updated_at
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(season, event_code, team_number) DO UPDATE SET
       text = excluded.text,
       drivetrain = excluded.drivetrain,
       auto_capable = excluded.auto_capable,
       endgame_capable = excluded.endgame_capable,
       tags_json = excluded.tags_json,
       author = excluded.author,
       updated_at = excluded.updated_at`,
  );
  const insertRevStmt = db.prepare(
    `INSERT INTO pit_note_revisions (
       season, event_code, team_number, text, drivetrain, auto_capable, endgame_capable, tags_json, author, updated_at
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  );
  const listRevsStmt = db.prepare(
    `SELECT id, team_number, text, drivetrain, auto_capable, endgame_capable, tags_json, author, updated_at
     FROM pit_note_revisions
     WHERE season = ? AND event_code = ? AND team_number = ?
     ORDER BY id DESC
     LIMIT ?`,
  );
  const listMatchObsStmt = db.prepare(
    `SELECT match_key, data_json
     FROM match_observations
     WHERE season = ? AND event_code = ?`,
  );
  const getMatchObsStmt = db.prepare(
    `SELECT updated_at
     FROM match_observations
     WHERE season = ? AND event_code = ? AND match_key = ?`,
  );
  const upsertMatchObsStmt = db.prepare(
    `INSERT INTO match_observations (
       season, event_code, match_key, data_json, author, updated_at
     ) VALUES (?, ?, ?, ?, ?, ?)
     ON CONFLICT(season, event_code, match_key) DO UPDATE SET
       data_json = excluded.data_json,
       author = excluded.author,
       updated_at = excluded.updated_at`,
  );
  const deleteMatchObsStmt = db.prepare(
    `DELETE FROM match_observations
     WHERE season = ? AND event_code = ? AND match_key = ?`,
  );

  function normalizeEventCode(eventCode) {
    return String(eventCode || '').trim().toUpperCase();
  }

  function listEventNotes(season, eventCode) {
    const code = normalizeEventCode(eventCode);
    const rows = listEventStmt.all(season, code);
    const out = {};
    for (const row of rows) {
      out[Number(row.team_number)] = rowToPitNote(row);
    }
    return out;
  }

  function listTeamRevisions(season, eventCode, teamNumber, limit = 20) {
    const code = normalizeEventCode(eventCode);
    const rows = listRevsStmt.all(season, code, teamNumber, limit);
    return rows.map((row) => ({
      id: Number(row.id),
      teamNumber: Number(row.team_number),
      ...rowToPitNote(row),
    }));
  }

  function upsertNote(season, eventCode, teamNumber, rawNote) {
    const code = normalizeEventCode(eventCode);
    const norm = normalizePitNote(rawNote);
    const tagsJson = JSON.stringify(norm.tags);

    db.exec('BEGIN IMMEDIATE;');
    try {
      upsertStmt.run(
        season,
        code,
        teamNumber,
        norm.text,
        norm.drivetrain,
        norm.autoCapable ? 1 : 0,
        norm.endgameCapable ? 1 : 0,
        tagsJson,
        norm.author,
        norm.updatedAt,
      );
      insertRevStmt.run(
        season,
        code,
        teamNumber,
        norm.text,
        norm.drivetrain,
        norm.autoCapable ? 1 : 0,
        norm.endgameCapable ? 1 : 0,
        tagsJson,
        norm.author,
        norm.updatedAt,
      );
      db.exec('COMMIT;');
    } catch (err) {
      db.exec('ROLLBACK;');
      throw err;
    }

    return {
      note: norm,
      revisions: listTeamRevisions(season, code, teamNumber),
    };
  }

  function syncEventNotes(season, eventCode, incomingNotesMap) {
    const code = normalizeEventCode(eventCode);
    let pushed = 0;

    db.exec('BEGIN IMMEDIATE;');
    try {
      for (const [teamStr, rawNote] of Object.entries(incomingNotesMap || {})) {
        const teamNum = Number(teamStr);
        if (!Number.isInteger(teamNum) || teamNum <= 0) continue;

        const norm = normalizePitNote(rawNote);
        if (!isNonEmptyPitNote(norm)) continue;

        const existing = getOneStmt.get(season, code, teamNum);
        const existingUpdatedAt = existing ? String(existing.updated_at ?? '') : '';

        if (!existing || norm.updatedAt > existingUpdatedAt) {
          const tagsJson = JSON.stringify(norm.tags);
          upsertStmt.run(
            season,
            code,
            teamNum,
            norm.text,
            norm.drivetrain,
            norm.autoCapable ? 1 : 0,
            norm.endgameCapable ? 1 : 0,
            tagsJson,
            norm.author,
            norm.updatedAt,
          );
          insertRevStmt.run(
            season,
            code,
            teamNum,
            norm.text,
            norm.drivetrain,
            norm.autoCapable ? 1 : 0,
            norm.endgameCapable ? 1 : 0,
            tagsJson,
            norm.author,
            norm.updatedAt,
          );
          pushed += 1;
        }
      }
      db.exec('COMMIT;');
    } catch (err) {
      db.exec('ROLLBACK;');
      throw err;
    }

    return {
      notes: listEventNotes(season, code),
      pushed,
    };
  }

  function normalizeMatchObservation(matchKey, raw) {
    const obj = raw && typeof raw === 'object' ? raw : {};
    const n = (v) =>
      typeof v === 'number' && Number.isFinite(v) ? Math.max(0, Math.round(v)) : 0;
    const redHiveTips = n(obj.redHiveTips);
    const blueHiveTips = n(obj.blueHiveTips);
    const updatedAt =
      typeof obj.updatedAt === 'string' && obj.updatedAt.trim().length > 0
        ? obj.updatedAt
        : new Date().toISOString();
    const author =
      typeof obj.author === 'string' ? obj.author.trim().slice(0, 60) : '';

    return {
      matchKey: String(matchKey || obj.matchKey || '').trim(),
      redHiveTips,
      blueHiveTips,
      redOwnedFlowers: n(obj.redOwnedFlowers),
      blueOwnedFlowers: n(obj.blueOwnedFlowers),
      redBottomNectarBonus: n(obj.redBottomNectarBonus),
      blueBottomNectarBonus: n(obj.blueBottomNectarBonus),
      redCellRemaining: n(obj.redCellRemaining),
      blueCellRemaining: n(obj.blueCellRemaining),
      redGardenElements: n(obj.redGardenElements),
      blueGardenElements: n(obj.blueGardenElements),
      redSwarmRp: Boolean(obj.redSwarmRp),
      blueSwarmRp: Boolean(obj.blueSwarmRp),
      redPollinator1Rp: Boolean(obj.redPollinator1Rp) || redHiveTips >= 4,
      bluePollinator1Rp: Boolean(obj.bluePollinator1Rp) || blueHiveTips >= 4,
      redPollinator2Rp: Boolean(obj.redPollinator2Rp) || redHiveTips >= 7,
      bluePollinator2Rp: Boolean(obj.bluePollinator2Rp) || blueHiveTips >= 7,
      teamEntries:
        obj.teamEntries && typeof obj.teamEntries === 'object'
          ? obj.teamEntries
          : {},
      matchNotes: typeof obj.matchNotes === 'string' ? obj.matchNotes : '',
      author,
      updatedAt,
    };
  }

  function listMatchObservations(season, eventCode) {
    const code = normalizeEventCode(eventCode);
    const rows = listMatchObsStmt.all(season, code);
    const out = {};
    for (const row of rows) {
      try {
        out[String(row.match_key)] = JSON.parse(String(row.data_json));
      } catch {
        // skip corrupted row cleanly
      }
    }
    return out;
  }

  function upsertMatchObservation(season, eventCode, matchKey, rawObs) {
    const code = normalizeEventCode(eventCode);
    const key = String(matchKey || '').trim();
    const norm = normalizeMatchObservation(key, rawObs);

    db.exec('BEGIN IMMEDIATE;');
    try {
      upsertMatchObsStmt.run(
        season,
        code,
        key,
        JSON.stringify(norm),
        norm.author,
        norm.updatedAt,
      );
      db.exec('COMMIT;');
    } catch (err) {
      db.exec('ROLLBACK;');
      throw err;
    }

    return norm;
  }

  function deleteMatchObservation(season, eventCode, matchKey) {
    const code = normalizeEventCode(eventCode);
    deleteMatchObsStmt.run(season, code, String(matchKey || '').trim());
  }

  function syncMatchObservations(season, eventCode, incomingMap) {
    const code = normalizeEventCode(eventCode);
    let pushed = 0;

    db.exec('BEGIN IMMEDIATE;');
    try {
      for (const [matchKey, rawObs] of Object.entries(incomingMap || {})) {
        const key = String(matchKey || '').trim();
        if (!key) continue;
        const norm = normalizeMatchObservation(key, rawObs);
        const existing = getMatchObsStmt.get(season, code, key);
        const existingUpdatedAt = existing ? String(existing.updated_at ?? '') : '';
        if (!existing || norm.updatedAt > existingUpdatedAt) {
          upsertMatchObsStmt.run(
            season,
            code,
            key,
            JSON.stringify(norm),
            norm.author,
            norm.updatedAt,
          );
          pushed += 1;
        }
      }
      db.exec('COMMIT;');
    } catch (err) {
      db.exec('ROLLBACK;');
      throw err;
    }

    return {
      observations: listMatchObservations(season, code),
      pushed,
    };
  }

  function getHealth() {
    const row = countStmt.get();
    return {
      ok: true,
      engine: 'sqlite-wal',
      journalMode,
      totalNotes: Number(row?.cnt ?? 0),
    };
  }

  return {
    dbPath,
    journalMode,
    getHealth,
    listEventNotes,
    listTeamRevisions,
    upsertNote,
    syncEventNotes,
    listMatchObservations,
    upsertMatchObservation,
    deleteMatchObservation,
    syncMatchObservations,
    close() {
      db.close();
    },
  };
}

let defaultStore = null;

export function getDefaultPitNotesStore() {
  if (!defaultStore) {
    defaultStore = createPitNotesStore();
  }
  return defaultStore;
}
