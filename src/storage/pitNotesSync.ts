import type {
  MatchScoutingObservation,
  PitNote,
  PitNoteRevision,
  ScoutSnapshot,
} from '../core/types';

export interface PitNotesServerHealth {
  ok: boolean;
  engine?: string;
  journalMode?: string;
  totalNotes?: number;
}

export async function checkPitNotesServerHealth(): Promise<PitNotesServerHealth> {
  if (typeof window === 'undefined') return { ok: false };
  try {
    const res = await fetch('/api/pit-notes/health', { method: 'GET' });
    if (!res.ok) return { ok: false };
    const data = (await res.json()) as PitNotesServerHealth;
    return data && data.ok === true ? data : { ok: false };
  } catch {
    return { ok: false };
  }
}

export async function fetchSharedPitNotes(
  season: number,
  eventCode: string,
  signal?: AbortSignal,
): Promise<Record<number, PitNote>> {
  const res = await fetch(
    `/api/pit-notes?season=${encodeURIComponent(String(season))}&eventCode=${encodeURIComponent(eventCode.trim().toUpperCase())}`,
    { method: 'GET', signal },
  );
  if (!res.ok) {
    throw new Error(`Shared pit notes fetch failed (${res.status})`);
  }
  const data = (await res.json()) as { notes?: Record<number, PitNote> };
  return data.notes ?? {};
}

export async function saveSharedPitNote(
  season: number,
  eventCode: string,
  teamNumber: number,
  note: PitNote,
): Promise<{ note: PitNote; revisions: PitNoteRevision[] }> {
  const res = await fetch('/api/pit-notes', {
    method: 'PUT',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      season,
      eventCode: eventCode.trim().toUpperCase(),
      teamNumber,
      note,
    }),
  });
  if (!res.ok) {
    throw new Error(`Shared pit note save failed (${res.status})`);
  }
  const data = (await res.json()) as {
    note: PitNote;
    revisions: PitNoteRevision[];
  };
  return data;
}

export async function syncSharedPitNotes(
  season: number,
  eventCode: string,
  localNotes: Record<number, PitNote>,
): Promise<{ notes: Record<number, PitNote>; pushed: number }> {
  const res = await fetch('/api/pit-notes/sync', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      season,
      eventCode: eventCode.trim().toUpperCase(),
      notes: localNotes,
    }),
  });
  if (!res.ok) {
    throw new Error(`Shared pit notes sync failed (${res.status})`);
  }
  const data = (await res.json()) as {
    notes: Record<number, PitNote>;
    pushed: number;
  };
  return {
    notes: data.notes ?? {},
    pushed: data.pushed ?? 0,
  };
}

export async function fetchPitNoteRevisions(
  season: number,
  eventCode: string,
  teamNumber: number,
  signal?: AbortSignal,
): Promise<PitNoteRevision[]> {
  const res = await fetch(
    `/api/pit-notes/revisions?season=${encodeURIComponent(String(season))}&eventCode=${encodeURIComponent(eventCode.trim().toUpperCase())}&teamNumber=${encodeURIComponent(String(teamNumber))}`,
    { method: 'GET', signal },
  );
  if (!res.ok) {
    throw new Error(`Pit note revision fetch failed (${res.status})`);
  }
  const data = (await res.json()) as { revisions?: PitNoteRevision[] };
  return data.revisions ?? [];
}

function isPitNotePopulated(note: PitNote): boolean {
  return (
    note.text.trim().length > 0 ||
    note.drivetrain !== 'unknown' ||
    note.autoCapable ||
    note.endgameCapable ||
    note.tags.length > 0
  );
}

export function extractNonEmptyPitNotes(
  snapshot: ScoutSnapshot,
): Record<number, PitNote> {
  const out: Record<number, PitNote> = {};
  for (const team of snapshot.teams) {
    if (isPitNotePopulated(team.pitNotes)) {
      out[team.teamNumber] = team.pitNotes;
    }
  }
  return out;
}

function arePitNotesEqual(a: PitNote, b: PitNote): boolean {
  return (
    a.text === b.text &&
    a.drivetrain === b.drivetrain &&
    a.autoCapable === b.autoCapable &&
    a.endgameCapable === b.endgameCapable &&
    (a.author ?? '') === (b.author ?? '') &&
    a.updatedAt === b.updatedAt &&
    a.tags.length === b.tags.length &&
    a.tags.every((t, idx) => t === b.tags[idx])
  );
}

