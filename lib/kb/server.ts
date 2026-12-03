import "server-only";
import { createHash } from "node:crypto";
import { transaction } from "@/lib/db";
import { indexDocument } from "./chunk";

/** Index a document from the admin portal (or a product edit). */
export async function indexKbDocument(doc: Parameters<typeof indexDocument>[1]) {
  const hash = createHash("sha256").update(`${doc.title ?? ""}\n${doc.markdown}`).digest("hex").slice(0, 16);
  return transaction((tx) => indexDocument(tx, doc, hash));
}
