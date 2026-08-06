import { accountForRequest, CORS, fail, json } from "@/lib/auth";
import { ensureGrant } from "@/lib/credits";
import { sql } from "@/lib/db";

export async function OPTIONS() {
  return new Response(null, { status: 204, headers: CORS });
}

export async function POST(req: Request) {
  const account = await accountForRequest(req);
  if (!account) return fail("Sign in before redeeming a code.", 401);

  let body: { code?: string };
  try {
    body = await req.json();
  } catch {
    return fail("Send JSON with a code.");
  }
  const code = (body.code ?? "").trim().toUpperCase();
  if (!code) return fail("Enter a code.");

  // Claim it in one statement so the same code can't be redeemed twice concurrently.
  const claimed = (await sql`
    update redemption_codes
       set redeemed_by = ${account.id}, redeemed_at = now()
     where code = ${code} and redeemed_by is null
    returning grants, months
  `) as { grants: string; months: number }[];

  if (claimed.length === 0) {
    const exists = await sql`select 1 from redemption_codes where code = ${code}`;
    return exists.length > 0
      ? fail("That code has already been used.", 409)
      : fail("That code isn't recognised.", 404);
  }

  const months = claimed[0].months;
  const rows = (await sql`
    update accounts
       set tier = 'plus',
           plus_expires_at = greatest(coalesce(plus_expires_at, now()), now())
                             + make_interval(months => ${months})
     where id = ${account.id}
    returning tier, plus_expires_at
  `) as { tier: string; plus_expires_at: string }[];

  await ensureGrant(account.id, "plus");

  return json({
    tier: rows[0].tier,
    plusExpiresAt: rows[0].plus_expires_at,
    message: `Plus is on for ${months} month${months === 1 ? "" : "s"}.`,
  });
}