export function mergePitNotesIntoSnapshot(
  snapshot: ScoutSnapshot,
  sharedNotes: Record<number, PitNote>,
): { snapshot: ScoutSnapshot; changed: boolean } {
  let changed = false;

  const nextTeams = snapshot.teams.map((team) => {
    const serverNote = sharedNotes[team.teamNumber];
    if (!serverNote) return team;

    const localNote = team.pitNotes;
    const localPopulated = isPitNotePopulated(localNote);
    const shouldTakeServer =
      !localPopulated ||
      (serverNote.updatedAt &&
        (!localNote.updatedAt || serverNote.updatedAt > localNote.updatedAt));

    if (shouldTakeServer && !arePitNotesEqual(localNote, serverNote)) {
      changed = true;
      return {
        ...team,
        pitNotes: serverNote,
      };
    }
    return team;
  });

  if (!changed) {
    return { snapshot, changed: false };
  }

  return {
    snapshot: {
      ...snapshot,
      updatedAt: new Date().toISOString(),
      teams: nextTeams,
    },
    changed: true,
  };
}

export async function fetchSharedMatchObservations(
  season: number,
  eventCode: string,
  signal?: AbortSignal,
): Promise<Record<string, MatchScoutingObservation>> {
  const res = await fetch(
    `/api/pit-notes/matches?season=${encodeURIComponent(String(season))}&eventCode=${encodeURIComponent(eventCode.trim().toUpperCase())}`,
    { method: 'GET', signal },
  );
  if (!res.ok) {
    throw new Error(`Shared match observations fetch failed (${res.status})`);
  }
  const data = (await res.json()) as {
    observations?: Record<string, MatchScoutingObservation>;
  };
  return data.observations ?? {};
}

export async function saveSharedMatchObservation(
  season: number,
  eventCode: string,
  matchKey: string,
  observation: MatchScoutingObservation,
): Promise<MatchScoutingObservation> {
  const res = await fetch('/api/pit-notes/matches', {
    method: 'PUT',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      season,
      eventCode: eventCode.trim().toUpperCase(),
      matchKey,
      observation,
    }),
  });
  if (!res.ok) {
    throw new Error(`Shared match observation save failed (${res.status})`);
  }
  const data = (await res.json()) as { observation: MatchScoutingObservation };
  return data.observation;
}

export async function deleteSharedMatchObservation(
  season: number,
  eventCode: string,
  matchKey: string,
): Promise<void> {
  const res = await fetch(
    `/api/pit-notes/matches?season=${encodeURIComponent(String(season))}&eventCode=${encodeURIComponent(eventCode.trim().toUpperCase())}&matchKey=${encodeURIComponent(matchKey)}`,
    { method: 'DELETE' },
  );
  if (!res.ok) {
    throw new Error(`Shared match observation delete failed (${res.status})`);
  }
}

export async function syncSharedMatchObservations(
  season: number,
  eventCode: string,
  observations: Record<string, MatchScoutingObservation>,
): Promise<{
  observations: Record<string, MatchScoutingObservation>;
  pushed: number;
}> {
  const res = await fetch('/api/pit-notes/matches/sync', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      season,
      eventCode: eventCode.trim().toUpperCase(),
      observations,
    }),
  });
  if (!res.ok) {
    throw new Error(`Shared match observations sync failed (${res.status})`);
  }
  const data = (await res.json()) as {
    observations?: Record<string, MatchScoutingObservation>;
    pushed?: number;
  };
  return {
    observations: data.observations ?? {},
    pushed: data.pushed ?? 0,
  };
}

export function mergeMatchObservationsIntoSnapshot(
  snapshot: ScoutSnapshot,
  sharedObs: Record<string, MatchScoutingObservation>,
): { snapshot: ScoutSnapshot; changed: boolean } {
  const currentObs = { ...(snapshot.matchObservations ?? {}) };
  let changed = false;

  for (const [matchKey, serverObs] of Object.entries(sharedObs)) {
    const local = currentObs[matchKey];
    if (
      !local ||
      (serverObs.updatedAt &&
        (!local.updatedAt || serverObs.updatedAt > local.updatedAt))
    ) {
      if (JSON.stringify(local) !== JSON.stringify(serverObs)) {
        currentObs[matchKey] = serverObs;
        changed = true;
      }
    }
  }

  if (!changed) return { snapshot, changed: false };
  return {
    snapshot: {
      ...snapshot,
      updatedAt: new Date().toISOString(),
      matchObservations: currentObs,
    },
    changed: true,
  };
}
