import fs from 'node:fs';
import path from 'node:path';
import { app, net, safeStorage } from 'electron';

interface StoredGeminiKey {
  version: 1;
  encryptedB64: string;
}

interface GeminiApiResponse {
  candidates?: Array<{
    content?: { parts?: Array<{ text?: string }> };
    finishReason?: string;
  }>;
  promptFeedback?: { blockReason?: string };
  error?: { message?: string };
}

const GEMINI_MODEL = 'gemini-2.5-flash';
const MAX_PROMPT_LENGTH = 32_000;

export class GeminiService {
  private readonly keyPath = path.join(app.getPath('userData'), 'gemini-api-key.json');
  private encryptedKey: Buffer | null = null;

  constructor() {
    this.encryptedKey = this.loadEncryptedKey();
  }

  private loadEncryptedKey(): Buffer | null {
    try {
      if (!fs.existsSync(this.keyPath)) return null;
      const stored = JSON.parse(fs.readFileSync(this.keyPath, 'utf8')) as Partial<StoredGeminiKey>;
      if (stored.version !== 1 || typeof stored.encryptedB64 !== 'string') return null;
      return Buffer.from(stored.encryptedB64, 'base64');
    } catch {
      return null;
    }
  }

  isConfigured(): boolean {
    return this.encryptedKey !== null;
  }

  private async persistEncryptedKey(encrypted: Buffer): Promise<void> {
    const serialized = JSON.stringify({
      version: 1,
      encryptedB64: encrypted.toString('base64')
    } satisfies StoredGeminiKey);
    const tmpPath = `${this.keyPath}.tmp`;
    await fs.promises.writeFile(tmpPath, serialized, 'utf8');
    try {
      await fs.promises.rename(tmpPath, this.keyPath);
    } catch {
      await fs.promises.writeFile(this.keyPath, serialized, 'utf8');
      await fs.promises.rm(tmpPath, { force: true }).catch(() => {});
    }
  }

  async setApiKey(rawKey: string): Promise<boolean> {
    const apiKey = rawKey.trim();
    if (apiKey.length < 10 || apiKey.length > 256) return false;
    try {
      if (!(await safeStorage.isAsyncEncryptionAvailable())) return false;
      const encrypted = await safeStorage.encryptStringAsync(apiKey);
      await this.persistEncryptedKey(encrypted);
      this.encryptedKey = encrypted;
      return true;
    } catch {
      return false;
    }
  }

  clearApiKey(): void {
    this.encryptedKey = null;
    try {
      fs.rmSync(this.keyPath, { force: true });
    } catch {
      // The in-memory key is still cleared even if file removal fails.
    }
  }

  private async decryptApiKey(): Promise<string | null> {
    if (!this.encryptedKey) return null;
    try {
      const { result, shouldReEncrypt } = await safeStorage.decryptStringAsync(this.encryptedKey);
      if (shouldReEncrypt) {
        try {
          const reEncrypted = await safeStorage.encryptStringAsync(result);
          await this.persistEncryptedKey(reEncrypted);
          this.encryptedKey = reEncrypted;
        } catch {
          // Keep decrypted key usable even if background re-encryption persistence fails.
        }
      }
      return result;
    } catch {
      return null;
    }
  }

  async ask(rawPrompt: string): Promise<string> {
    const prompt = rawPrompt.trim().slice(0, MAX_PROMPT_LENGTH);
    if (!prompt) throw new Error('질문을 입력해 주세요.');
    const apiKey = await this.decryptApiKey();
    if (!apiKey) {
      throw new Error('설정 > 검색에서 Gemini API 키를 먼저 저장해 주세요.');
    }

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 45_000);
    try {
      const response = await net.fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:generateContent`,
        {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            'x-goog-api-key': apiKey
          },
          body: JSON.stringify({
            contents: [{ role: 'user', parts: [{ text: prompt }] }]
          }),
          signal: controller.signal
        }
      );
      const payload = (await response.json().catch(() => ({}))) as GeminiApiResponse;
      if (!response.ok) {
        throw new Error(payload.error?.message || `Gemini 요청 실패 (${response.status})`);
      }
      if (payload.promptFeedback?.blockReason) {
        throw new Error('Gemini 안전 정책으로 인해 답변이 차단되었습니다.');
      }
      const answer = payload.candidates?.[0]?.content?.parts
        ?.map((part) => part.text ?? '')
        .join('')
        .trim();
      if (!answer) throw new Error('Gemini가 표시할 답변을 반환하지 않았습니다.');
      return answer;
    } catch (error) {
      if (error instanceof Error && error.name === 'AbortError') {
        throw new Error('Gemini 응답 시간이 초과되었습니다. 다시 시도해 주세요.');
      }
      throw error;
    } finally {
      clearTimeout(timeout);
    }
  }
}
