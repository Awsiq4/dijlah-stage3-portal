"use client";

import {useEffect, useState} from "react";
import {CheckCircle2, CloudDownload, Trash2} from "lucide-react";
import {formatBytes, isLectureSaved, listSavedLectures, offlineSavingSupported, removeSavedLecture, saveLecture} from "@/lib/offline-lectures";

type State = "unknown" | "idle" | "saving" | "saved" | "error";

export default function SaveOfflineButton({lecture}: {lecture: {id: string; title: string; subjectId: string; url: string}}) {
  const [state, setState] = useState<State>("unknown");
  const [size, setSize] = useState(0);

  useEffect(() => {
    if (!offlineSavingSupported()) return;
    let active = true;
    isLectureSaved(lecture.url).then(saved => {
      if (!active) return;
      setState(saved ? "saved" : "idle");
      setSize(listSavedLectures().find(item => item.id === lecture.id)?.bytes || 0);
    }).catch(() => active && setState("idle"));
    return () => { active = false; };
  }, [lecture.id, lecture.url]);

  if (state === "unknown") return null;
  const save = async () => {
    setState("saving");
    try { setSize((await saveLecture(lecture)).bytes); setState("saved"); }
    catch { setState("error"); }
  };
  const remove = async () => { await removeSavedLecture(lecture.id); setState("idle"); };

  return <div className="save-offline" role="status">
    {state === "saved" ? <>
      <span className="save-offline-done"><CheckCircle2 size={17} aria-hidden/> محفوظة للقراءة بدون نت{size ? ` · ${formatBytes(size)}` : ""}</span>
      <button type="button" className="action-button secondary" onClick={remove}><Trash2 size={15}/> إزالة</button>
    </> : <>
      <button type="button" className="action-button secondary" onClick={save} disabled={state === "saving"}>
        <CloudDownload size={16}/> {state === "saving" ? "جارٍ الحفظ…" : "احفظ للقراءة بدون نت"}
      </button>
      {state === "error" && <span className="subtle small">تعذّر الحفظ. تأكد من الاتصال وحاول مرة ثانية.</span>}
    </>}
  </div>;
}
