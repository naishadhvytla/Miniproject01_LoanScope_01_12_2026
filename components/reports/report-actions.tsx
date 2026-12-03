"use client";

import Link from "next/link";
import { useState, useTransition } from "react";
import { FileDown, Trash2 } from "lucide-react";
import { deleteReport } from "@/app/(account)/credit-report/actions";
import { Button, buttonVariants } from "@/components/ui/button";

export function ReportActions({ reportId, canDownload }: { reportId: string; canDownload: boolean }) {
  const [confirming, setConfirming] = useState(false);
  const [pending, startTransition] = useTransition();
  return (
    <div className="flex flex-wrap items-center gap-2 print:hidden">
      {canDownload && (
        <Link href={`/credit-report/${reportId}/summary`} className={buttonVariants({ variant: "secondary", size: "sm" })}>
          <FileDown aria-hidden="true" />
          Download summary (PDF)
        </Link>
      )}
      {confirming ? (
        <>
          <Button size="sm" className="bg-danger hover:bg-danger/90" disabled={pending} onClick={() => startTransition(async () => void (await deleteReport(reportId)))}>
            {pending ? "Deleting…" : "Delete report and its analysis"}
          </Button>
          <Button size="sm" variant="ghost" onClick={() => setConfirming(false)}>Keep it</Button>
        </>
      ) : (
        <Button size="sm" variant="ghost" onClick={() => setConfirming(true)}>
          <Trash2 aria-hidden="true" />
          Delete report
        </Button>
      )}
    </div>
  );
}

export function PrintButton() {
  return (
    <Button onClick={() => window.print()} className="print:hidden">
      <FileDown aria-hidden="true" />
      Save as PDF or print
    </Button>
  );
}
