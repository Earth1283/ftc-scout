import type { ScoutSnapshot } from '../core/types';

export interface ScoutExportBundle {
  format: 'ftc-scout-bundle';
  version: 1;
  exportedAt: string;
  snapshot: ScoutSnapshot;
}

const SECRET_KEYS = new Set([
  'apikey',
  'api_key',
  'token',
  'secret',
  'password',
  'authorization',
  'x-toa-key',
  'username',
]);

function stripSecretsDeep<T>(value: T): T {
  if (Array.isArray(value)) {
    return value.map((item) => stripSecretsDeep(item)) as unknown as T;
  }
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (SECRET_KEYS.has(k.toLowerCase())) continue;
      out[k] = stripSecretsDeep(v);
    }
    return out as T;
  }
  return value;
}

export function exportSnapshotBundle(snapshot: ScoutSnapshot): ScoutExportBundle {
  const sanitized = stripSecretsDeep(structuredClone(snapshot));
  return {
    format: 'ftc-scout-bundle',
    version: 1,
    exportedAt: new Date().toISOString(),
    snapshot: sanitized,
  };
}

export function serializeSnapshotBundle(snapshot: ScoutSnapshot): string {
  return JSON.stringify(exportSnapshotBundle(snapshot), null, 2);
}

export function importSnapshotBundle(rawJson: string): ScoutSnapshot {
  const parsed = JSON.parse(rawJson) as unknown;
  if (!parsed || typeof parsed !== 'object') {
    throw new Error('Invalid bundle JSON.');
  }

  let candidate: unknown = parsed;
  if (
    'format' in parsed &&
    (parsed as { format?: unknown }).format === 'ftc-scout-bundle' &&
    'snapshot' in parsed
  ) {
    candidate = (parsed as { snapshot: unknown }).snapshot;
  }

  if (!candidate || typeof candidate !== 'object') {
    throw new Error('Missing snapshot payload in bundle.');
  }

  const snap = candidate as Partial<ScoutSnapshot>;
  if (
    typeof snap.season !== 'number' ||
    typeof snap.eventCode !== 'string' ||
    !Array.isArray(snap.teams) ||
    !Array.isArray(snap.matches)
  ) {
    throw new Error(
      'Bundle does not match FTC//SCOUT snapshot schema (missing season, eventCode, teams, or matches).',
    );
  }

  return stripSecretsDeep({
    id: snap.id ?? `${snap.season}:${snap.eventCode.toUpperCase()}`,
    season: snap.season,
    eventCode: snap.eventCode.toUpperCase(),
    ourTeamNumber: snap.ourTeamNumber ?? 0,
    eventMeta: snap.eventMeta ?? {
      season: snap.season,
      eventCode: snap.eventCode.toUpperCase(),
      name: snap.eventCode.toUpperCase(),
      sources: [],
    },
    teams: snap.teams,
    matches: snap.matches,
    aiBriefs: snap.aiBriefs ?? {},
    runLogs: snap.runLogs ?? [],
    createdAt: snap.createdAt ?? new Date().toISOString(),
    updatedAt: snap.updatedAt ?? new Date().toISOString(),
  });
}
