import {NextRequest, NextResponse} from "next/server";
import {removeSubscription, saveSubscription, validSubscription, webPushConfig} from "@/lib/server/web-push";
import {dbConfigured} from "@/lib/server/flags";

export const dynamic = "force-dynamic";

// Same-site only: the request must come from the portal's own pages.
function sameSite(req: NextRequest): boolean {
  const origin = req.headers.get("origin");
  const host = req.headers.get("x-forwarded-host") || req.headers.get("host");
  try { return Boolean(origin && host) && new URL(origin!).host === host; } catch { return false; }
}

export async function POST(req: NextRequest) {
  // Reject foreign origins and malformed input before touching anything else.
  if (!sameSite(req)) return NextResponse.json({error: "forbidden"}, {status: 403});
  const body = await req.json().catch(() => null) as {subscription?: unknown; section?: unknown} | null;
  const sub = validSubscription(body?.subscription);
  if (!sub || !["A", "B", "C", "F"].includes(String(body?.section))) return NextResponse.json({error: "invalid subscription"}, {status: 400});
  if (!webPushConfig() || !dbConfigured()) return NextResponse.json({error: "disabled"}, {status: 503});
  await saveSubscription(sub, String(body!.section));
  return NextResponse.json({ok: true});
}

export async function DELETE(req: NextRequest) {
  if (!sameSite(req)) return NextResponse.json({error: "forbidden"}, {status: 403});
  const body = await req.json().catch(() => null) as {endpoint?: unknown} | null;
  if (typeof body?.endpoint !== "string" || body.endpoint.length > 1000) return NextResponse.json({error: "invalid"}, {status: 400});
  if (!dbConfigured()) return NextResponse.json({error: "disabled"}, {status: 503});
  await removeSubscription(body.endpoint);
  return NextResponse.json({ok: true});
}
