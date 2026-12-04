import { NextResponse } from "next/server";
import { staffFromRequest } from "@/lib/admin/server";
import { listModels } from "@/lib/ai/models";

/** Admin: reload the model list from the provider. */
export async function POST() {
  const staff = await staffFromRequest({ adminOnly: true });
  if (staff instanceof NextResponse) return staff;
  const { models, error } = await listModels({ refresh: true });
  return NextResponse.json({ count: models.length, error }, { status: error && models.length === 0 ? 502 : 200 });
}
