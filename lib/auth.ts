import { createHash, randomBytes, scryptSync, timingSafeEqual } from "node:crypto";
import { sql } from "./db";

/** scrypt via node:crypto — no native module to fail at build time on Vercel. */
export function hashPassword(password: string): string {
  const salt = randomBytes(16);
  const key = scryptSync(password, salt, 64);
  return `scrypt$${salt.toString("hex")}$${key.toString("hex")}`;
}

export function verifyPassword(password: string, stored: string): boolean {
  const parts = stored.split("$");
  if (parts.length !== 3 || parts[0] !== "scrypt") return false;
  const salt = Buffer.from(parts[1], "hex");
  const expected = Buffer.from(parts[2], "hex");
  const actual = scryptSync(password, salt, expected.length);
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

export function newSessionToken(): string {
  return randomBytes(32).toString("base64url");
}

/** Only the digest is stored, so a database dump does not hand over live sessions. */
export function tokenDigest(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

export interface Account {
  id: string;
  email: string;
  tier: "free" | "plus";
  plus_expires_at: string | null;
}

export async function accountForRequest(req: Request): Promise<Account | null> {
  const header = req.headers.get("authorization") ?? "";
  const token = header.startsWith("Bearer ") ? header.slice(7).trim() : "";
  if (!token) return null;

  const rows = (await sql`
    select a.id, a.email, a.tier, a.plus_expires_at
    from sessions s
    join accounts a on a.id = s.account_id
    where s.token_digest = ${tokenDigest(token)}
    limit 1
  `) as Account[];

  const account = rows[0];
  if (!account) return null;

  // An expired Plus grant silently becomes Free rather than staying entitled.
  if (account.tier === "plus" && account.plus_expires_at) {
    if (new Date(account.plus_expires_at).getTime() < Date.now()) {
      await sql`update accounts set tier = 'free' where id = ${account.id}`;
      account.tier = "free";
    }
  }
  return account;
}

export const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, content-type",
  "Access-Control-Allow-Methods": "GET, POST, PUT, DELETE, OPTIONS",
};

export function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json", ...CORS },
  });
}

export function fail(message: string, status = 400): Response {
  return json({ error: message }, status);
}
