import { accountForRequest, CORS, fail, json } from "@/lib/auth";
import { sql, TIERS } from "@/lib/db";
import { r2Configured } from "@/lib/r2";

export async function OPTIONS() {
  return new Response(null, { status: 204, headers: CORS });
}

/** The manifest a client diffs against. Bodies are fetched per note, not in bulk. */
export async function GET(req: Request) {
  const account = await accountForRequest(req);
  if (!account) return fail("Not signed in.", 401);
  if (!r2Configured()) return fail("Sync storage isn't configured on the server.", 503);

  const rows = await sql`
    select id, title, bytes, deleted,
           extract(epoch from updated_at) * 1000 as updated_at_ms
    from notes where account_id = ${account.id}
    order by updated_at desc
  `;

  const used = (await sql`
    select coalesce(sum(bytes), 0)::bigint as used
    from notes where account_id = ${account.id} and deleted = false
  `) as { used: string }[];

  return json({
    notes: rows.map((r) => ({
      id: r.id,
      title: r.title,
      bytes: r.bytes,
      deleted: r.deleted,
      updatedAt: Math.round(Number(r.updated_at_ms)),
    })),
    storage: {
      usedBytes: Number(used[0]?.used ?? 0),
      limitBytes: TIERS[account.tier].storageBytes,
    },
  });
}
