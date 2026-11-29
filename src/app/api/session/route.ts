import {NextRequest, NextResponse} from "next/server";
import {requireAdmin, SESSION_COOKIE} from "@/lib/server/auth";

export const dynamic = "force-dynamic";

const NO_STORE = {"Cache-Control": "private, no-store"};

// Public probe used by the site shell to decide whether to show the admin link.
// Unlike /api/admin/me it answers 200 for visitors, so ordinary page views do not
// log a 401, and it exposes only the role and status needed for that decision.
export async function GET(req: NextRequest) {
  if (!req.cookies.get(SESSION_COOKIE)?.value) {
    return NextResponse.json({authenticated: false}, {headers: NO_STORE});
  }
  const admin = await requireAdmin(req).catch(() => null);
  if (!admin) return NextResponse.json({authenticated: false}, {headers: NO_STORE});
  return NextResponse.json(
    {authenticated: true, role: admin.role, status: admin.status || "active"},
    {headers: NO_STORE},
  );
}
