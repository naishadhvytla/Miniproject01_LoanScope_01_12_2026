"use client";

import { MessageCircle, X } from "lucide-react";
import dynamic from "next/dynamic";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { ASK_EVENT, type AskDetail } from "./ask";

// The chat only loads when the widget is first opened.
const AssistantChat = dynamic(() => import("./chat").then((m) => m.AssistantChat), { ssr: false });

/** Floating "Ask LoanScope" button on every page (PRD §11), except the full assistant page and the admin area. */
export function AssistantWidget() {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const [opened, setOpened] = useState(false);
  const [ask, setAsk] = useState<AskDetail | null>(null);

  // "Ask the AI about this" buttons elsewhere on the page open the widget with a question.
  useEffect(() => {
    const onAsk = (e: Event) => {
      setAsk((e as CustomEvent<AskDetail>).detail);
      setOpened(true);
      setOpen(true);
    };
    window.addEventListener(ASK_EVENT, onAsk);
    return () => window.removeEventListener(ASK_EVENT, onAsk);
  }, []);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  if (pathname.startsWith("/assistant") || pathname.startsWith("/admin") || pathname.endsWith("/summary")) return null;

  return (
    <div className="print:hidden">
      {opened && (
        <div
          role="dialog"
          aria-label="LoanScope Assistant"
          hidden={!open}
          className="fixed inset-x-2 bottom-20 z-50 h-[min(36rem,calc(100dvh-7rem))] shadow-2xl sm:left-auto sm:right-5 sm:w-[25rem]"
        >
          <AssistantChat compact ask={ask} />
        </div>
      )}
      <button
        type="button"
        onClick={() => {
          setOpen((v) => !v);
          setOpened(true);
        }}
        aria-expanded={open}
        aria-label={open ? "Close the assistant" : "Ask the LoanScope Assistant"}
        className="fixed bottom-4 right-4 z-50 inline-flex h-12 items-center gap-2 rounded-full bg-primary px-4 font-medium text-primary-foreground shadow-lg hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent sm:right-5"
      >
        {open ? <X className="size-5" aria-hidden="true" /> : <MessageCircle className="size-5" aria-hidden="true" />}
        <span className={open ? "sr-only" : "hidden sm:inline"}>Ask LoanScope</span>
      </button>
    </div>
  );
}
