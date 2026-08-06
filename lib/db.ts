import { neon } from "@neondatabase/serverless";

export const sql = neon(process.env.DATABASE_URL!);

export const BYTES = { free: 500 * 1024 * 1024, plus: 20 * 1024 * 1024 * 1024 };

export const TIERS = {
  free: { storageBytes: 500 * 1024 * 1024, monthlyCreditMicroUsd: 0 },
  plus: { storageBytes: 20 * 1024 * 1024 * 1024, monthlyCreditMicroUsd: 750_000 },
} as const;

export type Tier = keyof typeof TIERS;

export function currentPeriod(): string {
  const d = new Date();
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
}
