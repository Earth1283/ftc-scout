import React from 'react';
import {
  CheckCircle,
  Code,
  Copy,
  Database,
  Eye,
  EyeSlash,
  FileCsv,
  FilmStrip,
  Key,
  LockKey,
  LockKeyOpen,
  MagnifyingGlass,
  Play,
  Plug,
  Sparkle,
  StopCircle,
  WarningCircle,
  X,
} from '@phosphor-icons/react';
import type {
  LlmVendorId,
  ProxyMode,
  ScanScope,
  VendorConfig,
  VendorEventPayload,
  VendorId,
  VendorVault,
} from '../core/types';
import type { BatchProgressEvent } from '../engine/orchestrator';
import { parseCustomDataset } from '../vendors/data/customImport';
import { testFirstConnection } from '../vendors/data/firstEvents';
import {
  FTC_REGION_OPTIONS,
  parseTeamNumberList,
  searchFtcScoutEvents,
  testFtcScoutConnection,
  type FtcScoutEventHit,
} from '../vendors/data/ftcscout';
import { testToaConnection } from '../vendors/data/toa';
import {
  CLOUDFLARE_WORKER_TEMPLATE,
  type VendorDiagnosticResult,
} from '../vendors/http';
import {
  DEFAULT_LLM_MODELS,
  testLlmConnection,
} from '../vendors/llm/providers';
import { testYoutubeConnection } from '../vendors/media/youtube';
import { CredentialsCryptoModal } from '../components/CredentialsCryptoModal';
import { formatVendorLabel } from '../utils/formatters';

interface SetupViewProps {
  vault: VendorVault;
  onUpdateVault: (next: VendorVault) => void;
  onRunBatch: () => void;
  onCancelBatch: () => void;
  onLoadDemo: () => void;
  onOpenSearch: () => void;
  backendProxyOnline: boolean;
  isBatchRunning: boolean;
  batchProgress: BatchProgressEvent | null;
  batchError: string | null;
  customPayload: VendorEventPayload | null;
  onSetCustomPayload: (payload: VendorEventPayload | null, label: string) => void;
  customLabel: string;
}

const VENDOR_META: Record<
  VendorId,
  {
    name: string;
    category: 'data' | 'media' | 'llm';
    corsNote: string;
    keyLabel?: string;
    needsKey: boolean;
    needsUsername?: boolean;
  }
> = {
  ftcscout: {
    name: 'FTCScout GraphQL + REST',
    category: 'data',
    corsNote: 'Zero-key public API with season history and QuickStats',
    needsKey: false,
  },
  first: {
    name: 'FIRST FTC Events API v2.0',
    category: 'data',
    corsNote: 'Basic Auth · Routed via Server Backend Proxy (/api/proxy)',
    keyLabel: 'Authorization Token',
    needsKey: true,
    needsUsername: true,
  },
  toa: {
    name: 'The Orange Alliance v3',
    category: 'data',
    corsNote: 'X-TOA-Key · Routed via Server Backend Proxy (/api/proxy)',
    keyLabel: 'X-TOA-Key',
    needsKey: true,
  },
  custom: {
    name: 'Custom CSV / JSON Dataset',
    category: 'data',
    corsNote: '100% local merge for pit spreadsheets or external exports',
    needsKey: false,
  },
  youtube: {
    name: 'YouTube Data API v3',
    category: 'media',
    corsNote: 'Optional reveal auto-fetch; falls back to zero-key search links',
    keyLabel: 'Google API Key',
    needsKey: true,
  },
  anthropic: {
    name: 'Anthropic Claude',
    category: 'llm',
    corsNote: 'Supports direct browser access or Server Backend Proxy',
    keyLabel: 'Anthropic API Key',
    needsKey: true,
  },
  openai: {
    name: 'OpenAI / Compatible (Ollama)',
    category: 'llm',
    corsNote: 'Routed via /api/proxy for api.openai.com or local Ollama URL',
    keyLabel: 'OpenAI API Key',
    needsKey: true,
  },
  openrouter: {
    name: 'OpenRouter',
    category: 'llm',
    corsNote: 'Native CORS or Server Backend Proxy · Access 100+ models',
    keyLabel: 'OpenRouter Key',
    needsKey: true,
  },
  gemini: {
    name: 'Google Gemini',
    category: 'llm',
    corsNote: 'Routed via Server Backend Proxy (/api/proxy)',
    keyLabel: 'Gemini API Key',
    needsKey: true,
  },
};

const DATA_VENDORS: VendorId[] = ['ftcscout', 'first', 'toa', 'custom'];
const LLM_VENDORS: VendorId[] = ['anthropic', 'openai', 'openrouter', 'gemini'];
const MEDIA_VENDORS: VendorId[] = ['youtube'];

