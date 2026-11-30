import {NextRequest, NextResponse} from "next/server";
import {getPublicContent} from "@/lib/server/public";
import {validSection} from "@/lib/server/public-filters";
import {mapAuthoritativeContent, type PublicContentPayload} from "@/lib/public-map";
import {sectionCalendar} from "@/lib/calendar";
import {PORTAL_BASE_URL} from "@/lib/server/flags";

export const dynamic = "force-dynamic";

// Public .ics of a section's weekly lectures and published midterms, for
// download or calendar subscription (same data as /schedule and /exams).
export async function GET(req: NextRequest) {
  const params = new URL(req.url).searchParams;
  const section = validSection(params.get("section") || "A");
  // ?only=exams keeps the old midterms-only file; the default also has weekly lectures.
  const lectures = params.get("only") !== "exams";
  const {fromDatabase, content} = await getPublicContent("all", section);
  if (!fromDatabase) return NextResponse.json({error: "content unavailable"}, {status: 503});
  const body = sectionCalendar(mapAuthoritativeContent(content as PublicContentPayload), section, new Date(), PORTAL_BASE_URL, {lectures});
  return new NextResponse(body, {headers: {
    "Content-Type": "text/calendar; charset=utf-8",
    // inline: subscriptions (webcal://) read it directly; the download button names the file.
    "Content-Disposition": `inline; filename="dj3-${section}.ics"`,
    "Cache-Control": "public, max-age=0, s-maxage=900",
  }});
}
