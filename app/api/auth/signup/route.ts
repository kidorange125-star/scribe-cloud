import { CORS, fail, hashPassword, json, newSessionToken, tokenDigest } from "@/lib/auth";
import { sql } from "@/lib/db";

export async function OPTIONS() {
  return new Response(null, { status: 204, headers: CORS });
}

export async function POST(req: Request) {
  let body: { email?: string; password?: string };
  try {
    body = await req.json();
  } catch {
    return fail("Send JSON with an email and a password.");
  }

  const email = (body.email ?? "").trim().toLowerCase();
  const password = body.password ?? "";

  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return fail("That email address isn't valid.");
  if (password.length < 8) return fail("Use a password of at least 8 characters.");

  const existing = await sql`select id from accounts where email = ${email}`;
  if (existing.length > 0) return fail("An account already uses that email.", 409);

  const rows = (await sql`
    insert into accounts (email, password_hash)
    values (${email}, ${hashPassword(password)})
    returning id, email, tier
  `) as { id: string; email: string; tier: string }[];

  const account = rows[0];
  const token = newSessionToken();
  await sql`
    insert into sessions (token_digest, account_id) values (${tokenDigest(token)}, ${account.id})
  `;

  return json({ token, account: { email: account.email, tier: account.tier } }, 201);
}
