"use client";

import {useEffect} from "react";

type TelegramWindow = Window & {TelegramWebviewProxy?: {postEvent: (type: string, data: string) => void}};

// When the portal is opened as a Telegram Mini App, tell Telegram it is ready
// (hides the loading placeholder) and ask for the full-height view. This uses
// Telegram's documented event bridge directly, so no third-party script is
// loaded; outside Telegram it does nothing.
export default function TelegramMiniApp() {
  useEffect(() => {
    const w = window as TelegramWindow;
    const launchedFromTelegram = /tgWebAppData|tgWebAppPlatform/.test(window.location.hash) || Boolean(w.TelegramWebviewProxy);
    if (!launchedFromTelegram) return;
    const post = (eventType: string) => {
      if (w.TelegramWebviewProxy) w.TelegramWebviewProxy.postEvent(eventType, "{}");
      else if (window.parent !== window) window.parent.postMessage(JSON.stringify({eventType, eventData: {}}), "https://web.telegram.org");
    };
    try {
      post("web_app_ready");
      post("web_app_expand");
      document.documentElement.dataset.telegram = "1";
    } catch { /* not inside Telegram after all */ }
  }, []);
  return null;
}
