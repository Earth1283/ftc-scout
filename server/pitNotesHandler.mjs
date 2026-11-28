import { URL } from 'node:url';
import { getDefaultPitNotesStore } from './pitNotesStore.mjs';

function setCorsHeaders(res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
}

function sendJson(res, status, payload) {
  setCorsHeaders(res);
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.end(JSON.stringify(payload));
}

async function readJsonBody(req) {
  if (req.body !== undefined && req.body !== null) {
    if (typeof req.body === 'object' && !Buffer.isBuffer(req.body)) {
      return req.body;
    }
    const text = Buffer.isBuffer(req.body)
      ? req.body.toString('utf8')
      : String(req.body);
    return JSON.parse(text);
  }
  const chunks = [];
  for await (const chunk of req) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  }
  const raw = Buffer.concat(chunks).toString('utf8').trim();
  if (!raw) return {};
  return JSON.parse(raw);
}

export async function handlePitNotesRequest(
  req,
  res,
  store = getDefaultPitNotesStore(),
) {
  const reqUrl = new URL(req.url || '/', 'http://localhost');
  const pathname = reqUrl.pathname;
  const method = (req.method || 'GET').toUpperCase();

  if (method === 'OPTIONS') {
    setCorsHeaders(res);
    res.statusCode = 204;
    res.end();
    return;
  }

  if (pathname === '/api/pit-notes/health' && method === 'GET') {
    return sendJson(res, 200, store.getHealth());
  }

  if (pathname === '/api/pit-notes' && method === 'GET') {
    const season = Number(reqUrl.searchParams.get('season'));
    const eventCode = (reqUrl.searchParams.get('eventCode') || '').trim().toUpperCase();
    if (!Number.isInteger(season) || !eventCode) {
      return sendJson(res, 400, {
        error: 'Valid season and eventCode query parameters are required.',
      });
    }
    return sendJson(res, 200, {
      ok: true,
      season,
      eventCode,
      notes: store.listEventNotes(season, eventCode),
    });
  }

  if (pathname === '/api/pit-notes/revisions' && method === 'GET') {
    const season = Number(reqUrl.searchParams.get('season'));
    const eventCode = (reqUrl.searchParams.get('eventCode') || '').trim().toUpperCase();
    const teamNumber = Number(reqUrl.searchParams.get('teamNumber'));
    if (
      !Number.isInteger(season) ||
      !eventCode ||
      !Number.isInteger(teamNumber) ||
      teamNumber <= 0
    ) {
      return sendJson(res, 400, {
        error: 'Valid season, eventCode, and teamNumber are required.',
      });
    }
    return sendJson(res, 200, {
      ok: true,
      revisions: store.listTeamRevisions(season, eventCode, teamNumber),
    });
  }

  if (pathname === '/api/pit-notes' && method === 'PUT') {
    let body;
    try {
      body = await readJsonBody(req);
    } catch {
      return sendJson(res, 400, { error: 'Invalid JSON request body.' });
    }
    const season = Number(body.season);
    const eventCode = String(body.eventCode || '').trim().toUpperCase();
    const teamNumber = Number(body.teamNumber);
    if (
      !Number.isInteger(season) ||
      !eventCode ||
      !Number.isInteger(teamNumber) ||
      teamNumber <= 0
    ) {
      return sendJson(res, 400, {
        error: 'Valid season, eventCode, and teamNumber are required.',
      });
    }
    const result = store.upsertNote(season, eventCode, teamNumber, body.note);
    return sendJson(res, 200, { ok: true, ...result });
  }

  if (pathname === '/api/pit-notes/sync' && method === 'POST') {
    let body;
    try {
      body = await readJsonBody(req);
    } catch {
      return sendJson(res, 400, { error: 'Invalid JSON request body.' });
    }
    const season = Number(body.season);
    const eventCode = String(body.eventCode || '').trim().toUpperCase();
    if (!Number.isInteger(season) || !eventCode) {
      return sendJson(res, 400, {
        error: 'Valid season and eventCode are required.',
      });
    }
    const result = store.syncEventNotes(season, eventCode, body.notes);
    return sendJson(res, 200, { ok: true, ...result });
  }

  if (pathname === '/api/pit-notes/matches' && method === 'GET') {
    const season = Number(reqUrl.searchParams.get('season'));
    const eventCode = (reqUrl.searchParams.get('eventCode') || '').trim().toUpperCase();
    if (!Number.isInteger(season) || !eventCode) {
      return sendJson(res, 400, {
        error: 'Valid season and eventCode query parameters are required.',
      });
    }
    return sendJson(res, 200, {
      ok: true,
      season,
      eventCode,
      observations: store.listMatchObservations(season, eventCode),
    });
  }

  if (pathname === '/api/pit-notes/matches' && method === 'PUT') {
    let body;
    try {
      body = await readJsonBody(req);
    } catch {
      return sendJson(res, 400, { error: 'Invalid JSON request body.' });
    }
    const season = Number(body.season);
    const eventCode = String(body.eventCode || '').trim().toUpperCase();
    const matchKey = String(body.matchKey || '').trim();
    if (!Number.isInteger(season) || !eventCode || !matchKey) {
      return sendJson(res, 400, {
        error: 'Valid season, eventCode, and matchKey are required.',
      });
    }
    const observation = store.upsertMatchObservation(
      season,
      eventCode,
      matchKey,
      body.observation,
    );
    return sendJson(res, 200, { ok: true, observation });
  }

  if (pathname === '/api/pit-notes/matches' && method === 'DELETE') {
    const season = Number(reqUrl.searchParams.get('season'));
    const eventCode = (reqUrl.searchParams.get('eventCode') || '').trim().toUpperCase();
    const matchKey = (reqUrl.searchParams.get('matchKey') || '').trim();
    if (!Number.isInteger(season) || !eventCode || !matchKey) {
      return sendJson(res, 400, {
        error: 'Valid season, eventCode, and matchKey are required.',
      });
    }
    store.deleteMatchObservation(season, eventCode, matchKey);
    return sendJson(res, 200, { ok: true });
  }

  if (pathname === '/api/pit-notes/matches/sync' && method === 'POST') {
    let body;
    try {
      body = await readJsonBody(req);
    } catch {
      return sendJson(res, 400, { error: 'Invalid JSON request body.' });
    }
    const season = Number(body.season);
    const eventCode = String(body.eventCode || '').trim().toUpperCase();
    if (!Number.isInteger(season) || !eventCode) {
      return sendJson(res, 400, {
        error: 'Valid season and eventCode are required.',
      });
    }
    const result = store.syncMatchObservations(
      season,
      eventCode,
      body.observations,
    );
    return sendJson(res, 200, { ok: true, ...result });
  }

  return sendJson(res, 404, { error: `Unknown endpoint: ${method} ${pathname}` });
}
