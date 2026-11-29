import {NextRequest, NextResponse} from "next/server";
import {runAndRecordMorningDigest} from "@/lib/server/morning-digest";
import {dbConfigured, timingSafeEqual, WORKER_SECRET} from "@/lib/server/flags";

export const dynamic = "force-dynamic";

// Morning digest, called daily at 04:00 UTC (07:00 Baghdad) by Vercel Cron (vercel.json), which sends
// "Authorization: Bearer $CRON_SECRET". The worker secret is also accepted for
// a manual run. Without a configured secret the route refuses every call.
function authorized(req: NextRequest): boolean {
  const cronSecret = process.env.CRON_SECRET || "";
  const bearer = (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
  if (cronSecret && timingSafeEqual(bearer, cronSecret)) return true;
  const worker = req.headers.get("x-worker-secret") || "";
  return Boolean(WORKER_SECRET) && timingSafeEqual(worker, WORKER_SECRET);
}

export async function GET(req: NextRequest) {
  if (!authorized(req)) return NextResponse.json({error: "forbidden"}, {status: 403});
  if (!dbConfigured()) return NextResponse.json({error: "database not configured"}, {status: 503});
  const result = await runAndRecordMorningDigest();
  return result.ok ? NextResponse.json({ok: true, ...result.run}) : NextResponse.json(result, {status: 500});
}
