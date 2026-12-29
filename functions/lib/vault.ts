import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";

/**
 * Keeps other services' keys encrypted in the database (AES-256-GCM). The encryption key lives only in the
 * function's environment, so a copy of the database alone reveals nothing. `owner` ties each sealed value to
 * one person and service: moved to another row, it does not open.
 */
export function createVault(secret: string) {
  if (secret.length < 32) throw new Error("CONNECTIONS_SECRET is too short");
  const key = createHash("sha256").update(secret).digest();
  return {
    seal(text: string, owner: string): string {
      const iv = randomBytes(12);
      const cipher = createCipheriv("aes-256-gcm", key, iv).setAAD(Buffer.from(owner));
      const body = Buffer.concat([cipher.update(text, "utf8"), cipher.final()]);
      return Buffer.concat([iv, cipher.getAuthTag(), body]).toString("base64");
    },
    /** Null when the value was sealed with another secret or for someone else. */
    open(sealed: string, owner: string): string | null {
      try {
        const bytes = Buffer.from(sealed, "base64");
        const decipher = createDecipheriv("aes-256-gcm", key, bytes.subarray(0, 12), { authTagLength: 16 })
          .setAAD(Buffer.from(owner)).setAuthTag(bytes.subarray(12, 28));
        return Buffer.concat([decipher.update(bytes.subarray(28)), decipher.final()]).toString("utf8");
      } catch {
        return null;
      }
    },
  };
}
export type Vault = ReturnType<typeof createVault>;
