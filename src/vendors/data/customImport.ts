import type { VendorEventPayload, VendorTeamInput } from '../../core/types';

function parseCsvRows(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let inQuotes = false;

  const clean = text.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  for (let i = 0; i < clean.length; i++) {
    const ch = clean[i];
    if (inQuotes) {
      if (ch === '"' && clean[i + 1] === '"') {
        cell += '"';
        i += 1;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        cell += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(cell.trim());
      cell = '';
    } else if (ch === '\n') {
      row.push(cell.trim());
      if (row.some((c) => c.length > 0)) rows.push(row);
      row = [];
      cell = '';
    } else {
      cell += ch;
    }
  }
  row.push(cell.trim());
  if (row.some((c) => c.length > 0)) rows.push(row);
  return rows;
}

function toNum(val: unknown): number | undefined {
  if (typeof val === 'number' && Number.isFinite(val)) return val;
  if (typeof val === 'string' && val.trim() !== '') {
    const n = Number(val.trim());
    if (Number.isFinite(n)) return n;
  }
  return undefined;
}

function toBool(val: unknown): boolean {
  if (typeof val === 'boolean') return val;
  const s = String(val ?? '').trim().toLowerCase();
  return s === 'true' || s === 'yes' || s === '1' || s === 'y';
}

function normalizeKey(k: string): string {
  return k.toLowerCase().replace(/[^a-z0-9]/g, '');
}

function mapRecordToTeam(rec: Record<string, unknown>): VendorTeamInput | null {
  const normalized: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(rec)) {
    normalized[normalizeKey(k)] = v;
  }

  const teamNumber = toNum(
    normalized.teamnumber ??
      normalized.team ??
      normalized.number ??
      normalized.teamno ??
      normalized.id,
  );
  if (!teamNumber || teamNumber <= 0) return null;

  const rawDrivetrain = String(
    normalized.drivetrain ?? normalized.drive ?? '',
  ).toLowerCase();
  const drivetrain =
    rawDrivetrain === 'mecanum' ||
    rawDrivetrain === 'swerve' ||
    rawDrivetrain === 'tank' ||
    rawDrivetrain === 'other'
      ? rawDrivetrain
      : undefined;

  const rawTags = normalized.tags;
  const tags = Array.isArray(rawTags)
    ? rawTags.map((t) => String(t).trim()).filter(Boolean)
    : typeof rawTags === 'string'
      ? rawTags
          .split(/[;|]/)
          .map((t) => t.trim())
          .filter(Boolean)
      : undefined;

  const notesText = String(
    normalized.pitnotes ?? normalized.notes ?? normalized.comment ?? '',
  ).trim();

  const totalOpr = toNum(normalized.totalopr ?? normalized.opr ?? normalized.tot);
  const autoOpr = toNum(normalized.autoopr ?? normalized.auto);
  const teleopOpr = toNum(
    normalized.teleopopr ?? normalized.teleop ?? normalized.dc,
  );
  const endgameOpr = toNum(
    normalized.endgameopr ?? normalized.endgame ?? normalized.eg,
  );

  return {
    teamNumber: Math.trunc(teamNumber),
    name:
      typeof normalized.name === 'string' && normalized.name.trim()
        ? normalized.name.trim()
        : typeof normalized.teamname === 'string' && normalized.teamname.trim()
          ? normalized.teamname.trim()
          : undefined,
    stats:
      totalOpr !== undefined ||
      autoOpr !== undefined ||
      teleopOpr !== undefined ||
      endgameOpr !== undefined
        ? {
            totalOpr,
            autoOpr,
            teleopOpr,
            endgameOpr,
          }
        : undefined,
    pitNotes:
      notesText || drivetrain || tags || normalized.autocapable !== undefined
        ? {
            text: notesText,
            drivetrain,
            autoCapable:
              normalized.autocapable !== undefined
                ? toBool(normalized.autocapable)
                : Boolean(autoOpr && autoOpr > 0),
            endgameCapable:
              normalized.endgamecapable !== undefined
                ? toBool(normalized.endgamecapable)
                : Boolean(endgameOpr && endgameOpr > 0),
            tags,
            updatedAt: new Date().toISOString(),
          }
        : undefined,
  };
}

export function parseCustomDataset(
  rawText: string,
  filename = 'custom-import',
): VendorEventPayload {
  const trimmed = rawText.trim();
  if (!trimmed) {
    throw new Error('Custom dataset is empty.');
  }

  const teams: VendorTeamInput[] = [];

  if (trimmed.startsWith('[') || trimmed.startsWith('{')) {
    const parsed = JSON.parse(trimmed) as unknown;
    const list = Array.isArray(parsed)
      ? parsed
      : typeof parsed === 'object' &&
          parsed !== null &&
          Array.isArray((parsed as { teams?: unknown }).teams)
        ? (parsed as { teams: unknown[] }).teams
        : [parsed];

    for (const item of list) {
      if (typeof item === 'object' && item !== null) {
        const mapped = mapRecordToTeam(item as Record<string, unknown>);
        if (mapped) teams.push(mapped);
      }
    }
  } else {
    const rows = parseCsvRows(trimmed);
    if (rows.length < 2) {
      throw new Error(
        `CSV "${filename}" needs a header row and at least one team row.`,
      );
    }
    const headers = rows[0];
    for (let i = 1; i < rows.length; i++) {
      const rec: Record<string, unknown> = {};
      headers.forEach((h, idx) => {
        rec[h] = rows[i][idx] ?? '';
      });
      const mapped = mapRecordToTeam(rec);
      if (mapped) teams.push(mapped);
    }
  }

  if (teams.length === 0) {
    throw new Error(
      `No valid team rows found in "${filename}". Ensure a teamNumber / team column exists.`,
    );
  }

  return {
    vendor: 'custom',
    fetchedAt: new Date().toISOString(),
    teams,
    matches: [],
  };
}
