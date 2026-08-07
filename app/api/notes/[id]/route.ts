import { accountForRequest, CORS, fail, json } from "@/lib/auth";
import { sql, TIERS } from "@/lib/db";
import { deleteNote, getNote, noteKey, putNote, r2Configured } from "@/lib/r2";

export async function OPTIONS() {
  return new Response(null, { status: 204, headers: CORS });
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type Row = { r2_key: string; title: string; bytes: number; updated_at_ms: string; deleted: boolean };

async function load(accountId: string, id: string): Promise<Row | undefined> {
  const rows = (await sql`
    select r2_key, title, bytes, deleted, extract(epoch from updated_at) * 1000 as updated_at_ms
    from notes where account_id = ${accountId} and id = ${id} limit 1
  `) as Row[];
  return rows[0];
}

export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const account = await accountForRequest(req);
  if (!account) return fail("Not signed in.", 401);
  if (!r2Configured()) return fail("Sync storage isn't configured on the server.", 503);

  const { id } = await ctx.params;
  if (!UUID.test(id)) return fail("That note id isn't valid.");

  const row = await load(account.id, id);
  if (!row || row.deleted) return fail("No such note.", 404);

  return json({
    id,
    title: row.title,
    text: await getNote(row.r2_key),
    updatedAt: Math.round(Number(row.updated_at_ms)),
  });
}

/**
 * Last writer wins, but only against the version the client says it saw. If the
 * server moved on since then this returns 409 with the server's copy and the client
 * keeps both — nothing is ever silently merged or overwritten.
 */
export async function PUT(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const account = await accountForRequest(req);
  if (!account) return fail("Not signed in.", 401);
  if (!r2Configured()) return fail("Sync storage isn't configured on the server.", 503);

  const { id } = await ctx.params;
  if (!UUID.test(id)) return fail("That note id isn't valid.");

  let body: { title?: string; text?: string; baseUpdatedAt?: number; deviceId?: string };
  try {
    body = await req.json();
  } catch {
    return fail("Send JSON.");
  }
  const text = body.text ?? "";
  const title = (body.title ?? "untitled").slice(0, 200);
  const bytes = Buffer.byteLength(text, "utf8");

  // `id` is the primary key, so an upsert keyed on it alone would reach across
  // accounts. Refuse anything this account does not own, before touching a row.
  const owner = (await sql`select account_id from notes where id = ${id}`) as {
    account_id: string;
  }[];
  if (owner[0] && owner[0].account_id !== account.id) {
    return json(
      {
        error: "That note id belongs to another account.",
        code: "not_yours",
      },
      409
    );
  }

  const existing = await load(account.id, id);

  if (existing && !existing.deleted) {
    const serverAt = Math.round(Number(existing.updated_at_ms));
    const base = body.baseUpdatedAt ?? 0;
    if (serverAt > base) {
      return json(
        {
          conflict: true,
          server: {
            id,
            title: existing.title,
            text: await getNote(existing.r2_key),
            updatedAt: serverAt,
          },
        },
        409
      );
    }
  }

  const usedRows = (await sql`
    select coalesce(sum(bytes), 0)::bigint as used
    from notes where account_id = ${account.id} and deleted = false and id <> ${id}
  `) as { used: string }[];
  const projected = Number(usedRows[0]?.used ?? 0) + bytes;
  const limit = TIERS[account.tier].storageBytes;
  if (projected > limit) {
    return json(
      {
        error:
          account.tier === "free"
            ? "That would go past the 500 MB free limit. Plus raises it to 20 GB."
            : "That would go past the 20 GB limit.",
        usedBytes: projected,
        limitBytes: limit,
      },
      413
    );
  }

  const key = noteKey(account.id, id);
  await putNote(key, text);

  await sql`
    insert into notes (id, account_id, title, bytes, r2_key, device_id, deleted, updated_at)
    values (${id}, ${account.id}, ${title}, ${bytes}, ${key}, ${body.deviceId ?? null}, false, now())
    on conflict (id) do update
      set title = excluded.title, bytes = excluded.bytes, r2_key = excluded.r2_key,
          device_id = excluded.device_id, deleted = false, updated_at = now()
      where notes.account_id = excluded.account_id
  `;

  const saved = await load(account.id, id);
  if (!saved) {
    return fail("That note could not be saved.", 500);
  }
  return json({ id, updatedAt: Math.round(Number(saved.updated_at_ms)), bytes });
}

export async function DELETE(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const account = await accountForRequest(req);
  if (!account) return fail("Not signed in.", 401);

  const { id } = await ctx.params;
  if (!UUID.test(id)) return fail("That note id isn't valid.");

  const row = await load(account.id, id);
  if (row) {
    // Tombstone the row so other devices learn about the deletion, but free the bytes.
    try {
      await deleteNote(row.r2_key);
    } catch {
      /* the row still gets tombstoned even if the object is already gone */
    }
    await sql`
      update notes set deleted = true, bytes = 0, updated_at = now()
      where account_id = ${account.id} and id = ${id}
    `;
  }
  return json({ id, deleted: true });
}
