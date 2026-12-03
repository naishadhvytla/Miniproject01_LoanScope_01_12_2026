import { revalidatePath } from "next/cache";
import { NextResponse, type NextRequest } from "next/server";
import { adminErrorResponse, productUpdateSchema, staffFromRequest, updateProduct } from "@/lib/admin/server";
import { writeAudit } from "@/lib/audit";

/** Admin: edit a product's description, eligibility rules and visibility. */
export async function PATCH(request: NextRequest, { params }: { params: Promise<{ slug: string }> }) {
  const staff = await staffFromRequest({ adminOnly: true });
  if (staff instanceof NextResponse) return staff;
  const { slug } = await params;
  if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(slug)) return NextResponse.json({ error: "Not found." }, { status: 404 });
  try {
    const input = productUpdateSchema.parse(await request.json().catch(() => ({})));
    const { category } = await updateProduct(slug, input);
    await writeAudit({ actorId: staff.id, action: "loan_product.updated", entity: "loan_product", entityId: slug, diff: { active: input.active, fields: ["description", "rules", "active"] } });
    revalidatePath("/", "layout");
    revalidatePath(`/loans/${category}/${slug}`);
    return NextResponse.json({ ok: true });
  } catch (err) {
    return adminErrorResponse(err, "product_update");
  }
}
