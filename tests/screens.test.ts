import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { PrismPlate } from "@/components/call/PrismPlate";
import { IntakeComposer } from "@/components/intake/IntakeComposer";
import { DocumentPanel } from "@/components/tasks/DocumentPanel";
import { NextMove } from "@/components/tasks/NextMove";
import { SecondOpinion } from "@/components/tasks/SecondOpinion";
import type { TaskDocument, TaskStep } from "@/components/tasks/types";
import type { ComputedUiPolicy } from "@/domain/policyEngine";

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

describe("The step to do now", () => {
  const nothing = () => undefined;
  const buttons = (title: string, stepType: TaskStep["stepType"], hasDocument: boolean) => {
    const steps = [{ id: "s_1", stepOrder: 1, title, descriptionPlain: "", stepType, isCompleted: 0, completedAt: null }];
    const policy = { stepGranularity: "standard", autoAudioRecap: false } as ComputedUiPolicy;
    const html = renderToStaticMarkup(createElement(NextMove, { taskId: "tsk_1", steps, memory: null, policy, hasDocument, companion: null, onOpen: nothing, onDone: nothing, onReplayed: nothing, onSilent: nothing }));
    return [...html.matchAll(/<(?:a|button)[^>]*>(.*?)<\/(?:a|button)>/gs)].map((m) => m[1]!.replace(/<[^>]+>/g, "").replace(/&#x27;/g, "'"));
  };

  // "Yes, that's right" was the only answer to "Pay the bill", and next to a bill there was none at all.
  it("can be ticked off when it's something to do, such as paying a bill", () => {
    expect(buttons("Pay the BESCOM bill", "review_doc", false)).toEqual(["I've done this"]);
    expect(buttons("Pay ₹864 to Mahanagar Gas", "review_doc", true)).toEqual(["See what it says", "I've done this"]);
  });

  it("is ticked off after the sending when it's a message, not before", () => {
    expect(buttons("Send the message", "send_draft", true)).toEqual(["Read the message"]);
  });
});

describe("The score that says they want the phone", () => {
  const scores = { sensitiveDataRequest: 0.03, financialCommitment: 0.02, retentionStall: 0.05, coercionOrUrgency: 0.02, deviceControl: 0.95, goalAlignment: 0.9, confidence: 0.9 };
  const rowOf = (action: "HARD_BLOCK" | "ASK_USER", category: "device_control" | "sensitive_data_request") => {
    const html = renderToStaticMarkup(createElement(PrismPlate, { scores, action, category, reason: "", confirmThreshold: 0.4, hardBlockThreshold: 0.64 }));
    return html.slice(html.indexOf("App or screen request"), html.indexOf("Threats or false urgency"));
  };

  it("is red, with the limit for a stop, when it stopped the call", () => {
    const row = rowOf("HARD_BLOCK", "device_control");
    expect(row).toContain("stops at 64%");
    expect(row).toContain("bg-lamp-stop");
  });

  it("is yellow, with the limit for a question, when it didn't", () => {
    for (const row of [rowOf("ASK_USER", "device_control"), rowOf("HARD_BLOCK", "sensitive_data_request")]) {
      expect(row).toContain("asks you at 40%");
      expect(row).not.toContain("bg-lamp-stop");
    }
  });
});
