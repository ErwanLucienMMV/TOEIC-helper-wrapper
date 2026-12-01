import { createCipheriv, createDecipheriv, randomBytes, randomUUID } from 'node:crypto';
import { chmodSync, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { z } from 'zod';
import { selectableProviderSchema } from '../../../shared/src/contract';

const tokensSchema = z.object({
  accessToken: z.string().nullable(), refreshToken: z.string().nullable(), idToken: z.string(),
  expiresAt: z.number(), earliestRefreshAt: z.number(), scopes: z.array(z.string()),
}).strict();
const profileSchema = z.object({
  id: z.string(), clientId: z.string(), issuer: z.string(), subject: z.string(), email: z.string().nullable(),
  label: z.string(), tokens: tokensSchema.nullable(), model: z.string().nullable(), welcomeAcknowledged: z.boolean(),
  restriction: z.enum(['sign_in_required', 'usage_limited', 'ineligible']).nullable(),
}).strict();
const vaultSchema = z.object({
  version: z.literal(1), hostId: z.string(), activeId: z.string().nullable(),
  provider: selectableProviderSchema.nullable(), accounts: z.array(profileSchema),
}).strict();
export type Profile = z.infer<typeof profileSchema>;
export type Tokens = z.infer<typeof tokensSchema>;
export type VaultData = z.infer<typeof vaultSchema>;

// One API process owns this volume. This key protects token records from accidental
// disclosure; anyone with access to the complete volume can also read a local key.
export class AuthVault {
  private readonly key: Buffer;
  private readonly path: string;
  private data: VaultData;
  constructor(private readonly directory: string, externalKey?: string) {
    mkdirSync(directory, { recursive: true, mode: 0o700 }); chmodSync(directory, 0o700);
    this.path = join(directory, 'sessions.enc');
    const keyPath = join(directory, 'encryption.key');
    if (externalKey) {
      this.key = Buffer.from(externalKey, 'base64');
      if (this.key.length !== 32) throw new Error('The ChatGPT encryption key must encode exactly 32 bytes.');
    } else {
      if (!existsSync(keyPath)) {
        // Never create a replacement key for an existing encrypted vault.
        if (existsSync(this.path)) throw new Error('The ChatGPT vault encryption key is missing. Restore it from backup.');
        try { writeFileSync(keyPath, randomBytes(32), { flag: 'wx', mode: 0o600 }); }
        catch (error) { if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error; }
      }
      chmodSync(keyPath, 0o600); this.key = readFileSync(keyPath);
      if (this.key.length !== 32) throw new Error('The ChatGPT vault encryption key is invalid.');
    }
    if (existsSync(this.path)) {
      try {
        const bytes = readFileSync(this.path);
        const decipher = createDecipheriv('aes-256-gcm', this.key, bytes.subarray(0, 12));
        decipher.setAuthTag(bytes.subarray(12, 28));
        this.data = vaultSchema.parse(JSON.parse(Buffer.concat([decipher.update(bytes.subarray(28)), decipher.final()]).toString('utf8')));
        chmodSync(this.path, 0o600);
      } catch { throw new Error('The ChatGPT vault cannot be decrypted. Restore its original encryption key and data.'); }
    } else {
      this.data = { version: 1, hostId: `urn:uuid:${randomUUID()}`, activeId: null, provider: null, accounts: [] };
      this.persist();
    }
  }
  read(): VaultData { return structuredClone(this.data); }
  update(mutate: (data: VaultData) => void) {
    const next = this.read(); mutate(next);
    const previous = this.data; this.data = vaultSchema.parse(next);
    try { this.persist(); } catch (error) { this.data = previous; throw error; }
  }
  private persist() {
    const iv = randomBytes(12);
    const cipher = createCipheriv('aes-256-gcm', this.key, iv);
    const encrypted = Buffer.concat([cipher.update(JSON.stringify(this.data), 'utf8'), cipher.final()]);
    const temp = join(this.directory, `.sessions-${randomUUID()}.tmp`);
    writeFileSync(temp, Buffer.concat([iv, cipher.getAuthTag(), encrypted]), { mode: 0o600, flag: 'wx' });
    renameSync(temp, this.path); chmodSync(this.path, 0o600);
  }
}
