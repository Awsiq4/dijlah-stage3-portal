"use client";

import Link from "next/link";
import {useEffect, useState} from "react";
import {ArrowUpLeft, FileText, Trash2} from "lucide-react";
import {Empty, PageHeading} from "@/components/UI";
import {formatBytes, listSavedLectures, offlineSavingSupported, removeSavedLecture, type SavedLecture} from "@/lib/offline-lectures";

const savedAt = new Intl.DateTimeFormat("ar-IQ", {timeZone: "Asia/Baghdad", day: "numeric", month: "long"});

export default function SavedLectures() {
  const [items, setItems] = useState<SavedLecture[] | null>(null);
  useEffect(() => {
    const load = () => setItems(listSavedLectures());
    load();
    window.addEventListener("dj3-saved-lectures", load);
    return () => window.removeEventListener("dj3-saved-lectures", load);
  }, []);

  const total = (items || []).reduce((sum, item) => sum + item.bytes, 0);
  return <>
    <PageHeading title="المحاضرات المحفوظة" description={items?.length ? `${items.length} ملف · ${formatBytes(total)} على هذا الجهاز` : "محاضرات تگدر تقراها بدون إنترنت على هذا الجهاز"}/>
    <section className="panel"><div className="panel-body">
      {items === null ? null : !offlineSavingSupported() ? <Empty title="المتصفح لا يدعم الحفظ" description="جرّب متصفحاً حديثاً مثل Chrome أو Safari."/>
        : !items.length ? <Empty title="ماكو محاضرات محفوظة" description="افتح أي محاضرة PDF واضغط «احفظ للقراءة بدون نت»."/>
        : <div className="stack">{items.map(item => <div className="list-row" key={item.id}>
          <FileText size={20} aria-hidden/>
          <Link className="grow" href={`/lectures/${encodeURIComponent(item.id)}`}>
            <strong>{item.title}</strong>
            <p className="subtle small">{formatBytes(item.bytes)} · حُفظت {savedAt.format(new Date(item.savedAt))}</p>
          </Link>
          <button type="button" className="icon-button" aria-label={`إزالة ${item.title}`} onClick={() => removeSavedLecture(item.id)}><Trash2 size={17}/></button>
          <ArrowUpLeft size={16} aria-hidden/>
        </div>)}</div>}
    </div></section>
  </>;
}
