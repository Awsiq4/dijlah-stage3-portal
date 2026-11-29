"use client";

import Link from "next/link";
import {useRouter, useSearchParams} from "next/navigation";
import {Suspense, useEffect, useMemo, useState} from "react";
import {ArrowUpLeft, Search as SearchIcon} from "lucide-react";
import {Empty, PageHeading} from "@/components/UI";
import {usePortal} from "@/lib/storage";
import {KIND_LABELS, searchPortal, type SearchKind} from "@/lib/search";

function SearchContent() {
  const {data, section} = usePortal();
  const router = useRouter();
  const initial = useSearchParams().get("q") || "";
  const [query, setQuery] = useState(initial);
  useEffect(() => setQuery(initial), [initial]);

  // Keep the query in the URL so results can be shared and survive reloads.
  useEffect(() => {
    const timer = setTimeout(() => {
      if (query !== initial) router.replace(query ? `/search?q=${encodeURIComponent(query)}` : "/search", {scroll: false});
    }, 300);
    return () => clearTimeout(timer);
  }, [query, initial, router]);

  const results = useMemo(() => searchPortal(data, section, query), [data, section, query]);
  const groups = useMemo(() => {
    const map = new Map<SearchKind, typeof results>();
    for (const result of results) map.set(result.kind, [...(map.get(result.kind) || []), result]);
    return [...map.entries()];
  }, [results]);

  return <>
    <PageHeading title="بحث في البوابة" description={`المواد والمحاضرات والامتحانات والتبليغات · الشعبة ${section}`}/>
    <form className="search-box" role="search" onSubmit={event => event.preventDefault()}>
      <SearchIcon size={19} aria-hidden/>
      <input type="search" value={query} onChange={event => setQuery(event.target.value)} placeholder="مثلاً: ميكانيك الكم، محاضرة 3، امتحان المد…" aria-label="كلمات البحث" autoFocus enterKeyHint="search"/>
    </form>
    {!query.trim() ? <Empty title="اكتب كلمة للبحث" description="البحث يشمل أسماء المواد والتدريسيين، المحاضرات والملخصات، أسئلة السنوات السابقة، الامتحانات، الواجبات والتبليغات."/>
      : !results.length ? <Empty title="ماكو نتائج" description="جرّب كلمة ثانية أو اسم المادة."/>
      : <div className="stack">
        <p className="subtle small" role="status">{results.length} نتيجة</p>
        {groups.map(([kind, items]) => <section className="panel" key={kind}>
          <div className="panel-heading"><h2>{KIND_LABELS[kind]}</h2></div>
          <div className="panel-body">{items.map(item => <Link className="list-row" key={kind + item.id} href={item.href}>
            <div className="grow"><strong>{item.title}</strong>{item.detail && <p className="subtle small">{item.detail}</p>}</div>
            <ArrowUpLeft size={16} aria-hidden/>
          </Link>)}</div>
        </section>)}
      </div>}
  </>;
}

export default function SearchPage() {
  return <Suspense fallback={<PageHeading title="بحث في البوابة"/>}><SearchContent/></Suspense>;
}
