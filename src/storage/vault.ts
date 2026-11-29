import type { VendorConfig, VendorId, VendorVault } from '../core/types';
import {
  DEFAULT_AUTO_REFRESH_MINUTES,
  normalizeAutoRefreshMinutes,
} from '../utils/autoRefresh';
import { DEFAULT_LLM_MODELS } from '../vendors/llm/providers';

const VAULT_STORAGE_KEY = 'ftc_scout_vendor_vault_v1';

function defaultVendor(id: VendorId, enabled = false): VendorConfig {
  return {
    id,
    enabled,
    apiKey: '',
    username: '',
    model:
      id === 'anthropic' ||
      id === 'openai' ||
      id === 'openrouter' ||
      id === 'gemini'
        ? DEFAULT_LLM_MODELS[id]
        : undefined,
    baseUrl: '',
    proxyMode: 'auto',
    customProxyUrl: '',
  };
}

export function createDefaultVault(): VendorVault {
  return {
    ourTeamNumber: 18422,
    season: 2025,
    eventCode: 'USCA-DEMO',
    scanScope: 'event',
    targetRegion: 'USCANO',
    customTeamList: '',
    scanTeamLimit: null,
    autoRefreshMinutes: DEFAULT_AUTO_REFRESH_MINUTES,
    globalProxyUrl: '',
    activeLlmVendor: 'anthropic',
    vendors: {
      ftcscout: defaultVendor('ftcscout', true),
      first: defaultVendor('first', false),
      toa: defaultVendor('toa', false),
      custom: defaultVendor('custom', false),
      youtube: defaultVendor('youtube', false),
      anthropic: defaultVendor('anthropic', false),
      openai: defaultVendor('openai', false),
      openrouter: defaultVendor('openrouter', false),
      gemini: defaultVendor('gemini', false),
    },
  };
}

export function loadVendorVault(): VendorVault {
  const defaults = createDefaultVault();
  if (typeof localStorage === 'undefined') return defaults;
  try {
    const raw = localStorage.getItem(VAULT_STORAGE_KEY);
    if (!raw) return defaults;
    const parsed = JSON.parse(raw) as Partial<VendorVault>;
    const mergedVendors = { ...defaults.vendors };
    if (parsed.vendors) {
      for (const k of Object.keys(defaults.vendors) as VendorId[]) {
        if (parsed.vendors[k]) {
          mergedVendors[k] = {
            ...defaults.vendors[k],
            ...parsed.vendors[k],
            id: k,
          };
        }
      }
    }
    return {
      ...defaults,
      ...parsed,
      autoRefreshMinutes: normalizeAutoRefreshMinutes(parsed.autoRefreshMinutes),
      vendors: mergedVendors,
    };
  } catch {
    return defaults;
  }
}

export function saveVendorVault(vault: VendorVault): void {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(VAULT_STORAGE_KEY, JSON.stringify(vault));
  } catch {
    // Ignore storage quota errors cleanly
  }
}
