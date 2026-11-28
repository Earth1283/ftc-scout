import { describe, expect, it } from 'vitest';
import { importSnapshotBundle, serializeSnapshotBundle } from '../bundle';
import { createDemoSnapshot } from '../demoData';

describe('snapshot export/import bundle', () => {
  it('strips secret keys and round-trips cleanly', () => {
    const demo = createDemoSnapshot();
    // Inject accidental secret-shaped property to verify sanitization
    (demo as unknown as Record<string, unknown>).apiKey = 'super-secret-123';
    (demo.eventMeta as unknown as Record<string, unknown>).token = 'hidden-tok';

    const serialized = serializeSnapshotBundle(demo);
    expect(serialized).not.toContain('super-secret-123');
    expect(serialized).not.toContain('hidden-tok');

    const restored = importSnapshotBundle(serialized);
    expect(restored.season).toBe(demo.season);
    expect(restored.eventCode).toBe(demo.eventCode);
    expect(restored.teams.length).toBe(demo.teams.length);
    expect(restored.matches.length).toBe(demo.matches.length);
  });
});
