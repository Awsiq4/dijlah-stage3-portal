import {statSync} from "node:fs";
import {join} from "node:path";
import Link from "next/link";
import PdfViewer from "@/components/PdfViewer";
import {Empty, PageHeading} from "@/components/UI";

const fileName = "جدول الامتحانات النهائية.pdf";
const filePath = "/exam-schedules/finals-2026-2027.pdf";

export default function OriginalFinalSchedule() {
  const hasOriginal = statSync(join(process.cwd(), "public", filePath), {throwIfNoEntry: false})?.isFile();

  return <>
    <Link className="back-link" href="/exams?tab=finals">العودة إلى جدول الامتحانات النهائية</Link>
    <PageHeading title="الجدول الأصلي للامتحانات النهائية" description="الفصل الأول · الدور الأول · السنة الدراسية ٢٠٢٦–٢٠٢٧"/>
    <div className="panel">
      <div className="panel-body">
        {hasOriginal ? <PdfViewer src={filePath} fileName={fileName}/> :
          <Empty title="ملف الجدول الأصلي غير متاح حاليًا" description="يمكنك مراجعة المواعيد المنشورة في جدول الامتحانات النهائية."/>}
      </div>
    </div>
  </>;
}
