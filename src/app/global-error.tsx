"use client";

// Last-resort page when the root layout itself fails. It replaces the whole
// document, so it cannot rely on the portal shell or global stylesheet.
export default function GlobalError({reset}: {error: Error & {digest?: string}; reset: () => void}) {
  return <html lang="ar" dir="rtl">
    <body style={{margin: 0, minHeight: "100vh", display: "grid", placeItems: "center", fontFamily: "Tahoma, Arial, sans-serif", background: "#f3f6fa", color: "#16283f"}}>
      <main style={{textAlign: "center", padding: 24, maxWidth: 420}}>
        <h1 style={{fontSize: "1.3rem"}}>تعذّر تحميل البوابة</h1>
        <p style={{lineHeight: 1.9, color: "#5d7085"}}>صار خطأ غير متوقع. حاول مرة ثانية بعد لحظات.</p>
        <button type="button" onClick={reset} style={{font: "inherit", fontWeight: 700, padding: "10px 20px", border: 0, borderRadius: 12, background: "#0d9dc0", color: "#fff", cursor: "pointer"}}>إعادة المحاولة</button>
      </main>
    </body>
  </html>;
}
