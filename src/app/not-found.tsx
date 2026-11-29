import type {Metadata} from "next";
import Link from "next/link";
import {ArrowUpLeft, BookOpen, Home} from "lucide-react";

export const metadata: Metadata = {
  title: "الصفحة غير موجودة | بوابة طلبة المرحلة الثالثة",
  robots: {index: false, follow: true},
};

export default function NotFound() {
  return <section className="panel not-found">
    <div className="panel-body">
      <div className="empty">
        <span className="not-found-code" aria-hidden="true">404</span>
        <h1>الصفحة غير موجودة</h1>
        <span>الرابط اللي فتحته غير صحيح أو انحذفت الصفحة. تگدر ترجع للرئيسية أو تتصفح المواد.</span>
        <div className="not-found-actions">
          <Link className="action-button" href="/"><Home size={17}/> الرئيسية</Link>
          <Link className="action-button secondary" href="/subjects"><BookOpen size={17}/> المواد <ArrowUpLeft size={15}/></Link>
        </div>
      </div>
    </div>
  </section>;
}
