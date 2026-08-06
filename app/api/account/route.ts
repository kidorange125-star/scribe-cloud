import { accountForRequest, CORS, fail, json } from "@/lib/auth";
import { balanceMicroUsd, ensureGrant, MODEL_LABEL } from "@/lib/credits";
import { sql, TIERS } from "@/lib/db";
import { r2Configured } from "@/lib/r2";

export async function OPTIONS() {
  return new Response(null, { status: 204, headers: CORS });
}

export async function GET(req: Request) {
  const account = await accountForRequest(req);
  if (!account) return fail("Not signed in.", 401);

  await ensureGrant(account.id, account.tier);

  const used = (await sql`
    select coalesce(sum(bytes), 0)::bigint as used
    from notes where account_id = ${account.id} and deleted = false
  `) as { used: string }[];

  const limits = TIERS[account.tier];

  return json({
    email: account.email,
    tier: account.tier,
    plusExpiresAt: account.plus_expires_at,
    storage: {
      usedBytes: Number(used[0]?.used ?? 0),
      limitBytes: limits.storageBytes,
    },
    credits: {
      remainingMicroUsd: await balanceMicroUsd(account.id),
      monthlyMicroUsd: limits.monthlyCreditMicroUsd,
    },
    hostedModel: MODEL_LABEL,
    syncAvailable: r2Configured(),
  });
}
