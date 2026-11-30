import "./globals.css";
import type {Metadata, Viewport} from "next";
import {Cairo} from "next/font/google";
import Script from "next/script";
import {PortalProvider} from "@/lib/storage";
import AppShell from "@/components/AppShell";
import {PortalInstallation} from "@/components/PortalInstallation";
import TelegramMiniApp from "@/components/TelegramMiniApp";
// Self-hosted at build time: no request to Google Fonts from students' browsers.
const cairo=Cairo({subsets:["arabic","latin"],display:"swap",variable:"--font-cairo"});
export const metadata:Metadata={
 metadataBase:new URL("https://dj3.top"),
 title:"بوابة طلبة المرحلة الثالثة | هندسة الليزر والإلكترونيات البصرية",
 description:"مبادرة طلابية مستقلة لمساعدة طلبة المرحلة الثالثة في متابعة المحاضرات والجدول والتبليغات والواجبات.",
 openGraph:{
  type:"website",locale:"ar_IQ",siteName:"بوابة طلبة المرحلة الثالثة",
  title:"بوابة طلبة المرحلة الثالثة – جامعة دجلة",
  description:"المحاضرات والجداول والتبليغات والواجبات في مكان واحد.",
  url:"https://dj3.top",
  images:[{url:"/images/og-image.jpg",width:1200,height:630,alt:"بوابة طلبة المرحلة الثالثة — هندسة الليزر والإلكترونيات البصرية، جامعة دجلة"}],
 },
 twitter:{card:"summary_large_image",images:["/images/og-image.jpg"]},
 // "./" resolves against each route, so every page points at its own URL on dj3.top.
 alternates:{canonical:"./"},
 appleWebApp:{title:"بوابة المرحلة الثالثة"},
};
export const viewport:Viewport={width:"device-width",initialScale:1};
export default function RootLayout({children}:{children:React.ReactNode}){
 const themeInit=`(function(){try{var t=localStorage.getItem("dijlah-stage3-theme");var d=t?t==="dark":window.matchMedia("(prefers-color-scheme: dark)").matches;document.documentElement.dataset.theme=d?"dark":"light";}catch(e){document.documentElement.dataset.theme="light";}})();`;
 return <html lang="ar" dir="rtl" className={cairo.variable} suppressHydrationWarning><body><Script id="theme-init" strategy="beforeInteractive" dangerouslySetInnerHTML={{__html:themeInit}}/><TelegramMiniApp/><PortalInstallation><PortalProvider><AppShell>{children}</AppShell></PortalProvider></PortalInstallation></body></html>;
}
