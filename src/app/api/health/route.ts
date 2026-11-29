import {NextResponse} from "next/server";
import {telegramServiceEnabled, botConfigured, dbConfigured} from "@/lib/server/flags";
import {qOne} from "@/lib/server/db";

export const dynamic = "force-dynamic";

// Read-only schema probe: reports whether the Phase-2 RBAC migration is applied
// (never returns data, only booleans). Safe to call publicly.
async function migrationApplied(): Promise<boolean> {
  if (!dbConfigured()) return false;
  try {
    const col = await qOne<{exists: boolean}>(
      `SELECT EXISTS(SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='portal_lectures' AND column_name='sections') AS exists`
    );
    const inv = await qOne<{exists: boolean}>(
      `SELECT EXISTS(SELECT 1 FROM information_schema.tables WHERE table_schema='public' AND table_name='portal_invitations') AS exists`
    );
    const links = await qOne<{exists: boolean}>(
      `SELECT EXISTS(SELECT 1 FROM information_schema.tables WHERE table_schema='public' AND table_name='portal_telegram_links') AS exists`
    );
    return Boolean(col?.exists && inv?.exists && links?.exists);
  } catch {
    return false;
  }
}

// Runs a real round-trip so "databaseConnected" reflects reachability, not just
// whether DATABASE_URL is set.
async function databaseReachable(): Promise<boolean> {
  if (!dbConfigured()) return false;
  try {
    const row = await qOne<{ok: number}>("SELECT 1 AS ok");
    return row?.ok === 1;
  } catch {
    return false;
  }
}

export async function GET() {
  const [databaseConnected, migrations] = await Promise.all([databaseReachable(), migrationApplied()]);
  return NextResponse.json({
    status: databaseConnected ? "ok" : "degraded",
    service: "dijlah-stage3-portal",
    databaseConfigured: dbConfigured(),
    databaseConnected,
    migrationApplied: migrations,
    telegramBotConfigured: botConfigured(),
    telegramServiceEnabled: telegramServiceEnabled(),
    adminAuthConfigured: Boolean(process.env.SESSION_SECRET) && dbConfigured(),
    ragConnected: false,
  });
}
