import { CORS, fail, json, newSessionToken, tokenDigest, verifyPassword } from "@/lib/auth";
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

  const rows = (await sql`
    select id, email, password_hash, tier from accounts where email = ${email} limit 1
  `) as { id: string; email: string; password_hash: string; tier: string }[];

  const account = rows[0];
  // Same message either way, so this cannot be used to enumerate accounts.
  if (!account || !verifyPassword(password, account.password_hash)) {
    return fail("That email and password don't match.", 401);
  }

  const token = newSessionToken();
  await sql`
    insert into sessions (token_digest, account_id) values (${tokenDigest(token)}, ${account.id})
  `;

  return json({ token, account: { email: account.email, tier: account.tier } });
}
