import { neon } from "@neondatabase/serverless";
import { readFileSync } from "node:fs";

// Read DATABASE_URL out of .env.local without pulling in a dotenv dependency.
if (!process.env.DATABASE_URL) {
  for (const line of readFileSync(new URL("../.env.local", import.meta.url), "utf8").split("\n")) {
    const m = line.match(/^DATABASE_URL="?([^"\n]+)"?$/);
    if (m) process.env.DATABASE_URL = m[1];
  }
}

const sql = neon(process.env.DATABASE_URL);

const statements = [
  `create extension if not exists pgcrypto`,

  `create table if not exists accounts (
     id uuid primary key default gen_random_uuid(),
     email text unique not null,
     password_hash text not null,
     tier text not null default 'free',
     plus_expires_at timestamptz,
     created_at timestamptz not null default now()
   )`,

  `create table if not exists sessions (
     token_digest text primary key,
     account_id uuid not null references accounts(id) on delete cascade,
     created_at timestamptz not null default now()
   )`,

  `create table if not exists redemption_codes (
     code text primary key,
     grants text not null default 'plus',
     months int not null default 1,
     redeemed_by uuid references accounts(id) on delete set null,
     redeemed_at timestamptz,
     created_at timestamptz not null default now()
   )`,

  `create table if not exists notes (
     id uuid primary key,
     account_id uuid not null references accounts(id) on delete cascade,
     title text not null default 'untitled',
     bytes int not null default 0,
     r2_key text not null,
     updated_at timestamptz not null default now(),
     device_id text,
     deleted boolean not null default false
   )`,
  `create index if not exists notes_account_idx on notes(account_id, updated_at desc)`,

  `create table if not exists credit_ledger (
     id bigserial primary key,
     account_id uuid not null references accounts(id) on delete cascade,
     period text not null,
     micro_usd bigint not null,
     kind text not null,
     ref text,
     created_at timestamptz not null default now()
   )`,
  `drop index if exists credit_ledger_ref_idx`,
  // Exactly one grant row per account per period. Reserve/reconcile rows deliberately
  // share a ref, so the constraint has to be scoped to grants only.
  `create unique index if not exists credit_grant_idx
     on credit_ledger (account_id, period) where kind = 'grant'`,
  `create index if not exists credit_period_idx on credit_ledger (account_id, period)`,
];

for (const s of statements) {
  await sql.query(s);
  console.log("ok:", s.trim().split("\n")[0].slice(0, 70));
}
console.log("\nmigration complete");
