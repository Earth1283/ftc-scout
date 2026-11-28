import type {
  MatchProjection,
  PicklistEntry,
} from '../../core/analytics';
import type {
  CanonicalTeam,
  LlmVendorId,
  PicklistWeights,
  VendorConfig,
} from '../../core/types';
import {
  classifyHttpResponseError,
  classifyThrownError,
  resolveVendorUrl,
  type VendorDiagnosticResult,
} from '../http';

export const DEFAULT_LLM_MODELS: Record<LlmVendorId, string> = {
  anthropic: 'claude-3-5-haiku-latest',
  openai: 'gpt-4o-mini',
  openrouter: 'anthropic/claude-3.5-haiku',
  gemini: 'gemini-2.0-flash',
};

export async function generateLlmText(
  vendor: LlmVendorId,
  config: VendorConfig,
  systemPrompt: string,
  userPrompt: string,
  globalProxyUrl?: string,
  signal?: AbortSignal,
): Promise<string> {
  const apiKey = (config.apiKey ?? '').trim();
  const model = (config.model ?? DEFAULT_LLM_MODELS[vendor]).trim();
  const isCustomLocal =
    vendor === 'openai' &&
    Boolean(config.baseUrl?.includes('localhost') || config.baseUrl?.includes('127.0.0.1'));

  if (!apiKey && !isCustomLocal) {
    throw new Error(`[${vendor.toUpperCase()}] API key is required.`);
  }

  if (vendor === 'anthropic') {
    const direct = `${(config.baseUrl || 'https://api.anthropic.com').replace(/\/+$/, '')}/v1/messages`;
    const url = resolveVendorUrl(
      direct,
      null,
      config.proxyMode,
      config.customProxyUrl,
      globalProxyUrl,
    );
    let res: Response;
    try {
      res = await fetch(url, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-api-key': apiKey,
          'anthropic-version': '2023-06-01',
          'anthropic-dangerous-direct-browser-access': 'true',
        },
        body: JSON.stringify({
          model,
          max_tokens: 700,
          system: systemPrompt,
          messages: [{ role: 'user', content: userPrompt }],
        }),
        signal,
      });
    } catch (err) {
      throw classifyThrownError('anthropic', err);
    }
    if (!res.ok) throw classifyHttpResponseError('anthropic', res);
    const json = (await res.json()) as {
      content?: Array<{ type: string; text?: string }>;
    };
    return (
      json.content
        ?.filter((c) => c.type === 'text')
        .map((c) => c.text ?? '')
        .join('\n')
        .trim() || 'No response text generated.'
    );
  }

  if (vendor === 'gemini') {
    const base = (
      config.baseUrl || 'https://generativelanguage.googleapis.com'
    ).replace(/\/+$/, '');
    const path = `/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;
    const url = resolveVendorUrl(
      `${base}${path}`,
      `/proxy/gemini${path}`,
      config.proxyMode,
      config.customProxyUrl,
      globalProxyUrl,
    );
    let res: Response;
    try {
      res = await fetch(url, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: systemPrompt }] },
          contents: [{ role: 'user', parts: [{ text: userPrompt }] }],
          generationConfig: { maxOutputTokens: 700, temperature: 0.3 },
        }),
        signal,
      });
    } catch (err) {
      throw classifyThrownError('gemini', err);
    }
    if (!res.ok) throw classifyHttpResponseError('gemini', res);
    const json = (await res.json()) as {
      candidates?: Array<{
        content?: { parts?: Array<{ text?: string }> };
      }>;
    };
    return (
      json.candidates?.[0]?.content?.parts
        ?.map((p) => p.text ?? '')
        .join('\n')
        .trim() || 'No response text generated.'
    );
  }

  // OpenAI or OpenRouter (or OpenAI-compatible custom base URL)
  const defaultBase =
    vendor === 'openrouter'
      ? 'https://openrouter.ai/api/v1'
      : 'https://api.openai.com/v1';
  const base = (config.baseUrl || defaultBase).replace(/\/+$/, '');
  const endpoint = `${base}/chat/completions`;
  const localProxy =
    vendor === 'openai' && !config.baseUrl
      ? '/proxy/openai/v1/chat/completions'
      : null;

  const url = resolveVendorUrl(
    endpoint,
    localProxy,
    config.proxyMode,
    config.customProxyUrl,
    globalProxyUrl,
  );

  const headers: Record<string, string> = {
    'content-type': 'application/json',
  };
  if (apiKey) headers.Authorization = `Bearer ${apiKey}`;
  if (vendor === 'openrouter') {
    headers['HTTP-Referer'] =
      typeof window !== 'undefined' ? window.location.origin : 'https://ftc-scout.local';
    headers['X-Title'] = 'FTC//SCOUT';
  }

  let res: Response;
  try {
    res = await fetch(url, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        model,
        max_tokens: 700,
        temperature: 0.3,
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: userPrompt },
        ],
      }),
      signal,
    });
  } catch (err) {
    throw classifyThrownError(vendor, err);
  }
  if (!res.ok) throw classifyHttpResponseError(vendor, res);
  const json = (await res.json()) as {
    choices?: Array<{ message?: { content?: string } }>;
  };
  return (
    json.choices?.[0]?.message?.content?.trim() || 'No response text generated.'
  );
}

export async function testLlmConnection(
  vendor: LlmVendorId,
  config: VendorConfig,
  globalProxyUrl?: string,
): Promise<VendorDiagnosticResult> {
  const t0 = performance.now();
  try {
    const reply = await generateLlmText(
      vendor,
      config,
      'Reply with exactly: OK',
      'Ping',
      globalProxyUrl,
    );
    return {
      ok: true,
      kind: 'connected',
      latencyMs: Math.round(performance.now() - t0),
      message: `Connected (${vendor.toUpperCase()}): "${reply.slice(0, 40)}"`,
    };
  } catch (err) {
    const classified = classifyThrownError(vendor, err);
    return {
      ok: false,
      kind: classified.kind,
      latencyMs: Math.round(performance.now() - t0),
      message: classified.message,
    };
  }
}

function summarizeTeamForPrompt(t?: CanonicalTeam): string {
  if (!t) return 'Unknown team';
  const s = t.stats;
  const pit = t.pitNotes.text ? ` | Pit: ${t.pitNotes.text}` : '';
  return `#${t.teamNumber} (${t.name}) — Total OPR: ${s.totalOpr ?? '?'}, Auto: ${s.autoOpr ?? '?'}, TeleOp: ${s.teleopOpr ?? '?'}, Endgame: ${s.endgameOpr ?? '?'}, Matches: ${s.matchesPlayed}, AvgPenalty: ${s.avgPenaltiesCommitted ?? '?'}${pit}`;
}

