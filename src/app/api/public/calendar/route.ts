import {NextRequest, NextResponse} from "next/server";
import {getPublicContent} from "@/lib/server/public";
import {validSection} from "@/lib/server/public-filters";
import {mapAuthoritativeContent, type PublicContentPayload} from "@/lib/public-map";
import {midtermCalendar} from "@/lib/calendar";
import {PORTAL_BASE_URL} from "@/lib/server/flags";

export const dynamic = "force-dynamic";

// Public .ics download of a section's published midterms (same data as /exams).
export async function GET(req: NextRequest) {
  const section = validSection(new URL(req.url).searchParams.get("section") || "A");
  const {fromDatabase, content} = await getPublicContent("all", section);
  if (!fromDatabase) return NextResponse.json({error: "content unavailable"}, {status: 503});
  const body = midtermCalendar(mapAuthoritativeContent(content as PublicContentPayload), section, new Date(), PORTAL_BASE_URL);
  return new NextResponse(body, {headers: {
    "Content-Type": "text/calendar; charset=utf-8",
    "Content-Disposition": `attachment; filename="dj3-midterms-${section}.ics"`,
    "Cache-Control": "no-store",
  }});
}
