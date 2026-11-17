import { webcrypto } from "node:crypto";

export interface User {
  username: string;
  name: string;
  email: string;
  avatarUrl?: string;
}

export interface Session {
  user: User;
  /** Expiry, epoch ms. */
  exp: number;
}

export const SESSION_COOKIE = "gridcms_session";
export const SESSION_TTL_MS = 8 * 60 * 60 * 1000;

const subtle = webcrypto.subtle;

/** AES-GCM sealed cookies: the browser can neither read nor forge them. */
export async function sealer(secret: string) {
  const digest = await subtle.digest(
    "SHA-256",
    new TextEncoder().encode(secret),
  );
  const key = await subtle.importKey("raw", digest, "AES-GCM", false, [
    "encrypt",
    "decrypt",
  ]);

  return {
    async seal(value: unknown): Promise<string> {
      const iv = webcrypto.getRandomValues(new Uint8Array(12));
      const plain = new TextEncoder().encode(JSON.stringify(value));
      const sealed = new Uint8Array(
        await subtle.encrypt({ name: "AES-GCM", iv }, key, plain),
      );
      const out = new Uint8Array(iv.length + sealed.length);
      out.set(iv);
      out.set(sealed, iv.length);
      return Buffer.from(out).toString("base64url");
    },
    async unseal<T>(token: string | undefined): Promise<T | undefined> {
      if (!token) {
        return undefined;
      }
      try {
        const raw = Buffer.from(token, "base64url");
        const plain = await subtle.decrypt(
          { name: "AES-GCM", iv: raw.subarray(0, 12) },
          key,
          raw.subarray(12),
        );
        return JSON.parse(new TextDecoder().decode(plain)) as T;
      } catch {
        return undefined;
      }
    },
  };
}

export type Sealer = Awaited<ReturnType<typeof sealer>>;
