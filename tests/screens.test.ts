import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { IntakeComposer } from "@/components/intake/IntakeComposer";
import { DocumentPanel } from "@/components/tasks/DocumentPanel";
import { SecondOpinion } from "@/components/tasks/SecondOpinion";
import type { TaskDocument } from "@/components/tasks/types";

/** What people read on the screen, where the words themselves matter. */

describe("How sure KalNahi is", () => {
  const bill = {
    docType: "bill",
    fileNameSanitized: "apollo.pdf",
    extractedJson: '{ "Total to pay": "₹18,450" }',
    plainSummary: "A hospital bill for ₹18,450.",
    redFlagsJson: '["One pack is billed twice, ₹2,200 too much"]',
    ocrConfidence: 0.92,
  } as TaskDocument;

  // The number came from the language model, which never saw the paper. Nothing measured it.
  it("doesn't put a number on a bill that nothing has measured", () => {
    const html = renderToStaticMarkup(createElement(DocumentPanel, { doc: bill }));
    expect(html).toContain("₹18,450");
    expect(html).toContain("Read from apollo.pdf. The file itself wasn&#x27;t kept.");
    expect(html).not.toMatch(/\d+% sure/);
  });

  it("still says so when a paper was hard to read", () => {
    const html = renderToStaticMarkup(createElement(DocumentPanel, { doc: { ...bill, ocrConfidence: 0.4 } }));
    expect(html).toContain("Some of this was hard to read.");
  });

  it("doesn't repeat the number that a second model gives itself", () => {
    const audit = { modelUsed: "gemma4 (Token Factory)", verdict: "agree" as const, confidenceScore: 0.89, summary: "It agrees.", additionalFlags: [], recommendedAction: "Ask for a corrected bill." };
    const state = { answer: { audit, mockMode: false }, asking: false, error: null, ask: async () => undefined };
    const html = renderToStaticMarkup(createElement(SecondOpinion, { state, subject: "bill", heading: "h3" }));
    expect(html).toContain("gemma4 (Token Factory)");
    expect(html).not.toMatch(/\d+% sure/);
  });
});

describe("The note box", () => {
  const box = (paused: string | null) =>
    renderToStaticMarkup(createElement(IntakeComposer, { language: "en", onLanguageChange: () => undefined, mockMode: false, paused, onCreated: async () => undefined }));
  const startButton = (html: string) => html.match(/<button[^>]*type="submit"[^>]*>/)?.[0];

  it("says that new notes are paused before anybody types one", () => {
    const html = box("KalNahi has read all the new notes it can for today. Try again tomorrow.");
    expect(html).toContain("Try again tomorrow.");
    expect(startButton(html)).toMatch(/ disabled=""/);
  });

  it("is open for notes otherwise", () => {
    const html = box(null);
    expect(html).not.toContain("tomorrow");
    expect(startButton(html)).not.toMatch(/ disabled=""/);
  });
});
