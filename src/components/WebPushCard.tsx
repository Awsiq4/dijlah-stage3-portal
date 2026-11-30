"use client";

import {useEffect, useState} from "react";
import {BellRing, BellOff} from "lucide-react";
import {usePortal} from "@/lib/storage";

type State = "loading" | "unavailable" | "needs-install" | "denied" | "off" | "on" | "busy";

const urlBase64ToBytes = (base64: string) => {
  const padded = (base64 + "=".repeat((4 - base64.length % 4) % 4)).replace(/-/g, "+").replace(/_/g, "/");
  return Uint8Array.from(atob(padded), c => c.charCodeAt(0));
};

// Browser notifications for students who do not use the Telegram bot. On
// iPhone they work only once the portal is added to the home screen.
export default function WebPushCard() {
  const {section} = usePortal();
  const [state, setState] = useState<State>("loading");
  const [error, setError] = useState("");
  const [publicKey, setPublicKey] = useState("");

  useEffect(() => {
    let active = true;
    (async () => {
      const supported = "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
      const ios = /iphone|ipad|ipod/i.test(navigator.userAgent);
      const standalone = window.matchMedia("(display-mode: standalone)").matches || (navigator as Navigator & {standalone?: boolean}).standalone === true;
      const config = await fetch("/api/push", {cache: "no-store"}).then(r => r.json()).catch(() => ({enabled: false}));
      if (!active) return;
      if (!config.enabled) { setState("unavailable"); return; }
      setPublicKey(config.publicKey);
      if (!supported) { setState(ios && !standalone ? "needs-install" : "unavailable"); return; }
      if (Notification.permission === "denied") { setState("denied"); return; }
      const registration = await navigator.serviceWorker.getRegistration();
      const existing = await registration?.pushManager.getSubscription();
      if (active) setState(existing ? "on" : "off");
    })().catch(() => active && setState("unavailable"));
    return () => { active = false; };
  }, []);

  if (state === "loading" || state === "unavailable") return null;

  const enable = async () => {
    setError(""); setState("busy");
    try {
      const permission = await Notification.requestPermission();
      if (permission !== "granted") { setState(permission === "denied" ? "denied" : "off"); return; }
      const registration = await navigator.serviceWorker.ready;
      const subscription = await registration.pushManager.subscribe({userVisibleOnly: true, applicationServerKey: urlBase64ToBytes(publicKey)});
      const res = await fetch("/api/push/subscribe", {method: "POST", headers: {"content-type": "application/json"}, body: JSON.stringify({subscription: subscription.toJSON(), section})});
      if (!res.ok) throw new Error("subscribe failed");
      setState("on");
    } catch { setError("ما گدرنا نفعّل الإشعارات. حاول مرة ثانية."); setState("off"); }
  };
  const disable = async () => {
    setError(""); setState("busy");
    try {
      const subscription = await (await navigator.serviceWorker.ready).pushManager.getSubscription();
      if (subscription) {
        await fetch("/api/push/subscribe", {method: "DELETE", headers: {"content-type": "application/json"}, body: JSON.stringify({endpoint: subscription.endpoint})});
        await subscription.unsubscribe();
      }
      setState("off");
    } catch { setError("ما گدرنا نوقف الإشعارات. حاول مرة ثانية."); setState("on"); }
  };

  return <div className="list-row web-push-card" data-state={state}>
    <div className="round-icon">{state === "on" ? <BellRing size={19}/> : <BellOff size={19}/>}</div>
    <div className="grow">
      <strong>إشعارات المتصفح</strong>
      <p className="subtle small">{state === "on" ? `مفعّلة لشعبة ${section}: محاضرات، تبليغات، امتحانات وتذكير قبل كل امتحان.`
        : state === "needs-install" ? "بالآيفون: أضف البوابة للشاشة الرئيسية من زر المشاركة، وافتحها من هناك حتى تگدر تفعّل الإشعارات."
        : state === "denied" ? "الإشعارات محظورة لهذا الموقع. فعّلها من إعدادات المتصفح وارجع هنا."
        : "تنبيه على هذا الجهاز بكل جديد، بدون تليجرام."}</p>
      {error && <p className="small" role="alert">{error}</p>}
    </div>
    {state === "on" ? <button type="button" className="action-button secondary" onClick={disable}>إيقاف</button>
      : state === "off" || state === "busy" ? <button type="button" className="action-button" onClick={enable} disabled={state === "busy"}>{state === "busy" ? "لحظة…" : "تفعيل"}</button>
      : null}
  </div>;
}
