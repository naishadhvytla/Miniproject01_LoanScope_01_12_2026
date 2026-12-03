"use client";

import { useRouter } from "next/navigation";
import { useRef, useState, type DragEvent, type FormEvent } from "react";
import { FileUp, LoaderCircle, LockKeyhole } from "lucide-react";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Field, fieldAria } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";

const MAX_BYTES = 10 * 1024 * 1024;

async function sniff(file: File): Promise<string | null> {
  const head = new Uint8Array(await file.slice(0, 1024).arrayBuffer());
  const text = new TextDecoder("latin1").decode(head).trimStart();
  return text.startsWith("%PDF-") ? "application/pdf" : null;
}

/** Best effort: some PDFs hide the marker inside compressed data, hence the checkbox too. */
async function isEncryptedPdf(file: File): Promise<boolean> {
  const text = new TextDecoder("latin1").decode(new Uint8Array(await file.arrayBuffer()));
  return /\/Encrypt\s/.test(text);
}

type Stage = "pick" | "uploading";

/**
 * Sends the PDF to the server, which checks it, reads it and saves the
 * results in one request (usually a few seconds), then opens the report.
 */
export function UploadForm() {
  const router = useRouter();
  const inputRef = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [mime, setMime] = useState<string | null>(null);
  const [needsPassword, setNeedsPassword] = useState(false);
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [stage, setStage] = useState<Stage>("pick");
  const [dragging, setDragging] = useState(false);

  async function choose(f: File | undefined) {
    setError(null);
    if (!f) return;
    if (f.size > MAX_BYTES) return setError("The file is larger than 10 MB.");
    const type = await sniff(f);
    if (!type) return setError("Upload the PDF you downloaded from the bureau. Photos and scans can't be read.");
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

    const form = new FormData();
    form.append("file", file);
    if (needsPassword) form.append("password", password);
    let res: Response;
    try {
      res = await fetch("/api/credit-reports", { method: "POST", body: form });
    } catch {
      setStage("pick");
      return setError("The upload failed. Check your connection and try again.");
    }
    const body = (await res.json().catch(() => ({}))) as { id?: string; error?: string; status?: string };
    setPassword(""); // never keep the password around
    if (!res.ok || !body.id) {
      setStage("pick");
      return setError(body.error ?? "Something went wrong. Please try again.");
    }
    router.push(`/credit-report/${body.id}`);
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
          accept="application/pdf,.pdf"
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
        {stage === "uploading" ? (
          <>
            <LoaderCircle className="animate-spin" aria-hidden="true" /> Reading your report…
          </>
        ) : (
          "Upload and analyse"
        )}
      </Button>
      <p className="text-xs text-muted-foreground">Your report is stored encrypted in private storage and is never shared with lenders.</p>
    </form>
  );
}
