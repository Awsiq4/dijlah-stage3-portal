"use client";

import {useEffect} from "react";
import Link from "next/link";
import {Home, RotateCcw} from "lucide-react";

// Shown inside the portal shell when a page throws while rendering.
export default function PageError({error, reset}: {error: Error & {digest?: string}; reset: () => void}) {
  useEffect(() => {
    console.error("Portal page error", error.digest || error.message);
  }, [error]);

  return <section className="panel not-found" role="alert">
    <div className="panel-body">
      <div className="empty">
        <h1>صار خطأ بعرض الصفحة</h1>
        <span>حاول مرة ثانية. إذا تكرر الخطأ، ارجع للرئيسية أو راسلنا من صفحة الدعم.</span>
        <div className="not-found-actions">
          <button type="button" className="action-button" onClick={reset}><RotateCcw size={17}/> إعادة المحاولة</button>
          <Link className="action-button secondary" href="/"><Home size={17}/> الرئيسية</Link>
        </div>
      </div>
    </div>
  </section>;
}
