// @vitest-environment node
import { describe, expect, it } from 'vitest';
import {
  applyDecryptedCredentials,
  CREDENTIALS_FILE_FORMAT,
  decryptCredentials,
  encryptCredentials,
  parseEncryptedCredentialsEnvelope,
} from '../credentialsCrypto';
import { createDefaultVault } from '../vault';

describe('encrypted credentials export & import', () => {
  it('encrypts credentials without leaking secrets and decrypts back accurately', async () => {
    const vault = createDefaultVault();
    vault.vendors.first.enabled = true;
    vault.vendors.first.username = 'pit-captain-18422';
    vault.vendors.first.apiKey = 'first-secret-token-xyz';
    vault.vendors.toa.enabled = true;
    vault.vendors.toa.apiKey = 'toa-secret-key-999';
    vault.vendors.anthropic.enabled = true;
    vault.vendors.anthropic.apiKey = 'sk-ant-secret-key-abc';
    vault.activeLlmVendor = 'anthropic';
    vault.globalProxyUrl = 'https://proxy.example.workers.dev';

    const encrypted = await encryptCredentials(vault, 'PitCrew#2025!', 10_000);

    // Ensure ciphertext never leaks secrets in plaintext
    expect(encrypted).not.toContain('first-secret-token-xyz');
    expect(encrypted).not.toContain('pit-captain-18422');
    expect(encrypted).not.toContain('toa-secret-key-999');
    expect(encrypted).not.toContain('sk-ant-secret-key-abc');

    const envelope = parseEncryptedCredentialsEnvelope(encrypted);
    expect(envelope.format).toBe(CREDENTIALS_FILE_FORMAT);
    expect(envelope.hint?.configuredCount).toBe(3);

    const payload = await decryptCredentials(encrypted, 'PitCrew#2025!');
    expect(payload.version).toBe(1);
    expect(payload.activeLlmVendor).toBe('anthropic');
    expect(payload.globalProxyUrl).toBe('https://proxy.example.workers.dev');
    expect(payload.vendors.first.username).toBe('pit-captain-18422');
    expect(payload.vendors.first.apiKey).toBe('first-secret-token-xyz');
    expect(payload.vendors.toa.apiKey).toBe('toa-secret-key-999');
    expect(payload.vendors.anthropic.apiKey).toBe('sk-ant-secret-key-abc');
  });

  it('rejects wrong password or tampered ciphertext', async () => {
    const vault = createDefaultVault();
    vault.vendors.toa.enabled = true;
    vault.vendors.toa.apiKey = 'toa-secret-123';

    const encrypted = await encryptCredentials(vault, 'CorrectPass1', 10_000);

    await expect(decryptCredentials(encrypted, 'WrongPass999')).rejects.toThrow(
      'Incorrect password or corrupted credentials file.',
    );

    const parsed = JSON.parse(encrypted) as { ciphertext: string };
    const flipped =
      parsed.ciphertext.slice(0, -2) +
      (parsed.ciphertext.endsWith('AA') ? 'BB' : 'AA');
    const tampered = JSON.stringify({ ...parsed, ciphertext: flipped });

    await expect(decryptCredentials(tampered, 'CorrectPass1')).rejects.toThrow(
      'Incorrect password or corrupted credentials file.',
    );
  });

  it('rejects unrecognized JSON files and preserves local target event on apply', async () => {
    expect(() =>
      parseEncryptedCredentialsEnvelope('{"hello":"world"}'),
    ).toThrow('Unrecognized file format');

    const source = createDefaultVault();
    source.ourTeamNumber = 11115;
    source.eventCode = 'USCHMP';
    source.vendors.toa.enabled = true;
    source.vendors.toa.apiKey = 'imported-toa-key';

    const encrypted = await encryptCredentials(source, 'TeamPass123', 10_000);
    const payload = await decryptCredentials(encrypted, 'TeamPass123');

    const target = createDefaultVault();
    target.ourTeamNumber = 18422;
    target.season = 2025;
    target.eventCode = 'USCA-LOCAL';

    const applied = applyDecryptedCredentials(target, payload);
    expect(applied.vendors.toa.apiKey).toBe('imported-toa-key');
    expect(applied.vendors.toa.enabled).toBe(true);
    expect(applied.ourTeamNumber).toBe(18422);
    expect(applied.eventCode).toBe('USCA-LOCAL');
  });
});
