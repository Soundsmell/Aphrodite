import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { app, safeStorage } from 'electron';
import type { PasswordCredentialMeta, PendingPasswordPrompt } from '@shared/types/settings';
import { normalizeStrictOrigin } from '@shared/utils/url';

interface StoredVaultRecord {
  id: string;
  origin: string;
  username: string;
  encryptedB64: string;
  updatedAt: number;
}

interface PendingSaveEntry {
  origin: string;
  username: string;
  password: string;
}

export class PasswordVault {
  private readonly vaultPath: string;
  private records: StoredVaultRecord[] = [];
  private readonly pendingPrompts = new Map<number, PendingSaveEntry>();

  constructor() {
    this.vaultPath = path.join(app.getPath('userData'), 'vault.json');
    this.records = this.load();
  }

  private async isAvailableAsync(): Promise<boolean> {
    try {
      return await safeStorage.isAsyncEncryptionAvailable();
    } catch {
      return false;
    }
  }

  private load(): StoredVaultRecord[] {
    try {
      if (!fs.existsSync(this.vaultPath)) return [];
      const parsed = JSON.parse(fs.readFileSync(this.vaultPath, 'utf8'));
      if (!Array.isArray(parsed)) return [];
      return parsed.filter(
        (r): r is StoredVaultRecord =>
          Boolean(
            r &&
              typeof r === 'object' &&
              typeof r.id === 'string' &&
              typeof r.origin === 'string' &&
              typeof r.username === 'string' &&
              typeof r.encryptedB64 === 'string'
          )
      );
    } catch {
      return [];
    }
  }

  private saveToDisk(): void {
    const tmpPath = `${this.vaultPath}.tmp`;
    const serialized = JSON.stringify(this.records, null, 2);
    try {
      fs.writeFileSync(tmpPath, serialized, 'utf8');
      fs.renameSync(tmpPath, this.vaultPath);
    } catch {
      try {
        fs.writeFileSync(this.vaultPath, serialized, 'utf8');
      } catch (err) {
        console.error('[PasswordVault] Failed to write encrypted vault:', err);
      }
    }
  }

  listMetadata(): PasswordCredentialMeta[] {
    return this.records.map((r) => ({
      id: r.id,
      origin: r.origin,
      username: r.username,
      updatedAt: r.updatedAt
    }));
  }

  getCandidatesForOrigin(rawUrl: string): PasswordCredentialMeta[] {
    const origin = normalizeStrictOrigin(rawUrl);
    if (!origin) return [];
    return this.records
      .filter((r) => r.origin === origin)
      .map((r) => ({
        id: r.id,
        origin: r.origin,
        username: r.username,
        updatedAt: r.updatedAt
      }));
  }

  async saveCredential(rawUrl: string, username: string, password: string): Promise<boolean> {
    const origin = normalizeStrictOrigin(rawUrl);
    const cleanUser = username.trim();
    if (!origin || !cleanUser || !password) return false;
    if (!(await this.isAvailableAsync())) {
      console.warn('[PasswordVault] OS DPAPI encryption unavailable.');
      return false;
    }

    const encrypted = await safeStorage.encryptStringAsync(password);
    const encryptedB64 = encrypted.toString('base64');
    const existingIdx = this.records.findIndex(
      (r) => r.origin === origin && r.username === cleanUser
    );

    if (existingIdx >= 0) {
      this.records[existingIdx] = {
        ...this.records[existingIdx],
        encryptedB64,
        updatedAt: Date.now()
      };
    } else {
      this.records = [
        {
          id: `pw-${randomUUID().slice(0, 8)}`,
          origin,
          username: cleanUser,
          encryptedB64,
          updatedAt: Date.now()
        },
        ...this.records
      ];
    }

    this.saveToDisk();
    return true;
  }

  async decryptCredential(
    credentialId: string,
    expectedRawUrl: string
  ): Promise<{ username: string; password: string } | null> {
    const origin = normalizeStrictOrigin(expectedRawUrl);
    if (!origin) return null;
    const found = this.records.find((r) => r.id === credentialId && r.origin === origin);
    if (!found) return null;
    if (!(await this.isAvailableAsync())) return null;

    try {
      const buf = Buffer.from(found.encryptedB64, 'base64');
      const { result: password, shouldReEncrypt } = await safeStorage.decryptStringAsync(buf);
      if (shouldReEncrypt) {
        const reEncrypted = await safeStorage.encryptStringAsync(password);
        found.encryptedB64 = reEncrypted.toString('base64');
        found.updatedAt = Date.now();
        this.saveToDisk();
      }
      return { username: found.username, password };
    } catch (err) {
      console.warn('[PasswordVault] Failed to decrypt credential:', err);
      return null;
    }
  }

  async revealCredential(credentialId: string): Promise<string | null> {
    const found = this.records.find((record) => record.id === credentialId);
    if (!found) return null;
    const decrypted = await this.decryptCredential(found.id, found.origin);
    return decrypted?.password ?? null;
  }

  deleteCredential(credentialId: string): boolean {
    const before = this.records.length;
    this.records = this.records.filter((r) => r.id !== credentialId);
    if (this.records.length === before) return false;
    this.saveToDisk();
    return true;
  }

  async stageSavePrompt(
    instanceId: number,
    rawUrl: string,
    username: string,
    password: string
  ): Promise<boolean> {
    const origin = normalizeStrictOrigin(rawUrl);
    const cleanUser = username.trim();
    if (!origin || !cleanUser || !password) return false;

    const existing = this.records.find((r) => r.origin === origin && r.username === cleanUser);
    if (existing) {
      const dec = await this.decryptCredential(existing.id, origin);
      if (dec && dec.password === password) {
        return false;
      }
    }

    this.pendingPrompts.set(instanceId, { origin, username: cleanUser, password });
    return true;
  }

  getPendingPrompt(instanceId: number): PendingPasswordPrompt | null {
    const entry = this.pendingPrompts.get(instanceId);
    if (!entry) return null;
    return {
      origin: entry.origin,
      username: entry.username
    };
  }

  clearInstancePrompt(instanceId: number): void {
    this.pendingPrompts.delete(instanceId);
  }

  async resolveSavePrompt(instanceId: number, save: boolean): Promise<boolean> {
    const current = this.pendingPrompts.get(instanceId);
    this.pendingPrompts.delete(instanceId);
    if (!current || !save) return false;
    return this.saveCredential(current.origin, current.username, current.password);
  }
}
