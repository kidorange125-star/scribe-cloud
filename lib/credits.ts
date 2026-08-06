import { currentPeriod, sql, TIERS } from "./db";

/** Prices are per token, mirrored from OpenRouter's model list. */
export const MODEL = "qwen/qwen3.7-plus";
export const MODEL_LABEL = "Scribe v1";
export const PRICE = { prompt: 0.00000032, completion: 0.00000128 };

/** A hosted request can never run away; BYOK users are not subject to this. */
export const MAX_OUTPUT_TOKENS = 1200;

const toMicro = (usd: number) => Math.ceil(usd * 1_000_000);

/** Rough but deliberately generous, so the reservation over-covers rather than under. */
export function estimateMicroUsd(promptChars: number, maxTokens: number): number {
  const promptTokens = Math.ceil(promptChars / 3.5);
  return toMicro(promptTokens * PRICE.prompt + maxTokens * PRICE.completion);
}

export function actualMicroUsd(promptTokens: number, completionTokens: number): number {
  return toMicro(promptTokens * PRICE.prompt + completionTokens * PRICE.completion);
}

/** Idempotent: the monthly allowance is written once per account per period. */
export async function ensureGrant(accountId: string, tier: "free" | "plus") {
  const amount = TIERS[tier].monthlyCreditMicroUsd;
  if (amount <= 0) return;
  await sql`
    insert into credit_ledger (account_id, period, micro_usd, kind, ref)
    values (${accountId}, ${currentPeriod()}, ${amount}, 'grant', ${"grant:" + currentPeriod()})
    on conflict (account_id, period) where kind = 'grant' do nothing
  `;
}

export async function balanceMicroUsd(accountId: string): Promise<number> {
  const rows = (await sql`
    select coalesce(sum(micro_usd), 0)::bigint as balance
    from credit_ledger
    where account_id = ${accountId} and period = ${currentPeriod()}
  `) as { balance: string }[];
  return Number(rows[0]?.balance ?? 0);
}

export async function reserve(accountId: string, micro: number, ref: string) {
  await sql`
    insert into credit_ledger (account_id, period, micro_usd, kind, ref)
    values (${accountId}, ${currentPeriod()}, ${-micro}, 'reserve', ${ref})
  `;
}

/** Give back the difference between what we held and what the call actually cost. */
export async function reconcile(accountId: string, reserved: number, actual: number, ref: string) {
  const delta = reserved - actual;
  if (delta === 0) return;
  await sql`
    insert into credit_ledger (account_id, period, micro_usd, kind, ref)
    values (${accountId}, ${currentPeriod()}, ${delta}, 'reconcile', ${ref})
  `;
}

export async function refund(accountId: string, micro: number, ref: string) {
  await sql`
    insert into credit_ledger (account_id, period, micro_usd, kind, ref)
    values (${accountId}, ${currentPeriod()}, ${micro}, 'refund', ${ref})
  `;
}
