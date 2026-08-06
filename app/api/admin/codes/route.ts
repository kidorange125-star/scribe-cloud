import { randomBytes } from "node:crypto";
import { CORS, fail, json } from "@/lib/auth";
import { sql } from "@/lib/db";

export async function OPTIONS() {
  return new Response(null, { status: 204, headers: CORS });
}

const ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; // no O/0 or I/1

function makeCode(): string {
  const bytes = randomBytes(12);
  let out = "";
  for (let i = 0; i < 12; i++) {
    if (i > 0 && i % 4 === 0) out += "-";
    out += ALPHABET[bytes[i] % ALPHABET.length];
  }
  return out;
}

function authorised(req: Request): boolean {
  const secret = process.env.ADMIN_TOKEN;
  if (!secret) return false;
  const header = req.headers.get("authorization") ?? "";
  return header === `Bearer ${secret}`;
}

/** Mint redemption codes. Plus is granted by code only — nothing here takes payment. */
export async function POST(req: Request) {
  if (!authorised(req)) return fail("Not authorised.", 401);

  let body: { count?: number; months?: number };
  try {
    body = await req.json();
  } catch {
    body = {};
  }
  const count = Math.min(Math.max(body.count ?? 1, 1), 100);
  const months = Math.min(Math.max(body.months ?? 1, 1), 60);

  const codes: string[] = [];
  for (let i = 0; i < count; i++) {
    const code = makeCode();
    await sql`
      insert into redemption_codes (code, grants, months)
      values (${code}, 'plus', ${months})
      on conflict (code) do nothing
    `;
    codes.push(code);
  }
  return json({ codes, months }, 201);
}

export async function GET(req: Request) {
  if (!authorised(req)) return fail("Not authorised.", 401);
  const rows = await sql`
    select code, months, redeemed_at, created_at
    from redemption_codes order by created_at desc limit 200
  `;
  return json({ codes: rows });
}
