import { NextResponse, type NextRequest } from "next/server";
import { writeAudit } from "@/lib/audit";
import { buildAgreementPdf } from "@/lib/applications/agreement";
import { getMyProfile } from "@/lib/auth/session";
import { sqlOne } from "@/lib/db";

export const runtime = "nodejs";

/** A watermarked SAMPLE loan agreement + Key Fact Statement for an approved loan (owner or staff). */
export async function GET(_request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const me = await getMyProfile();
  if (!me) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  if (!/^[0-9a-f-]{36}$/.test(id)) return NextResponse.json({ error: "Not found." }, { status: 404 });
  const staff = me.role === "loan_officer" || me.role === "admin";
  const row = await sqlOne<{
    user_id: string; reference_no: string; status: string; amount: string; rate: string; tenure_months: number; emi: string; processing_fee: string;
    apr: string | null; first_emi_date: string | null; decided_at: string | null; created_at: string; purpose: string | null;
    product_name: string; rules: { rate_type?: "fixed" | "floating" }; full_name: string | null;
  }>(
    `select a.user_id, a.reference_no, a.status, a.amount, a.rate, a.tenure_months, a.emi, a.processing_fee, a.apr,
            a.first_emi_date::text as first_emi_date, a.decided_at, a.created_at, a.purpose,
            p.name as product_name, p.rules, pr.full_name
       from public.loan_applications a
       join public.loan_products p on p.id = a.product_id
       join public.profiles pr on pr.id = a.user_id
      where a.id = $1 and ($2::boolean or a.user_id = $3)`,
    [id, staff, me.id],
  );
  if (!row) return NextResponse.json({ error: "Not found." }, { status: 404 });
  if (!["approved", "disbursed", "active", "closed"].includes(row.status)) {
    return NextResponse.json({ error: "The agreement is available once the loan is approved." }, { status: 409 });
  }
  const pdf = await buildAgreementPdf({
    referenceNo: row.reference_no,
    borrowerName: row.full_name ?? "",
    productName: row.product_name,
    amount: Number(row.amount),
    rate: Number(row.rate),
    rateType: row.rules?.rate_type === "floating" ? "floating" : "fixed",
    tenureMonths: row.tenure_months,
    emi: Number(row.emi),
    processingFee: Number(row.processing_fee),
    apr: row.apr === null ? null : Number(row.apr),
    firstEmiDate: row.first_emi_date,
    approvedOn: String(row.decided_at ?? row.created_at),
    purpose: row.purpose ? row.purpose.split(":")[0]! : null,
  });
  await writeAudit({ actorId: me.id, action: "application.agreement_downloaded", entity: "loan_application", entityId: id });
  return new NextResponse(Buffer.from(pdf), {
    headers: {
      "content-type": "application/pdf",
      "content-disposition": `attachment; filename="sample-agreement-${row.reference_no}.pdf"`,
      "cache-control": "private, no-store",
    },
  });
}
