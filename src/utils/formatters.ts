const VENDOR_LABELS: Record<string, string> = {
  ftcscout: 'FTCScout',
  first: 'FIRST',
  toa: 'TOA',
  custom: 'Custom',
  youtube: 'YouTube',
  anthropic: 'Anthropic',
  openai: 'OpenAI',
  openrouter: 'OpenRouter',
  gemini: 'Gemini',
};

/** Formats a vendor identifier into its display label. */
export function formatVendorLabel(vendor: string): string {
  return VENDOR_LABELS[vendor.toLowerCase()] ?? vendor;
}

/** Formats an alliance side ('red' | 'blue') into title case. */
export function formatAllianceLabel(alliance: 'red' | 'blue'): string {
  return alliance === 'red' ? 'Red' : 'Blue';
}

/** Capitalizes the first character of a word and lowercases the remainder. */
export function capitalizeLabel(value: string): string {
  return value ? value.charAt(0).toUpperCase() + value.slice(1).toLowerCase() : value;
}
