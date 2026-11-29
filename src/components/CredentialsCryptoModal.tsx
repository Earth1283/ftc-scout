import React from 'react';
import {
  CheckCircle,
  DownloadSimple,
  Eye,
  EyeSlash,
  FileLock,
  LockKey,
  LockKeyOpen,
  UploadSimple,
  WarningCircle,
  X,
} from '@phosphor-icons/react';
import type { VendorVault } from '../core/types';
import { formatVendorLabel } from '../utils/formatters';
import {
  applyDecryptedCredentials,
  countConfiguredCredentials,
  decryptCredentials,
  encryptCredentials,
  evaluatePasswordStrength,
  parseEncryptedCredentialsEnvelope,
  type EncryptedCredentialsFile,
} from '../storage/credentialsCrypto';

interface CredentialsCryptoModalProps {
  mode: 'export' | 'import' | null;
  vault: VendorVault;
  onClose: () => void;
  onApplyVault: (nextVault: VendorVault, importedVendorCount: number) => void;
}

export const CredentialsCryptoModal: React.FC<CredentialsCryptoModalProps> = ({
  mode,
  vault,
  onClose,
  onApplyVault,
}) => {
  const [password, setPassword] = React.useState('');
  const [confirmPassword, setConfirmPassword] = React.useState('');
  const [showPass, setShowPass] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [successMsg, setSuccessMsg] = React.useState<string | null>(null);

  const [selectedFileName, setSelectedFileName] = React.useState<string | null>(
    null,
  );
  const [rawFileText, setRawFileText] = React.useState<string | null>(null);
  const [parsedEnvelope, setParsedEnvelope] =
    React.useState<EncryptedCredentialsFile | null>(null);
  const [dragActive, setDragActive] = React.useState(false);

  const fileInputRef = React.useRef<HTMLInputElement>(null);
  const passwordInputRef = React.useRef<HTMLInputElement>(null);

  React.useEffect(() => {
    if (!mode) return;
    setPassword('');
    setConfirmPassword('');
    setShowPass(false);
    setBusy(false);
    setError(null);
    setSuccessMsg(null);
    setSelectedFileName(null);
    setRawFileText(null);
    setParsedEnvelope(null);
    setDragActive(false);

    if (mode === 'export') {
      const t = setTimeout(() => passwordInputRef.current?.focus(), 40);
      return () => clearTimeout(t);
    }
  }, [mode]);

  React.useEffect(() => {
    if (!mode) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !busy) onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [mode, busy, onClose]);

  if (!mode) return null;

  const secretSummary = countConfiguredCredentials(vault);
  const strength = evaluatePasswordStrength(password);

  const handleLoadFile = async (file: File) => {
    setError(null);
    setSuccessMsg(null);
    try {
      const text = await file.text();
      const env = parseEncryptedCredentialsEnvelope(text);
      setSelectedFileName(file.name);
      setRawFileText(text);
      setParsedEnvelope(env);
      setTimeout(() => passwordInputRef.current?.focus(), 40);
    } catch (err) {
      setSelectedFileName(null);
      setRawFileText(null);
      setParsedEnvelope(null);
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const handleExportSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccessMsg(null);

    if (password.length < 6) {
      setError('Use a password of at least 6 characters.');
      return;
    }
    if (password !== confirmPassword) {
      setError('Passwords do not match.');
      return;
    }

    setBusy(true);
    try {
      const encryptedJson = await encryptCredentials(vault, password);
      const blob = new Blob([encryptedJson], {
        type: 'application/json;charset=utf-8',
      });
      const url = URL.createObjectURL(blob);
      const dateStr = new Date().toISOString().slice(0, 10);
      const a = document.createElement('a');
      a.href = url;
      a.download = `ftc-scout-credentials-${dateStr}.ftccreds.json`;
      a.click();
      URL.revokeObjectURL(url);
      setSuccessMsg(
        `Encrypted file downloaded (${secretSummary.totalWithSecrets} credential set${secretSummary.totalWithSecrets === 1 ? '' : 's'} protected with AES-256-GCM).`,
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const handleImportSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (!rawFileText || !parsedEnvelope) {
      setError('Select a `.ftccreds.json` credentials file first.');
      return;
    }
    if (!password) {
      setError('Enter the passphrase for this encrypted file.');
      return;
    }

    setBusy(true);
    try {
      const payload = await decryptCredentials(rawFileText, password);
      const nextVault = applyDecryptedCredentials(vault, payload);
      const importedCount = countConfiguredCredentials(nextVault).totalWithSecrets;
      onApplyVault(nextVault, importedCount);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="cred-crypto-modal-title"
      className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget && !busy) onClose();
      }}
    >
      <div className="surface-card-strong max-w-md w-full p-5 space-y-4">
        {/* Header */}
        <div className="flex items-start justify-between gap-3 pb-3 border-b border-[var(--border-hairline)]">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-[6px] bg-[var(--accent-orange-soft)] border border-[var(--accent-orange-border)] flex items-center justify-center text-[var(--accent-orange)] shrink-0">
              {mode === 'export' ? (
                <LockKey size={18} weight="bold" />
              ) : (
                <LockKeyOpen size={18} weight="bold" />
              )}
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h3
                  id="cred-crypto-modal-title"
                  className="font-display font-bold text-base"
                >
                  {mode === 'export'
                    ? 'Export encrypted credentials'
                    : 'Import encrypted credentials'}
                </h3>
                <span className="px-1.5 py-0.5 text-[10px] font-mono-num bg-[var(--bg-subtle)] text-[var(--text-secondary)] border border-[var(--border-hairline)] rounded-[4px]">
                  AES-256-GCM
                </span>
              </div>
              <p className="text-xs text-[var(--text-secondary)] mt-0.5">
                {mode === 'export'
                  ? 'Client-side PBKDF2 encryption before saving to disk.'
                  : 'Decrypt a .ftccreds.json bundle and apply keys locally.'}
              </p>
            </div>
          </div>

          <button
            type="button"
            disabled={busy}
            onClick={onClose}
            aria-label="Close dialog"
            className="btn-ghost p-1.5"
          >
            <X size={15} weight="bold" />
          </button>
        </div>

        {mode === 'export' ? (
          <form onSubmit={handleExportSubmit} className="space-y-4">
            {/* Scope preview */}
            <div className="p-3 bg-[var(--bg-subtle)] border border-[var(--border-hairline)] rounded-[6px] space-y-2">
              <div className="flex items-center justify-between text-xs">
                <span className="text-[var(--text-secondary)]">
                  Vault items included
                </span>
                <span className="font-mono-num font-semibold text-[var(--text-primary)]">
                  {secretSummary.totalWithSecrets} credential
                  {secretSummary.totalWithSecrets === 1 ? '' : 's'} + routing
                </span>
              </div>
              {secretSummary.vendors.length > 0 ? (
                <div className="flex flex-wrap gap-1.5">
                  {secretSummary.vendors.map((v) => (
                    <span
                      key={v}
                      className="px-2 py-0.5 text-[10px] font-mono-num bg-[var(--bg-surface)] text-[var(--ok-ink)] border border-[var(--ok-border)] rounded-[4px]"
                    >
                      {formatVendorLabel(v)}
                    </span>
                  ))}
                </div>
              ) : (
                <p className="text-[11px] text-[var(--warn-ink)]">
                  No API keys or usernames are currently entered — only vendor routing and model preferences will be encrypted.
                </p>
              )}
            </div>

            {/* Passphrase + Strength */}
            <div className="space-y-2.5">
              <label className="block text-xs">
                <div className="flex items-center justify-between mb-1">
                  <span className="text-[var(--text-secondary)] font-medium">
                    Encryption password
                  </span>
                  <span className="font-mono-num text-[11px] text-[var(--text-muted)]">
                    {strength.label}
                  </span>
                </div>
                <div className="flex gap-1.5">
                  <input
                    ref={passwordInputRef}
                    type={showPass ? 'text' : 'password'}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Minimum 6 characters"
                    className="input-field flex-1 h-9 px-3 text-xs font-mono-num"
                    autoComplete="new-password"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPass((s) => !s)}
                    className="btn-ghost px-2.5 h-9"
                    aria-label="Toggle password visibility"
                  >
                    {showPass ? <EyeSlash size={15} /> : <Eye size={15} />}
                  </button>
                </div>
              </label>

              {/* 4-bar strength indicator */}
              <div className="grid grid-cols-4 gap-1.5">
                {[1, 2, 3, 4].map((level) => {
                  const active = strength.score >= level;
                  const color =
                    strength.score <= 1
                      ? 'bg-[var(--red-ink)]'
                      : strength.score === 2
                        ? 'bg-[var(--warn-ink)]'
                        : 'bg-[var(--ok-ink)]';
                  return (
                    <div
                      key={level}
                      className={`h-1 rounded-full transition-colors ${
                        active ? color : 'bg-[var(--bg-subtle)]'
                      }`}
                    />
                  );
                })}
              </div>

              <label className="block text-xs">
                <div className="flex items-center justify-between mb-1">
                  <span className="text-[var(--text-secondary)] font-medium">
                    Confirm password
                  </span>
                  {confirmPassword.length > 0 && (
                    <span
                      className={`font-mono-num text-[11px] ${
                        password === confirmPassword
                          ? 'text-[var(--ok-ink)]'
                          : 'text-[var(--red-ink)]'
                      }`}
                    >
                      {password === confirmPassword ? 'Match' : 'Mismatch'}
                    </span>
                  )}
                </div>
                <input
                  type={showPass ? 'text' : 'password'}
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  placeholder="Re-enter password"
                  className="input-field w-full h-9 px-3 text-xs font-mono-num"
                  autoComplete="new-password"
                />
              </label>
            </div>

            {error && (
              <div className="p-2.5 bg-[var(--red-fill)] border border-[var(--red-border)] rounded-[6px] text-xs text-[var(--red-ink)] flex items-start gap-2">
                <WarningCircle size={15} weight="bold" className="shrink-0 mt-0.5" />
                <span>{error}</span>
              </div>
            )}

            {successMsg && (
              <div className="p-2.5 bg-[var(--ok-fill)] border border-[var(--ok-border)] rounded-[6px] text-xs text-[var(--ok-ink)] flex items-start gap-2">
                <CheckCircle size={15} weight="bold" className="shrink-0 mt-0.5" />
                <span>{successMsg}</span>
              </div>
            )}

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-[var(--border-hairline)]">
              <button
                type="button"
                disabled={busy}
                onClick={onClose}
                className="btn-ghost h-9 px-3.5 text-xs"
              >
                {successMsg ? 'Done' : 'Cancel'}
              </button>
              <button
                type="submit"
                disabled={busy || password.length < 6 || password !== confirmPassword}
                className="btn-primary h-9 px-4 text-xs inline-flex items-center gap-1.5"
              >
                <DownloadSimple size={14} weight="bold" />
                <span>
                  {busy ? 'Encrypting...' : 'Encrypt & Download'}
                </span>
              </button>
            </div>
          </form>
        ) : (
          <form onSubmit={handleImportSubmit} className="space-y-4">
            {/* Step 1: Select File */}
            <div className="space-y-2">
              <span className="text-xs font-medium text-[var(--text-secondary)] block">
                1. Encrypted credentials file
              </span>

              {!parsedEnvelope ? (
                <div
                  onDragOver={(e) => {
                    e.preventDefault();
                    setDragActive(true);
                  }}
                  onDragLeave={() => setDragActive(false)}
                  onDrop={(e) => {
                    e.preventDefault();
                    setDragActive(false);
                    const file = e.dataTransfer.files?.[0];
                    if (file) void handleLoadFile(file);
                  }}
                  onClick={() => fileInputRef.current?.click()}
                  role="button"
                  tabIndex={0}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      fileInputRef.current?.click();
                    }
                  }}
                  className={`p-5 border border-dashed rounded-[8px] text-center cursor-pointer transition-colors space-y-1.5 ${
                    dragActive
                      ? 'border-[var(--accent-orange)] bg-[var(--accent-orange-soft)]'
                      : 'border-[var(--border-strong)] bg-[var(--bg-subtle)] hover:bg-[var(--bg-hover)]'
                  }`}
                >
                  <UploadSimple
                    size={22}
                    weight="bold"
                    className="mx-auto text-[var(--accent-orange)]"
                  />
                  <div className="text-xs font-semibold text-[var(--text-primary)]">
                    Drop <code className="font-mono-num">.ftccreds.json</code> or click to choose file
                  </div>
                  <div className="text-[11px] text-[var(--text-muted)]">
                    Decrypted entirely in your browser and saved to localStorage
                  </div>
                </div>
              ) : (
                <div className="p-3 bg-[var(--bg-subtle)] border border-[var(--ok-border)] rounded-[6px] flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <FileLock
                      size={20}
                      weight="fill"
                      className="text-[var(--ok-ink)] shrink-0"
                    />
                    <div className="min-w-0">
                      <div className="text-xs font-mono-num font-semibold truncate">
                        {selectedFileName}
                      </div>
                      <div className="text-[11px] font-mono-num text-[var(--text-muted)]">
                        {parsedEnvelope.hint?.configuredCount ?? '?'} credentials ·{' '}
                        {new Date(parsedEnvelope.exportedAt).toLocaleDateString()}
                      </div>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="btn-ghost h-7 px-2.5 text-[11px] shrink-0"
                  >
                    Change
                  </button>
                </div>
              )}

              <input
                ref={fileInputRef}
                type="file"
                accept=".json,.ftccreds.json"
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) void handleLoadFile(f);
                  e.currentTarget.value = '';
                }}
              />
            </div>

            {/* Step 2: Enter Password */}
            <label className="block text-xs">
              <span className="text-[var(--text-secondary)] font-medium block mb-1">
                2. Decryption password
              </span>
              <div className="flex gap-1.5">
                <input
                  ref={passwordInputRef}
                  type={showPass ? 'text' : 'password'}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  disabled={!parsedEnvelope}
                  placeholder={
                    parsedEnvelope
                      ? 'Enter passphrase used when exporting'
                      : 'Choose a file above first'
                  }
                  className="input-field flex-1 h-9 px-3 text-xs font-mono-num"
                  autoComplete="current-password"
                />
                <button
                  type="button"
                  disabled={!parsedEnvelope}
                  onClick={() => setShowPass((s) => !s)}
                  className="btn-ghost px-2.5 h-9"
                  aria-label="Toggle password visibility"
                >
                  {showPass ? <EyeSlash size={15} /> : <Eye size={15} />}
                </button>
              </div>
            </label>

            {error && (
              <div className="p-2.5 bg-[var(--red-fill)] border border-[var(--red-border)] rounded-[6px] text-xs text-[var(--red-ink)] flex items-start gap-2">
                <WarningCircle size={15} weight="bold" className="shrink-0 mt-0.5" />
                <span>{error}</span>
              </div>
            )}

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-[var(--border-hairline)]">
              <button
                type="button"
                disabled={busy}
                onClick={onClose}
                className="btn-ghost h-9 px-3.5 text-xs"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={busy || !parsedEnvelope || !password}
                className="btn-primary h-9 px-4 text-xs inline-flex items-center gap-1.5"
              >
                <LockKeyOpen size={14} weight="bold" />
                <span>
                  {busy ? 'Decrypting...' : 'Decrypt & Apply Locally'}
                </span>
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
};
