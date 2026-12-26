import type { ParsedDocumentResult } from "./types";

/** What a task keeps of a document, next to the person's own note. */
export const documentLine = (doc: ParsedDocumentResult) => `${doc.vendorName ?? ""} ${doc.plainSummary}`.trim();

/** The note without that line: only what the person typed or said. */
export const ownWords = (text: string, doc?: ParsedDocumentResult | null) => (doc ? text.replace(documentLine(doc), "") : text).trim();
