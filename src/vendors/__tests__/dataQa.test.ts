import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  computeFieldAnalytics,
  computeMatchProjections,
  computePicklist,
  PICKLIST_PRESETS,
} from '../../core/analytics';
import { createDemoSnapshot } from '../../storage/demoData';
import { createDefaultVault } from '../../storage/vault';
import {
  answerLocallyFromSnapshot,
  askAboutSnapshot,
  buildDataQaContext,
  extractMentionedTeams,
} from '../llm/dataQa';

describe('Ask About the Data engine', () => {
  const originalFetch = globalThis.fetch;

  afterEach(() => {
    globalThis.fetch = originalFetch;
    vi.restoreAllMocks();
  });

  it('extracts valid team numbers and builds context including pit notes for mentioned teams', () => {
    const snapshot = createDemoSnapshot();
    const benchmarks = computeFieldAnalytics(snapshot.teams, snapshot.ourTeamNumber);
    const projections = computeMatchProjections(
      snapshot.matches,
      snapshot.teams,
      snapshot.ourTeamNumber,
    );
    const picklist = computePicklist(
      snapshot.teams,
      snapshot.ourTeamNumber,
      PICKLIST_PRESETS.balanced.weights,
      benchmarks,
    );

    const valid = new Set(snapshot.teams.map((t) => t.teamNumber));
    expect(extractMentionedTeams('Compare #19901 vs 16405 and 999999', valid)).toEqual([
      19901, 16405,
    ]);

    const ctx = buildDataQaContext(
      'Tell me about #19901 and Q-1',
      snapshot,
      benchmarks,
      projections,
      picklist,
    );
    expect(ctx).toContain('MENTIONED TEAM DOSSIERS:');
    expect(ctx).toContain('Endgame specialist');
    expect(ctx).toContain('MENTIONED MATCHES:');
    expect(ctx).toContain('Q-1');
  });

  it('answers partner, comparison, pit-list, and match risk questions locally with team citations', () => {
    const snapshot = createDemoSnapshot();
    const benchmarks = computeFieldAnalytics(snapshot.teams, snapshot.ourTeamNumber);
    const projections = computeMatchProjections(
      snapshot.matches,
      snapshot.teams,
      snapshot.ourTeamNumber,
    );
    const picklist = computePicklist(
      snapshot.teams,
      snapshot.ourTeamNumber,
      PICKLIST_PRESETS.balanced.weights,
      benchmarks,
    );

    const partnerAns = answerLocallyFromSnapshot(
      'Who is our best Endgame alliance partner?',
      snapshot,
      benchmarks,
      projections,
      picklist,
    );
    expect(partnerAns.content).toContain('#11115');
    expect(partnerAns.referencedTeams.length).toBeGreaterThan(0);

    const cmpAns = answerLocallyFromSnapshot(
      'Compare #19901 vs #16405',
      snapshot,
      benchmarks,
      projections,
      picklist,
    );
    expect(cmpAns.referencedTeams).toEqual(expect.arrayContaining([19901, 16405]));

    const pitAns = answerLocallyFromSnapshot(
      'Which rookie or unscouted teams need pit scouting?',
      snapshot,
      benchmarks,
      projections,
      picklist,
    );
    expect(pitAns.content).toContain('#25884');

    const matchAns = answerLocallyFromSnapshot(
      'What are our toughest upcoming matches?',
      snapshot,
      benchmarks,
      projections,
      picklist,
    );
    expect(matchAns.content).toContain('Match outlook for #18422');
  });

  it('falls back to local analyst when no LLM is configured, and invokes LLM when enabled', async () => {
    const snapshot = createDemoSnapshot();
    const benchmarks = computeFieldAnalytics(snapshot.teams, snapshot.ourTeamNumber);
    const projections = computeMatchProjections(
      snapshot.matches,
      snapshot.teams,
      snapshot.ourTeamNumber,
    );
    const picklist = computePicklist(
      snapshot.teams,
      snapshot.ourTeamNumber,
      PICKLIST_PRESETS.balanced.weights,
      benchmarks,
    );

    const vault = createDefaultVault();
    const localReply = await askAboutSnapshot({
      question: 'Are there any cross-vendor conflicts?',
      history: [],
      snapshot,
      benchmarks,
      projections,
      picklist,
      vault,
    });
    expect(localReply.engine).toBe('local');
    expect(localReply.content).toContain('#15151');

    vault.activeLlmVendor = 'anthropic';
    vault.vendors.anthropic.enabled = true;
    vault.vendors.anthropic.apiKey = 'sk-ant-test';
    vault.vendors.anthropic.proxyMode = 'direct';

    globalThis.fetch = vi.fn(async () =>
      new Response(
        JSON.stringify({
          content: [{ type: 'text', text: 'Pair with #19901 for Endgame carry.' }],
        }),
        { status: 200 },
      ),
    ) as typeof fetch;

    const aiReply = await askAboutSnapshot({
      question: 'Best Endgame pick?',
      history: [],
      snapshot,
      benchmarks,
      projections,
      picklist,
      vault,
    });
    expect(aiReply.engine).toBe('llm');
    expect(aiReply.vendor).toBe('anthropic');
    expect(aiReply.referencedTeams).toEqual([19901]);
  });
});
