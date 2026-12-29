import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { AppHeader } from "@/components/AppHeader";
import { CompanionBar } from "@/components/tasks/DoItWithMe";
import { NextMove } from "@/components/tasks/NextMove";
import type { TaskStep } from "@/components/tasks/types";
import { button } from "@/components/ui/button";
import type { ComputedUiPolicy } from "@/domain/policyEngine";
import type { CompanionState } from "@/lib/companion";

/** What somebody reads before they open the microphone, and which buttons they have while KalNahi is with them. */

const nothing = () => undefined;
const text = (html: string) => html.replace(/<[^>]+>/g, " ").replace(/&#x27;/g, "'").replace(/\s+/g, " ").trim();
const buttons = (html: string) => [...html.matchAll(/<button[^>]*>(.*?)<\/button>/gs)].map((m) => text(m[1]!));

describe("Before the line opens", () => {
  const card = (companion: { demo: boolean } | null) => {
    const steps: TaskStep[] = [{ id: "s_1", stepOrder: 1, title: "Send the message", descriptionPlain: "", stepType: "send_draft", isCompleted: 0, completedAt: null }];
    const policy = { stepGranularity: "standard", autoAudioRecap: false } as ComputedUiPolicy;
    return renderToStaticMarkup(
      createElement(NextMove, { taskId: "tsk_1", steps, memory: null, policy, hasDocument: false, companion: companion && { ...companion, onStart: nothing }, onOpen: nothing, onDone: nothing, onReplayed: nothing, onSilent: nothing })
    );
  };

  // Sarvam keeps the recording, and erasing everything in KalNahi doesn't reach it. So people know it before, not after.
  it("says that the talk is recorded and kept, and not to say a code", () => {
    const html = card({ demo: false });
    expect(buttons(html)).toEqual(["Read the message", "Do it with me"]);
    expect(text(html)).toMatch(/Sarvam records it and keeps the recording/);
    expect(text(html)).toMatch(/never say an OTP or PIN/);
    expect(text(html)).toMatch(/up to 3 minutes/);
  });

  it("doesn't promise a voice that listens in the demo", () => {
    const html = card({ demo: true });
    expect(buttons(html)).toContain("Do it with me");
    expect(text(html)).toMatch(/In the demo you answer with buttons/);
    expect(text(html)).not.toMatch(/record/);
  });

  it("isn't there for a step that KalNahi can't help with", () => {
    expect(buttons(card(null))).toEqual(["Read the message"]);
    expect(text(card(null))).not.toMatch(/record/);
  });
});

describe("While KalNahi is with them", () => {
  const LIVE: CompanionState = { line: "live", said: "Kya main use kholun?", heard: null, talking: false, note: null, opened: false, waits: false, outcome: null };
  const bar = (state: Partial<CompanionState> = {}, props: { opens?: "message" | "bill"; toSend?: boolean } = {}) =>
    renderToStaticMarkup(
      createElement(CompanionBar, { state: { ...LIVE, ...state }, title: "Send the message to Swiggy", opens: "message", toSend: true, companion: { open: nothing, done: async () => {}, undo: async () => {}, later: async () => {}, stop: nothing }, ...props })
    );
  /** The one that stands out. */
  const main = (html: string) => [...html.matchAll(/<button([^>]*)>(.*?)<\/button>/gs)].filter((m) => m[1]!.includes(`class="${button("onStop", "lg")}"`)).map((m) => text(m[2]!));

  it("offers what comes next: open it, then say that it's sent", () => {
    expect(buttons(bar())).toEqual(["Hang up", "Open the message", "Not today"]);
    expect(buttons(bar({ opened: true }))).toEqual(["Hang up", "I've sent it", "Not today"]);
    expect(main(bar())).toEqual(["Open the message"]);
    expect(main(bar({ opened: true }))).toEqual(["I've sent it"]);
  });

  it("only asks whether a sample or a paper was read", () => {
    expect(buttons(bar({ opened: true }, { toSend: false }))).toContain("I've read it");
    expect(buttons(bar({}, { opens: "bill", toSend: false }))).toContain("Open the bill");
  });

  it("shows the words of both", () => {
    const words = text(bar({ heard: "Haan, kholiye.", said: "Screen par dekhiye." }));
    expect(words).toContain("“Haan, kholiye.”");
    expect(words).toContain("Screen par dekhiye.");
  });

  it("puts tomorrow first once they said no twice", () => {
    expect(main(bar({ waits: true }))).toEqual(["Not today"]);
    expect(main(bar({ waits: true, opened: true }))).toEqual(["Not today"]);
    expect(buttons(bar({ waits: true }))).toContain("Open the message");
  });

  it("says what to do while the browser asks about the microphone", () => {
    const html = bar({ line: "opening", said: null });
    expect(text(html)).toMatch(/If your browser asks for the microphone, allow it/);
    expect(buttons(html)).toEqual(["Close"]);
  });

  it("says why there is no voice, and keeps the buttons", () => {
    const html = bar({ line: "buttons", note: "KalNahi can't use your microphone, so answer with the buttons." });
    expect(text(html)).toContain("KalNahi can't use your microphone, so answer with the buttons.");
    expect(buttons(html)).toEqual(["Close", "Open the message", "Not today"]);
  });

  it("crosses the step out, and lets them take it back", () => {
    const html = bar({ outcome: "done", opened: true, said: "Bahut badhiya!" });
    expect(html).toMatch(/data-on="true"[^>]*><span>Send the message to Swiggy/);
    expect(buttons(html)).toEqual(["Hang up", "Undo"]);
    expect(buttons(bar({ outcome: "done", line: "buttons" }))).toEqual(["Close", "Undo"]);
  });

  it("tells people who can't see the bar what has changed", () => {
    expect(text(bar())).toContain("On the line. You can talk to KalNahi.");
    expect(text(bar({ outcome: "done" }))).toContain("Done: Send the message to Swiggy");
    expect(text(bar({ outcome: "done" }))).not.toContain("You can talk to KalNahi.");
  });

  // The wave is only for a voice that can be heard. While they read, the line lies still.
  it("waves while KalNahi talks", () => {
    expect(bar({ talking: true })).toContain('data-live="true"');
    expect(bar()).toContain('data-live="false"');
  });
});

describe("Erasing everything", () => {
  const dialog = (mockMode: boolean | null) => text(renderToStaticMarkup(createElement(AppHeader, { mockMode })).match(/<dialog.*<\/dialog>/s)![0]);

  it("doesn't pretend to reach Sarvam's recordings", () => {
    expect(dialog(false)).toContain("If you used “Do it with me”, Sarvam still has its own recording. KalNahi can't erase that.");
  });

  it("doesn't mention recordings in the demo, which has none", () => {
    expect(dialog(true)).not.toMatch(/recording/);
    expect(dialog(null)).not.toMatch(/recording/);
  });
});