export const SetupView: React.FC<SetupViewProps> = ({
  vault,
  onUpdateVault,
  onRunBatch,
  onCancelBatch,
  onLoadDemo,
  onOpenSearch,
  backendProxyOnline,
  isBatchRunning,
  batchProgress,
  batchError,
  customPayload,
  onSetCustomPayload,
  customLabel,
}) => {
  const [vaultTab, setVaultTab] = React.useState<'data' | 'llm' | 'media'>('data');
  const [searchHits, setSearchHits] = React.useState<FtcScoutEventHit[]>([]);
  const [searchErr, setSearchErr] = React.useState<string | null>(null);
  const [searching, setSearching] = React.useState(false);
  const [showSecrets, setShowSecrets] = React.useState<Record<string, boolean>>({});
  const [diagnostics, setDiagnostics] = React.useState<
    Partial<Record<VendorId, VendorDiagnosticResult | 'testing'>>
  >({});
  const [showWorkerModal, setShowWorkerModal] = React.useState(false);
  const [copiedWorker, setCopiedWorker] = React.useState(false);
  const [customPaste, setCustomPaste] = React.useState('');
  const [customError, setCustomError] = React.useState<string | null>(null);
  const [credModalMode, setCredModalMode] = React.useState<'export' | 'import' | null>(null);
  const [credNotice, setCredNotice] = React.useState<string | null>(null);

  const applyRoutingToAllVendors = (mode: ProxyMode) => {
    const nextVendors = { ...vault.vendors };
    for (const key of Object.keys(nextVendors) as VendorId[]) {
      if (key === 'custom') continue;
      nextVendors[key] = { ...nextVendors[key], proxyMode: mode };
    }
    onUpdateVault({ ...vault, vendors: nextVendors });
  };

  const updateVendor = (id: VendorId, patch: Partial<VendorConfig>) => {
    onUpdateVault({
      ...vault,
      vendors: {
        ...vault.vendors,
        [id]: { ...vault.vendors[id], ...patch },
      },
    });
  };

  const handleEventSearch = async () => {
    setSearching(true);
    setSearchErr(null);
    try {
      const hits = await searchFtcScoutEvents(
        vault.season,
        vault.eventCode,
        vault.vendors.ftcscout,
        vault.globalProxyUrl,
      );
      setSearchHits(hits);
      if (hits.length === 0) {
        setSearchErr('No matching events found. Try Search (⌘K) for broader filtering.');
      }
    } catch (err) {
      setSearchHits([]);
      setSearchErr(err instanceof Error ? err.message : String(err));
    } finally {
      setSearching(false);
    }
  };

  const runDiagnostic = async (id: VendorId) => {
    setDiagnostics((prev) => ({ ...prev, [id]: 'testing' }));
    const cfg = vault.vendors[id];
    let res: VendorDiagnosticResult;
    if (id === 'ftcscout') {
      res = await testFtcScoutConnection(cfg, vault.globalProxyUrl);
    } else if (id === 'first') {
      res = await testFirstConnection(vault.season, cfg, vault.globalProxyUrl);
    } else if (id === 'toa') {
      res = await testToaConnection(cfg, vault.globalProxyUrl);
    } else if (id === 'youtube') {
      res = await testYoutubeConnection(cfg, vault.globalProxyUrl);
    } else if (
      id === 'anthropic' ||
      id === 'openai' ||
      id === 'openrouter' ||
      id === 'gemini'
    ) {
      res = await testLlmConnection(id, cfg, vault.globalProxyUrl);
    } else {
      res = {
        ok: Boolean(customPayload),
        kind: customPayload ? 'connected' : 'not_found',
        latencyMs: 0,
        message: customPayload
          ? `Loaded ${customPayload.teams.length} custom team records.`
          : 'Upload or paste a CSV/JSON dataset below.',
      };
    }
    setDiagnostics((prev) => ({ ...prev, [id]: res }));
  };

  const handleCustomTextLoad = (text: string, label = 'pasted-dataset') => {
    setCustomError(null);
    try {
      const parsed = parseCustomDataset(text, label);
      onSetCustomPayload(parsed, `${label} (${parsed.teams.length} teams)`);
      updateVendor('custom', { enabled: true });
    } catch (err) {
      setCustomError(err instanceof Error ? err.message : String(err));
    }
  };

  const renderVendorCard = (id: VendorId) => {
    const meta = VENDOR_META[id];
    const cfg = vault.vendors[id];
    const diag = diagnostics[id];
    const isLlm = meta.category === 'llm';
    const isActiveLlm = isLlm && vault.activeLlmVendor === id;

    return (
      <div
        key={id}
        className={`surface-card p-5 flex flex-col justify-between gap-4 transition-opacity ${
          cfg.enabled
            ? 'border-[var(--border-strong)] border-l-2 border-l-[var(--accent-orange)]'
            : 'opacity-55 hover:opacity-85'
        }`}
      >
        <div className="space-y-3">
          <div className="flex items-start justify-between gap-3">
            <div>
              <div className="flex items-center gap-2">
                <span className="font-semibold text-sm text-[var(--text-primary)]">
                  {meta.name}
                </span>
                {id === 'first' && (
                  <span className="px-1.5 py-0.5 text-[10px] font-mono-num bg-[var(--ok-fill)] text-[var(--ok-ink)] border border-[var(--ok-border)] rounded-[4px]">
                    Official Live Source
                  </span>
                )}
                {isActiveLlm && (
                  <span className="px-1.5 py-0.5 text-[10px] font-mono-num bg-[var(--accent-orange-soft)] text-[var(--accent-orange)] border border-[var(--accent-orange-border)] rounded-[4px]">
                    Primary AI
                  </span>
                )}
              </div>
              <p className="text-xs text-[var(--text-secondary)] mt-0.5">
                {meta.corsNote}
              </p>
            </div>

            <label className="inline-flex items-center gap-1.5 text-xs font-mono-num cursor-pointer shrink-0 select-none">
              <input
                type="checkbox"
                checked={cfg.enabled}
                onChange={(e) => {
                  const enabled = e.target.checked;
                  if (isLlm && enabled) {
                    onUpdateVault({
                      ...vault,
                      activeLlmVendor: id as LlmVendorId,
                      vendors: {
                        ...vault.vendors,
                        [id]: { ...cfg, enabled: true },
                      },
                    });
                  } else {
                    updateVendor(id, { enabled });
                  }
                }}
                className="accent-[var(--accent-orange)] w-4 h-4"
              />
              <span className={cfg.enabled ? 'text-[var(--ok-ink)]' : 'text-[var(--text-muted)]'}>
                {cfg.enabled ? 'On' : 'Off'}
              </span>
            </label>
          </div>

          {meta.needsUsername && (
            <label className="block text-xs">
              <span className="text-[var(--text-secondary)] block mb-1">
                FIRST API Username
              </span>
              <input
                type="text"
                value={cfg.username ?? ''}
                onChange={(e) => updateVendor(id, { username: e.target.value })}
                placeholder="your-first-username"
                className="input-field w-full h-9 px-3 font-mono-num text-xs"
              />
            </label>
          )}

          {meta.needsKey && (
            <label className="block text-xs">
              <span className="text-[var(--text-secondary)] block mb-1">
                {meta.keyLabel}
              </span>
              <div className="flex gap-1.5">
                <input
                  type={showSecrets[id] ? 'text' : 'password'}
                  value={cfg.apiKey ?? ''}
                  onChange={(e) => updateVendor(id, { apiKey: e.target.value })}
                  placeholder="Stored locally in browser localStorage"
                  className="input-field flex-1 h-9 px-3 font-mono-num text-xs"
                />
                <button
                  type="button"
                  onClick={() =>
                    setShowSecrets((p) => ({ ...p, [id]: !p[id] }))
                  }
                  className="btn-ghost px-2.5 h-9"
                  aria-label="Toggle key visibility"
                >
                  {showSecrets[id] ? <EyeSlash size={15} /> : <Eye size={15} />}
                </button>
              </div>
            </label>
          )}

          {isLlm && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <label className="block text-xs">
                <span className="text-[var(--text-secondary)] block mb-1">Model</span>
                <input
                  type="text"
                  value={cfg.model ?? DEFAULT_LLM_MODELS[id as LlmVendorId]}
                  onChange={(e) => updateVendor(id, { model: e.target.value })}
                  className="input-field w-full h-9 px-2.5 font-mono-num text-xs"
                />
              </label>
              <label className="block text-xs">
                <span className="text-[var(--text-secondary)] block mb-1">
                  Base URL (Optional)
                </span>
                <input
                  type="text"
                  value={cfg.baseUrl ?? ''}
                  onChange={(e) => updateVendor(id, { baseUrl: e.target.value })}
                  placeholder={id === 'openai' ? 'http://localhost:11434/v1' : 'Default'}
                  className="input-field w-full h-9 px-2.5 font-mono-num text-xs"
                />
              </label>
            </div>
          )}

          {id === 'custom' && (
            <div className="space-y-2.5 pt-1">
              <div className="flex items-center gap-2">
                <label className="btn-ghost h-8 px-3 text-xs inline-flex items-center gap-1.5 cursor-pointer">
                  <FileCsv size={15} weight="bold" />
                  <span>Upload CSV / JSON</span>
                  <input
                    type="file"
                    accept=".csv,.json,.txt"
                    className="hidden"
                    onChange={async (e) => {
                      const f = e.target.files?.[0];
                      if (!f) return;
                      const txt = await f.text();
                      handleCustomTextLoad(txt, f.name);
                      e.currentTarget.value = '';
                    }}
                  />
                </label>
                {customPayload && (
                  <span className="text-xs font-mono-num text-[var(--ok-ink)]">
                    {customLabel}
                  </span>
                )}
              </div>
              <textarea
                rows={2}
                value={customPaste}
                onChange={(e) => setCustomPaste(e.target.value)}
                placeholder="Or paste CSV/JSON: teamNumber,totalOpr,drivetrain,pitNotes"
                className="input-field w-full p-2.5 font-mono-num text-xs"
              />
              {customPaste.trim() && (
                <button
                  type="button"
                  onClick={() => handleCustomTextLoad(customPaste, 'pasted')}
                  className="btn-ink h-7 px-3 text-xs"
                >
                  Parse Pasted Data
                </button>
              )}
              {customError && (
                <div className="text-xs text-[var(--red-ink)]">{customError}</div>
              )}
            </div>
          )}

          {id !== 'custom' && (
            <div className="flex items-center gap-2 pt-1">
              <span className="text-xs text-[var(--text-muted)] shrink-0">
                Routing:
              </span>
              <select
                value={cfg.proxyMode}
                onChange={(e) =>
                  updateVendor(id, { proxyMode: e.target.value as ProxyMode })
                }
                className="input-field h-8 px-2.5 text-xs font-mono-num flex-1"
              >
                <option value="auto">Auto (Server Backend if available)</option>
                <option value="backend">Server Backend Proxy (/api/proxy)</option>
                <option value="direct">Direct Browser Fetch</option>
                <option value="custom">Custom External Proxy URL</option>
              </select>
              {cfg.proxyMode === 'custom' && (
                <input
                  type="text"
                  value={cfg.customProxyUrl ?? ''}
                  onChange={(e) =>
                    updateVendor(id, { customProxyUrl: e.target.value })
                  }
                  placeholder="https://your-worker.workers.dev"
                  className="input-field flex-1 h-8 px-2.5 text-xs font-mono-num"
                />
              )}
            </div>
          )}
        </div>

        {/* Bottom-aligned Footer Actions + Diagnostics */}
        <div className="pt-3 border-t border-[var(--border-hairline)] space-y-2">
          <div className="flex items-center justify-between gap-2">
            {isLlm && cfg.enabled ? (
              <button
                type="button"
                onClick={() =>
                  onUpdateVault({ ...vault, activeLlmVendor: id as LlmVendorId })
                }
                className={`text-xs font-medium px-2.5 h-8 rounded-[6px] border transition-colors ${
                  isActiveLlm
                    ? 'bg-[var(--accent-orange-soft)] text-[var(--accent-orange)] border-[var(--accent-orange-border)]'
                    : 'btn-ghost'
                }`}
              >
                {isActiveLlm ? 'Primary AI Selected' : 'Set as Primary AI'}
              </button>
            ) : (
              <span className="text-[11px] font-mono-num text-[var(--text-muted)]">
                vendor:{id}
              </span>
            )}

            <button
              type="button"
              onClick={() => runDiagnostic(id)}
              disabled={diag === 'testing'}
              className="btn-ghost h-8 px-3 text-xs inline-flex items-center gap-1.5"
            >
              <Plug size={14} weight="bold" />
              <span>{diag === 'testing' ? 'Testing...' : 'Test Connection'}</span>
            </button>
          </div>

          {diag && diag !== 'testing' && (
            <div
              className={`px-3 py-2 rounded-[6px] text-xs flex items-start gap-2 border ${
                diag.ok
                  ? 'bg-[var(--ok-fill)] text-[var(--ok-ink)] border-[var(--ok-border)]'
                  : 'bg-[var(--red-fill)] text-[var(--red-ink)] border-[var(--red-border)]'
              }`}
            >
              {diag.ok ? (
                <CheckCircle size={15} weight="bold" className="shrink-0 mt-0.5" />
              ) : (
                <WarningCircle size={15} weight="bold" className="shrink-0 mt-0.5" />
              )}
              <span>
                {diag.message}
                {diag.latencyMs > 0 ? ` (${diag.latencyMs}ms)` : ''}
              </span>
            </div>
          )}
        </div>
      </div>
    );
  };

  const countEnabled = (ids: VendorId[]) =>
    ids.filter((id) => vault.vendors[id]?.enabled).length;

  const activeVendorList =
    vaultTab === 'data'
      ? DATA_VENDORS
      : vaultTab === 'llm'
        ? LLM_VENDORS
        : MEDIA_VENDORS;

  return (
    <div className="space-y-6">
      {/* Competition Mission Control */}
      <section className="surface-card-strong p-5 lg:p-6 space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1 max-w-2xl">
            <h1 className="font-display font-extrabold text-2xl sm:text-3xl tracking-tight">
              Batch scouting mission control
            </h1>
            <p className="text-sm text-[var(--text-secondary)]">
              Set your team number, choose a single event, an entire FTC region, or a custom team list, and combine whichever data vendors you want.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={onLoadDemo}
              className="btn-ghost h-9 px-3.5 text-xs"
            >
              Load Sample Demo (24 Teams)
            </button>
            {isBatchRunning ? (
              <button
                type="button"
                onClick={onCancelBatch}
                className="btn-ink h-9 px-4 text-xs inline-flex items-center gap-1.5"
              >
                <StopCircle size={15} weight="fill" />
                Cancel Batch
              </button>
            ) : (
              <button
                type="button"
                onClick={onRunBatch}
                disabled={
                  (vault.scanScope === 'event' && !vault.eventCode.trim()) ||
                  (vault.scanScope === 'team-list' &&
                    parseTeamNumberList(vault.customTeamList).length === 0)
                }
                className="btn-primary h-9 px-4 text-xs inline-flex items-center gap-1.5"
              >
                <Play size={14} weight="fill" />
                Run Full Batch Scout
              </button>
            )}
          </div>
        </div>

        {/* Scan Scope Switcher */}
        <div className="flex flex-wrap items-center justify-between gap-3 pt-4 border-t border-[var(--border-hairline)]">
          <div className="inline-flex border border-[var(--border-hairline)] bg-[var(--bg-subtle)] rounded-[6px] p-1 gap-1">
            {(
              [
                ['event', 'Single Event'],
                ['region', 'All Teams (Region / Global)'],
                ['team-list', 'Custom Team List'],
              ] as Array<[ScanScope, string]>
            ).map(([scopeVal, label]) => (
              <button
                key={scopeVal}
                type="button"
                onClick={() => onUpdateVault({ ...vault, scanScope: scopeVal })}
                className={`px-3 py-1.5 text-xs font-semibold rounded-[4px] transition-colors ${
                  vault.scanScope === scopeVal
                    ? 'bg-[var(--bg-hover)] text-[var(--text-primary)] border border-[var(--border-strong)]'
                    : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)] border border-transparent'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <span className="text-xs font-mono-num text-[var(--text-muted)]">
            {vault.scanScope === 'event' && 'Scans 100% of teams attending the target event'}
            {vault.scanScope === 'region' &&
              (vault.targetRegion === 'All'
                ? 'Global season scan (~8,000+ active teams — supports Cancel)'
                : `Scans every active team in ${vault.targetRegion}`)}
            {vault.scanScope === 'team-list' &&
              `${parseTeamNumberList(vault.customTeamList).length} unique teams queued`}
          </span>
        </div>

        {/* Target Inputs */}
        <div className="grid grid-cols-1 md:grid-cols-12 gap-3.5">
          <label className="md:col-span-3 block text-xs">
            <span className="font-medium text-[var(--text-secondary)] flex items-center justify-between mb-1.5">
              <span>Our FTC Team #</span>
              <button
                type="button"
                onClick={onOpenSearch}
                className="text-[var(--accent-orange)] hover:underline font-medium"
              >
                Find team
              </button>
            </span>
            <input
              type="number"
              min={1}
              value={vault.ourTeamNumber || ''}
              onChange={(e) =>
                onUpdateVault({
                  ...vault,
                  ourTeamNumber: Number(e.target.value) || 0,
                })
              }
              placeholder="18422"
              className="input-field w-full h-9 px-3 font-mono-num font-semibold text-sm"
            />
          </label>

          <label className="md:col-span-2 block text-xs">
            <span className="font-medium text-[var(--text-secondary)] block mb-1.5">
              Season
            </span>
            <select
              value={vault.season}
              onChange={(e) =>
                onUpdateVault({ ...vault, season: Number(e.target.value) })
              }
              className="input-field w-full h-9 px-2.5 font-mono-num text-sm"
            >
              <option value={2026}>2026–27</option>
              <option value={2025}>2025–26</option>
              <option value={2024}>2024–25</option>
              <option value={2023}>2023–24</option>
            </select>
          </label>

          {vault.scanScope === 'event' && (
            <div className="md:col-span-4 text-xs relative">
              <span className="font-medium text-[var(--text-secondary)] block mb-1.5">
                Target Event Code
              </span>
              <div className="flex gap-1.5">
                <input
                  type="text"
                  value={vault.eventCode}
                  onChange={(e) =>
                    onUpdateVault({
                      ...vault,
                      eventCode: e.target.value.toUpperCase(),
                    })
                  }
                  placeholder="e.g. USCA-DEMO or USMACMP"
                  className="input-field flex-1 h-9 px-3 font-mono-num font-semibold text-sm"
                />
                <button
                  type="button"
                  onClick={handleEventSearch}
                  disabled={searching}
                  className="btn-ghost h-9 px-3 inline-flex items-center gap-1"
                  aria-label="Search live events on FTCScout"
                >
                  <MagnifyingGlass size={14} weight="bold" />
                  <span>{searching ? '...' : 'Find'}</span>
                </button>
              </div>
              {searchErr && (
                <div className="mt-1.5 text-xs text-[var(--warn-ink)]">
                  {searchErr}
                </div>
              )}
              {searchHits.length > 0 && (
                <div className="absolute left-0 right-0 top-full mt-1.5 z-20 surface-card-strong max-h-60 overflow-y-auto divide-y divide-[var(--border-hairline)]">
                  <div className="px-3 py-2 bg-[var(--bg-subtle)] flex items-center justify-between text-[11px] font-mono-num">
                    <span className="text-[var(--text-secondary)]">
                      FTCScout Event Matches
                    </span>
                    <button
                      type="button"
                      onClick={() => setSearchHits([])}
                      className="text-[var(--accent-orange)] hover:underline"
                    >
                      Close
                    </button>
                  </div>
                  {searchHits.map((hit) => (
                    <button
                      key={hit.code}
                      type="button"
                      onClick={() => {
                        onUpdateVault({ ...vault, eventCode: hit.code });
                        setSearchHits([]);
                        setSearchErr(null);
                      }}
                      className="w-full text-left px-3 py-2 hover:bg-[var(--bg-hover)] flex items-center justify-between gap-2"
                    >
                      <div>
                        <div className="font-medium text-xs flex items-center gap-1.5">
                          <span>{hit.name}</span>
                          {hit.hasMatches && (
                            <span className="px-1.5 py-0.5 text-[10px] font-mono-num bg-[var(--blue-fill)] text-[var(--blue-ink)] rounded-[4px]">
                              Matches
                            </span>
                          )}
                        </div>
                        <div className="text-[11px] text-[var(--text-muted)]">
                          {[hit.city, hit.state, hit.country].filter(Boolean).join(', ')}
                          {hit.start ? ` · ${hit.start.slice(0, 10)}` : ''}
                        </div>
                      </div>
                      <span className="font-mono-num font-semibold text-xs text-[var(--accent-orange)]">
                        {hit.code}
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}

          {vault.scanScope === 'region' && (
            <>
              <label className="md:col-span-2 text-xs block">
                <span className="font-medium text-[var(--text-secondary)] block mb-1.5">
                  Target Region
                </span>
                <select
                  value={vault.targetRegion}
                  onChange={(e) =>
                    onUpdateVault({ ...vault, targetRegion: e.target.value })
                  }
                  className="input-field w-full h-9 px-2.5 font-mono-num text-xs"
                >
                  {FTC_REGION_OPTIONS.map((r) => (
                    <option key={r.value} value={r.value}>
                      {r.label}
                    </option>
                  ))}
                </select>
              </label>

              <label className="md:col-span-2 text-xs block">
                <span className="font-medium text-[var(--text-secondary)] block mb-1.5">
                  Team Cap
                </span>
                <select
                  value={vault.scanTeamLimit === null ? 'all' : String(vault.scanTeamLimit)}
                  onChange={(e) =>
                    onUpdateVault({
                      ...vault,
                      scanTeamLimit:
                        e.target.value === 'all' ? null : Number(e.target.value),
                    })
                  }
                  className="input-field w-full h-9 px-2.5 font-mono-num text-xs"
                >
                  <option value="all">All (Unlimited)</option>
                  <option value="200">Top 200</option>
                  <option value="500">Top 500</option>
                  <option value="1500">Top 1,500</option>
                </select>
              </label>
            </>
          )}

          {vault.scanScope === 'team-list' && (
            <label className="md:col-span-4 text-xs block">
              <span className="font-medium text-[var(--text-secondary)] block mb-1.5">
                Team Numbers (comma, space, or newline separated)
              </span>
              <textarea
                rows={2}
                value={vault.customTeamList}
                onChange={(e) =>
                  onUpdateVault({ ...vault, customTeamList: e.target.value })
                }
                placeholder="18422, 11115, 16405, 14320, 19901..."
                className="input-field w-full p-2.5 font-mono-num text-xs"
              />
            </label>
          )}

          <label className="md:col-span-3 block text-xs">
            <span className="font-medium text-[var(--text-secondary)] flex items-center justify-between mb-1.5">
              <span>External CORS Proxy</span>
              <button
                type="button"
                onClick={() => setShowWorkerModal(true)}
                className="text-[var(--accent-orange)] hover:underline inline-flex items-center gap-1"
              >
                <Code size={12} /> Worker template
              </button>
            </span>
            <input
              type="text"
              value={vault.globalProxyUrl ?? ''}
              onChange={(e) =>
                onUpdateVault({ ...vault, globalProxyUrl: e.target.value })
              }
              placeholder="Blank = server backend (/api/proxy)"
              className="input-field w-full h-9 px-2.5 font-mono-num text-xs"
            />
          </label>
        </div>

        {/* Server Backend Proxy Control Strip */}
        <div className="flex flex-wrap items-center justify-between gap-3 pt-4 border-t border-[var(--border-hairline)]">
          <div className="flex flex-wrap items-center gap-2.5 text-xs">
            <span
              className={`px-2.5 py-1 font-mono-num text-[11px] rounded-[4px] border inline-flex items-center gap-1.5 ${
                backendProxyOnline
                  ? 'bg-[var(--ok-fill)] text-[var(--ok-ink)] border-[var(--ok-border)]'
                  : 'bg-[var(--warn-fill)] text-[var(--warn-ink)] border-[var(--warn-border)]'
              }`}
            >
              <span
                className={`w-2 h-2 rounded-full ${
                  backendProxyOnline ? 'bg-[var(--ok-ink)]' : 'bg-[var(--warn-ink)]'
                }`}
              />
              {backendProxyOnline
                ? 'Backend Proxy: Online (/api/proxy)'
                : 'Static Mode (No Backend Detected)'}
            </span>
            <span className="text-xs text-[var(--text-secondary)]">
              Relays FIRST, TOA, YouTube & LLM calls through the server to avoid browser CORS blocks.
            </span>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => applyRoutingToAllVendors('backend')}
              className="btn-ghost h-8 px-3 text-xs"
            >
              Proxy All via Backend
            </button>
            <button
              type="button"
              onClick={() => applyRoutingToAllVendors('auto')}
              className="btn-ghost h-8 px-3 text-xs text-[var(--text-secondary)]"
            >
              Reset to Auto
            </button>
          </div>
        </div>

        {/* Live Batch Progress Console */}
        {(batchProgress || batchError) && (
          <div className="p-4 bg-[var(--bg-canvas)] border border-[var(--border-strong)] rounded-[8px] space-y-3 font-mono-num text-xs">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[var(--accent-orange)] font-semibold">
                Batch Pipeline · {batchProgress?.phase ?? 'error'}
              </span>
              {batchProgress && (
                <span className="text-[var(--text-secondary)]">
                  Cache hits: {batchProgress.cacheHits}
                </span>
              )}
            </div>
            {batchProgress && (
              <div className="text-[var(--text-primary)]">{batchProgress.message}</div>
            )}
            {batchProgress && (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
                {(
                  Object.entries(batchProgress.vendorProgress) as Array<
                    [
                      VendorId,
                      NonNullable<BatchProgressEvent['vendorProgress'][VendorId]>,
                    ]
                  >
                ).map(([vid, vp]) => {
                  const pct =
                    vp.total > 0 ? Math.round((vp.completed / vp.total) * 100) : 0;
                  return (
                    <div
                      key={vid}
                      className="p-2.5 bg-[var(--bg-surface)] border border-[var(--border-hairline)] rounded-[6px] space-y-1.5"
                    >
                      <div className="flex justify-between text-[11px]">
                        <span className="font-semibold">{formatVendorLabel(vid)}</span>
                        <span
                          className={
                            vp.status === 'error'
                              ? 'text-[var(--red-ink)]'
                              : vp.status === 'done'
                                ? 'text-[var(--ok-ink)]'
                                : 'text-[var(--warn-ink)]'
                          }
                        >
                          {vp.status}
                        </span>
                      </div>
                      <div className="h-1.5 bg-[var(--bg-subtle)] rounded-full overflow-hidden">
                        <div
                          className={`h-full transition-all ${
                            vp.status === 'error'
                              ? 'bg-[var(--red-ink)]'
                              : 'bg-[var(--accent-orange)]'
                          }`}
                          style={{ width: `${vp.status === 'done' ? 100 : pct}%` }}
                        />
                      </div>
                      {vp.detail && (
                        <div className="text-[11px] text-[var(--text-muted)] truncate">
                          {vp.detail}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
            {batchError && (
              <div className="text-[var(--red-ink)] border-t border-[var(--border-hairline)] pt-2">
                {batchError}
              </div>
            )}
            {batchProgress && batchProgress.warnings.length > 0 && (
              <div className="text-[var(--warn-ink)] border-t border-[var(--border-hairline)] pt-2 space-y-0.5 max-h-24 overflow-y-auto">
                {batchProgress.warnings.map((w, i) => (
                  <div key={i}>! {w}</div>
                ))}
              </div>
            )}
          </div>
        )}
      </section>

      {/* Tabbed Vendor Vault */}
      <section className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-display font-bold text-xl">Vendor Vault</h2>
            <p className="text-xs text-[var(--text-secondary)]">
              Enable any combination of datasets, AI models, and media sources. Credentials never leave your browser except to query the configured vendor.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setCredModalMode('export')}
              className="btn-ghost h-8 px-3 text-xs inline-flex items-center gap-1.5"
            >
              <LockKey size={14} weight="bold" className="text-[var(--accent-orange)]" />
              <span>Export Credentials</span>
            </button>
            <button
              type="button"
              onClick={() => setCredModalMode('import')}
              className="btn-ghost h-8 px-3 text-xs inline-flex items-center gap-1.5"
            >
              <LockKeyOpen size={14} weight="bold" />
              <span>Import Credentials</span>
            </button>

            <div className="inline-flex border border-[var(--border-hairline)] bg-[var(--bg-surface)] rounded-[6px] p-1 gap-1">
              <button
                type="button"
                onClick={() => setVaultTab('data')}
                className={`px-3 py-1.5 text-xs font-semibold rounded-[4px] inline-flex items-center gap-1.5 ${
                  vaultTab === 'data'
                    ? 'bg-[var(--bg-hover)] text-[var(--text-primary)] border border-[var(--border-strong)]'
                    : 'text-[var(--text-secondary)] border border-transparent'
                }`}
              >
                <Database size={14} weight="bold" />
                <span>FTC Data ({countEnabled(DATA_VENDORS)}/{DATA_VENDORS.length})</span>
              </button>
              <button
                type="button"
                onClick={() => setVaultTab('llm')}
                className={`px-3 py-1.5 text-xs font-semibold rounded-[4px] inline-flex items-center gap-1.5 ${
                  vaultTab === 'llm'
                    ? 'bg-[var(--bg-hover)] text-[var(--text-primary)] border border-[var(--border-strong)]'
                    : 'text-[var(--text-secondary)] border border-transparent'
                }`}
              >
                <Sparkle size={14} weight="bold" />
                <span>AI & LLMs ({countEnabled(LLM_VENDORS)}/{LLM_VENDORS.length})</span>
              </button>
              <button
                type="button"
                onClick={() => setVaultTab('media')}
                className={`px-3 py-1.5 text-xs font-semibold rounded-[4px] inline-flex items-center gap-1.5 ${
                  vaultTab === 'media'
                    ? 'bg-[var(--bg-hover)] text-[var(--text-primary)] border border-[var(--border-strong)]'
                    : 'text-[var(--text-secondary)] border border-transparent'
                }`}
              >
                <FilmStrip size={14} weight="bold" />
                <span>Media ({countEnabled(MEDIA_VENDORS)}/{MEDIA_VENDORS.length})</span>
              </button>
            </div>
          </div>
        </div>

        {credNotice && (
          <div className="px-3.5 py-2.5 bg-[var(--ok-fill)] border border-[var(--ok-border)] rounded-[6px] text-xs text-[var(--ok-ink)] flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-2">
              <CheckCircle size={15} weight="bold" />
              {credNotice}
            </span>
            <button
              type="button"
              onClick={() => setCredNotice(null)}
              className="hover:opacity-80"
              aria-label="Dismiss notice"
            >
              <X size={14} />
            </button>
          </div>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {activeVendorList.map((id) => renderVendorCard(id))}
        </div>
      </section>

      <CredentialsCryptoModal
        mode={credModalMode}
        vault={vault}
        onClose={() => setCredModalMode(null)}
        onApplyVault={(nextVault, importedCount) => {
          onUpdateVault(nextVault);
          setCredModalMode(null);
          setCredNotice(
            `Encrypted credentials decrypted and applied locally (${importedCount} vendor credential set${importedCount === 1 ? '' : 's'}).`,
          );
        }}
      />

      {/* Cloudflare Worker Template Modal */}
      {showWorkerModal && (
        <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="surface-card-strong max-w-2xl w-full p-5 space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Key size={16} weight="bold" className="text-[var(--accent-orange)]" />
                <h3 className="font-semibold text-sm">
                  Optional Cloudflare Worker CORS Proxy (Static Hosting)
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setShowWorkerModal(false)}
                className="btn-ghost p-1.5"
              >
                <X size={16} />
              </button>
            </div>
            <p className="text-xs text-[var(--text-secondary)]">
              When served by <code className="font-mono-num">npm run dev</code> or <code className="font-mono-num">npm run start</code>, <code className="font-mono-num">/api/proxy</code> already handles CORS automatically. Use this Worker only when deploying <code className="font-mono-num">dist/</code> purely statically.
            </p>
            <pre className="p-3.5 bg-[var(--bg-canvas)] border border-[var(--border-hairline)] text-[var(--text-primary)] rounded-[6px] text-xs font-mono-num overflow-x-auto max-h-72">
              {CLOUDFLARE_WORKER_TEMPLATE}
            </pre>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => {
                  navigator.clipboard?.writeText(CLOUDFLARE_WORKER_TEMPLATE);
                  setCopiedWorker(true);
                  setTimeout(() => setCopiedWorker(false), 1800);
                }}
                className="btn-primary h-8 px-3 text-xs inline-flex items-center gap-1.5"
              >
                <Copy size={14} />
                {copiedWorker ? 'Copied' : 'Copy Worker Code'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
