import {NextResponse} from "next/server";
import {webPushConfig} from "@/lib/server/web-push";

export const dynamic = "force-dynamic";

// Public: tells the page whether browser notifications are available and the
// VAPID public key needed to subscribe.
export async function GET() {
  const config = webPushConfig();
  return NextResponse.json(config ? {enabled: true, publicKey: config.publicKey} : {enabled: false}, {headers: {"Cache-Control": "no-store"}});
}
