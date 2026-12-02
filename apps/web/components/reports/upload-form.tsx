"use client";

import { useRouter } from "next/navigation";
import { useRef, useState, type DragEvent, type FormEvent } from "react";
import { CircleCheck, FileUp, LoaderCircle, LockKeyhole } from "lucide-react";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Field, fieldAria } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";
import { cn } from "@/lib/utils";
import { ReportStatusWatcher } from "./report-status-watcher";

const MAX_BYTES = 10 * 1024 * 1024;
const TYPES: Record<string, string> = { "application/pdf": "pdf", "image/jpeg": "jpg", "image/png": "png" };

async function sniff(file: File): Promise<string | null> {
  const head = new Uint8Array(await file.slice(0, 1024).arrayBuffer());
  const text = new TextDecoder("latin1").decode(head).trimStart();
  if (text.startsWith("%PDF-")) return "application/pdf";
  if (head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff) return "image/jpeg";
  if (head[0] === 0x89 && head[1] === 0x50 && head[2] === 0x4e && head[3] === 0x47) return "image/png";
  return null;
}

/** Best effort: some PDFs hide the marker inside compressed data, hence the checkbox too. */
async function isEncryptedPdf(file: File): Promise<boolean> {
  const text = new TextDecoder("latin1").decode(new Uint8Array(await file.arrayBuffer()));
  return /\/Encrypt\s/.test(text);
}

type Stage = "pick" | "uploading" | "processing";

/**
 * Upload goes straight from the browser to private Supabase Storage (the
 * user can only write into their own folder), then the server checks the
 * file and starts the analysis.
 */
export function UploadForm({ userId }: { userId: string }) {
  const router = useRouter();
  const inputRef = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [mime, setMime] = useState<string | null>(null);
  const [needsPassword, setNeedsPassword] = useState(false);
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [stage, setStage] = useState<Stage>("pick");
  const [reportId, setReportId] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);

  async function choose(f: File | undefined) {
    setError(null);
    if (!f) return;
    if (f.size > MAX_BYTES) return setError("The file is larger than 10 MB.");
    const type = await sniff(f);
    if (!type) return setError("Upload the PDF from the bureau, or a clear JPG/PNG photo of it.");
    setFile(f);
    setMime(type);
    setNeedsPassword(type === "application/pdf" && (await isEncryptedPdf(f)));
  }

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    if (!file || !mime) return setError("Choose your credit report first.");
    if (needsPassword && !password) return setError("Enter the PDF password.");
    setError(null);
    setStage("uploading");

    const id = crypto.randomUUID();
    const path = `${userId}/${id}.${TYPES[mime]}`;
    const supabase = createSupabaseBrowserClient();
    const { error: uploadError } = await supabase.storage.from("credit-reports").upload(path, file, { contentType: mime, upsert: false });
    if (uploadError) {
      setStage("pick");
      const reason = uploadError.message?.toLowerCase() ?? "";
      if (reason.includes("bucket not found")) return setError("Report storage is not set up on the server yet. Please tell the site owner (storage bucket missing).");
      if (reason.includes("row-level security") || reason.includes("unauthorized")) return setError("You're not allowed to upload here. Sign out and back in, then try again.");
      if (reason.includes("exceeded") || reason.includes("too large") || reason.includes("payload")) return setError("The file is too large. The limit is 10 MB.");
      return setError(`The upload failed (${uploadError.message}). Check your connection and try again.`);
    }

    const res = await fetch("/api/credit-reports", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ storagePath: path, password: needsPassword ? password : undefined }),
    });
    const body = (await res.json().catch(() => ({}))) as { id?: string; error?: string; status?: string };
    setPassword(""); // never keep the password around
    if (!res.ok || !body.id) {
      setStage("pick");
      return setError(body.error ?? "Something went wrong. Please try again.");
    }
    if (body.error === "ml_unavailable") {
      router.push(`/credit-report/${body.id}`);
      return;
    }
    setReportId(body.id);
    setStage("processing");
  }

  if (stage === "processing" && reportId) {
    return (
      <div className="grid gap-4 rounded-xl border border-line bg-rail p-6" aria-live="polite">
        <ReportStatusWatcher reportId={reportId} onFinal={() => router.push(`/credit-report/${reportId}`)} />
        <p className="flex items-center gap-3 font-medium">
          <LoaderCircle className="size-5 animate-spin text-accent" aria-hidden="true" />
          Analysing your report…
        </p>
        <ol className="grid gap-2 text-sm text-muted-foreground">
          <li className="flex items-center gap-2"><CircleCheck className="size-4 text-success" aria-hidden="true" /> Uploaded securely</li>
          <li>Reading accounts, payments and enquiries</li>
          <li>Checking it matches your profile</li>
          <li>Working out what affects your score</li>
        </ol>
        <p className="text-xs text-muted-foreground">This usually takes under a minute. If the service has been idle it can take up to 30 seconds to start.</p>
      </div>
    );
  }

  return (
    <form onSubmit={onSubmit} className="grid gap-5" noValidate>
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={(e: DragEvent) => {
          e.preventDefault();
          setDragging(false);
          void choose(e.dataTransfer.files[0]);
        }}
        className={cn(
          "grid place-items-center gap-3 rounded-xl border-2 border-dashed p-8 text-center transition-colors",
          dragging ? "border-teal bg-teal-soft" : "border-line-strong bg-rail",
        )}
      >
        <FileUp className="size-8 text-accent" aria-hidden="true" />
        {file ? (
          <p className="font-medium break-all">{file.name}</p>
        ) : (
          <p className="font-medium">Drop your credit report here</p>
        )}
        <p className="text-sm text-muted-foreground">PDF from CIBIL, Experian, Equifax or CRIF. Up to 10 MB.</p>
        <Button type="button" variant="secondary" size="sm" onClick={() => inputRef.current?.click()}>
          {file ? "Choose a different file" : "Choose file"}
        </Button>
        <input
          ref={inputRef}
          type="file"
          accept="application/pdf,image/jpeg,image/png,.pdf,.jpg,.jpeg,.png"
          className="sr-only"
          aria-label="Credit report file"
          onChange={(e) => void choose(e.target.files?.[0])}
        />
      </div>

      <label className="flex items-center gap-2 text-sm">
        <input
          type="checkbox"
          checked={needsPassword}
          onChange={(e) => setNeedsPassword(e.target.checked)}
          className="size-4 accent-[var(--brand-teal)]"
        />
        This PDF has a password
      </label>
      {needsPassword && (
        <Field
          id="pdf-password"
          label={<span className="inline-flex items-center gap-1.5"><LockKeyhole className="size-4" aria-hidden="true" /> PDF password</span>}
          hint="CIBIL reports usually use your date of birth as DDMMYYYY. We use it once to open the file and never store it."
        >
          <Input {...fieldAria("pdf-password", undefined, true)} type="password" autoComplete="off" value={password} onChange={(e) => setPassword(e.target.value)} />
        </Field>
      )}

      {error && <Alert tone="error">{error}</Alert>}

      <Button type="submit" size="lg" disabled={!file || stage === "uploading"}>
        {stage === "uploading" ? "Uploading…" : "Upload and analyse"}
      </Button>
      <p className="text-xs text-muted-foreground">Your report is stored encrypted in private storage and is never shared with lenders.</p>
    </form>
  );
}