export function buildMatchBriefPrompt(
  projection: MatchProjection,
  teamMap: Map<number, CanonicalTeam>,
  ourTeamNumber: number,
): { system: string; user: string } {
  const redLines = projection.match.red
    .map((n) => `  - ${summarizeTeamForPrompt(teamMap.get(n))}`)
    .join('\n');
  const blueLines = projection.match.blue
    .map((n) => `  - ${summarizeTeamForPrompt(teamMap.get(n))}`)
    .join('\n');

  return {
    system:
      'You are an experienced FIRST Tech Challenge drive-team strategist. Write concise, concrete, plain-text tactical briefs with bullet points. Never invent stats not provided.',
    user: `Match ${projection.match.label} | We are Team #${ourTeamNumber} (${projection.ourAlliance?.toUpperCase() ?? 'OBSERVER'} alliance).
Projected Totals: RED ${projection.redProjected.total} (Auto ${projection.redProjected.auto}, Tele ${projection.redProjected.teleop}, End ${projection.redProjected.endgame}) vs BLUE ${projection.blueProjected.total} (Auto ${projection.blueProjected.auto}, Tele ${projection.blueProjected.teleop}, End ${projection.blueProjected.endgame}).

RED ALLIANCE:
${redLines}

BLUE ALLIANCE:
${blueLines}

Provide a 4-bullet strategy card:
1. Auto Coordination (lane/pathing priority with our partner)
2. TeleOp Role Split (cycling vs defense/feeding)
3. Endgame Plan (who prioritizes high-value endgame)
4. Risk & Foul Watchouts`,
  };
}

export function buildPicklistCritiquePrompt(
  entries: PicklistEntry[],
  ourTeam: CanonicalTeam | undefined,
  weights: PicklistWeights,
): { system: string; user: string } {
  const top8 = entries
    .filter((e) => e.team.picklistStatus !== 'dnp' && e.team.picklistStatus !== 'picked')
    .slice(0, 8)
    .map(
      (e) =>
        `#${e.rank} Team ${e.team.teamNumber} (${e.team.name}) — Composite ${e.compositeScore}, CompFit ${e.complementarityScore}, Total OPR ${e.team.stats.totalOpr ?? '?'}, Auto ${e.team.stats.autoOpr ?? '?'}, Tele ${e.team.stats.teleopOpr ?? '?'}, End ${e.team.stats.endgameOpr ?? '?'}, Fit: ${e.fitHighlights.join(', ') || 'General'}`,
    )
    .join('\n');

  return {
    system:
      'You are an FTC alliance selection strategist. Give blunt, actionable feedback on the top picklist candidates for our specific robot profile. Keep under 180 words.',
    user: `Our Robot: ${summarizeTeamForPrompt(ourTeam)}
Current Weights: Total=${weights.total}, Auto=${weights.auto}, TeleOp=${weights.teleop}, Endgame=${weights.endgame}, Consistency=${weights.consistency}, Complementarity=${weights.complementarity}.

Top Available Candidates:
${top8}

Highlight: (a) Best 1st-pick fit and why, (b) Best sleeper/backup pick if top seeds are taken, (c) Any trap/high-variance team to verify in pits first.`,
  };
}
