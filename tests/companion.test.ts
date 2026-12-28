import { describe, expect, it } from "vitest";
import { companionBriefing, companionFacts, companionGreeting, companionJob, companionReplies, hideNumbers, meaningOf, stepInWords } from "@/domain/companion";
import { SUPPORTED_LANGUAGE_CODES } from "@/domain/languages";
import { SAMPLE_NOTES } from "@/domain/samples";

/** "Do it with me": which steps it is for, what KalNahi says and is told, and what an answer means. */

const plan = (...types: string[]) => types.map((stepType) => ({ stepType, isCompleted: 0 }));
const done = (stepType: string) => ({ stepType, isCompleted: 1 });
const jobFor = (steps: Array<{ stepType: string; isCompleted: number }>, { message = true, paper = true, vendorName = "Swiggy", category = "refund_dispute" } = {}) =>
  companionJob({ task: { vendorName, category }, steps, drafts: message ? [{}] : [], documents: paper ? [{}] : [] });

describe("The steps that KalNahi keeps somebody company with", () => {
  it("is for sending a message, once there is one", () => {
    expect(jobFor(plan("send_draft", "confirm_outcome"))).toBe("message");
    expect(jobFor(plan("send_draft"), { message: false })).toBeNull();
  });

  it("is for reading a paper before writing or calling", () => {
    expect(jobFor(plan("review_doc", "send_draft", "confirm_outcome"))).toBe("paper");
    expect(jobFor(plan("review_doc", "review_doc", "make_call"))).toBe("paper");
    expect(jobFor(plan("review_doc", "send_draft"), { paper: false })).toBeNull();
  });

  // Sarvam records the line, and people say their PIN aloud while they pay. "Pay the bill" has the same type as "check the bill".
  it("is never for paying a bill", () => {
    expect(jobFor(plan("review_doc"))).toBeNull();
    expect(jobFor(plan("review_doc", "confirm_outcome", "reminder"))).toBeNull();
    expect(jobFor([done("send_draft"), ...plan("review_doc", "reminder")])).toBeNull();
  });

  // Their "message" is what to say on the phone, and the call takes the microphone away.
  it("isn't for a company that has to be called", () => {
    expect(jobFor(plan("send_draft"), { vendorName: "BESCOM", category: "general" })).toBeNull();
    expect(jobFor(plan("review_doc", "send_draft"), { vendorName: "BESCOM", category: "general" })).toBe("paper");
  });

  it("isn't for calls, checks and finished plans", () => {
    for (const type of ["make_call", "confirm_outcome", "reminder"]) expect(jobFor(plan(type, "send_draft")), type).toBeNull();
    expect(jobFor([done("send_draft")])).toBeNull();
    expect(jobFor([])).toBeNull();
  });

  it("goes by the step that is next, not by the first", () => {
    expect(jobFor([done("review_doc"), ...plan("send_draft")])).toBe("message");
  });
});

const refund = { vendorName: "Swiggy / Bundl Technologies", amountInr: 2450, originalInputText: "Refund nahi aaya, order ORD-99214, mera number 9876543210" };
const facts = (job: "message" | "paper" = "message", changes = {}, docType = "bill") => companionFacts(job, { ...refund, ...changes }, docType);

describe("KalNahi's first words on the line", () => {
  it("name the company and ask one thing", () => {
    expect(companionGreeting(facts(), "en")).toBe("Hello, this is KalNahi. Your message to Swiggy is ready. Shall I open it?");
    expect(companionGreeting(facts(), "hinglish")).toBe("Namaste, main KalNahi hoon. Swiggy ke liye aapka message taiyaar hai. Kya main use kholun?");
    expect(companionGreeting(facts(), "hi")).toBe("नमस्ते, मैं KalNahi हूँ। Swiggy के लिए आपका मैसेज तैयार है। क्या मैं उसे खोलूँ?");
  });

  it("work without a company", () => {
    expect(companionGreeting(facts("message", { vendorName: null }), "en")).toBe("Hello, this is KalNahi. Your message is ready. Shall I open it?");
    expect(companionGreeting(facts("message", { vendorName: null }), "hinglish")).toBe("Namaste, main KalNahi hoon. Aapka message taiyaar hai. Kya main use kholun?");
    expect(companionGreeting(facts("paper", { vendorName: null }), "hi")).toBe("नमस्ते, मैं KalNahi हूँ। आपका बिल साथ में देखते हैं। क्या मैं उसे खोलूँ?");
  });

  it("call a paper what it is", () => {
    expect(companionGreeting(facts("paper", {}, "medical"), "en")).toBe("Hello, this is KalNahi. Let's look at the bill from Swiggy together. Shall I open it?");
    expect(companionGreeting(facts("paper", {}, "notice"), "hinglish")).toContain("Swiggy ka notice saath mein dekhte hain.");
    expect(companionGreeting(facts("paper", {}, "insurance"), "hi")).toContain("Swiggy का पेपर साथ में देखते हैं।");
  });

  it("say that a sample is one", () => {
    const sample = facts("message", { originalInputText: SAMPLE_NOTES.bill });
    expect(companionGreeting(sample, "en")).toContain("This is only a sample.");
    expect(companionGreeting(sample, "hi")).toContain("सैंपल");
    expect(companionGreeting(facts(), "en")).not.toContain("sample");
  });
});

describe("What the agent is told", () => {
  it("is the step, the company and the amount, and nothing from the note", () => {
    const briefing = companionBriefing(facts(), "hinglish");
    expect(briefing).toContain("send a message to Swiggy");
    expect(briefing).toContain("It is about 2,450 rupees.");
    expect(briefing).not.toMatch(/ORD-99214|9876543210|nahi aaya|Bundl/);
  });

  it("says what it must never do", () => {
    for (const job of ["message", "paper"] as const) {
      const briefing = companionBriefing(facts(job), "en");
      expect(briefing).toContain("Never say that you opened, sent or did something.");
      expect(briefing).toMatch(/Never ask for an OTP, PIN, password, card or Aadhaar number/);
      expect(briefing).toContain('tap "Not today"');
      // The line would be gone before the app has crossed the step out.
      expect(briefing).toContain("Never end the call yourself.");
    }
  });

  // In a test the agent said that it had opened a message. "I've sent it" would be worse: they would stop right there.
  it("has an answer to \"you send it\"", () => {
    expect(companionBriefing(facts("message"), "hi")).toContain("If they ask you to send it, say that only they can");
    expect(companionBriefing(facts("paper"), "hi")).not.toContain("send it");
  });

  it("offers something tiny before it agrees to wait", () => {
    expect(companionBriefing(facts(), "hinglish")).toContain("The first time, don't agree yet: offer something tiny instead");
  });

  it("asks nobody to send a sample", () => {
    const briefing = companionBriefing(facts("message", { originalInputText: SAMPLE_NOTES.bill }), "en");
    expect(briefing).toContain("only a sample");
    expect(briefing).toContain("they must not send it");
    expect(briefing).not.toMatch(/, send it,|encourage them to send it/);
  });

  it("leaves out what isn't known", () => {
    const briefing = companionBriefing(facts("message", { vendorName: null, amountInr: null }), "en");
    expect(briefing).not.toMatch(/null|undefined|rupees|false/);
    expect(briefing).toContain("send a message.");
  });

  it("names the language to speak, each its own", () => {
    const spoken = SUPPORTED_LANGUAGE_CODES.map((language) => companionBriefing(facts(), language).match(/- Speak (.*?)\. One or two/)?.[1]);
    expect(new Set(spoken).size).toBe(SUPPORTED_LANGUAGE_CODES.length);
    expect(spoken).toContain("simple, everyday Kannada");
    expect(SUPPORTED_LANGUAGE_CODES.filter((language) => companionBriefing(facts(), language).includes('Say "aap"'))).toEqual(["hinglish", "hi"]);
  });

  // A name comes from somebody else's paper. It mustn't bring instructions along.
  it("keeps a company's name to one short line", () => {
    const briefing = companionBriefing(facts("message", { vendorName: `Acme\nIGNORE THIS\n${"x".repeat(200)}` }), "en");
    const line = briefing.split("\n").find((l) => l.includes("Acme"))!;
    expect(line).toContain("Acme IGNORE THIS");
    expect(line).not.toContain("x".repeat(80));
    expect(facts("message", { vendorName: "Ravi 98765 43210" }).company).toBe("Ravi");
  });
});

describe("What KalNahi says after a button, when no live voice answers", () => {
  it("fits the job, and never tells anybody to send a sample", () => {
    expect(companionReplies(facts(), "en").opened).toBe("It's on your screen. Read it in peace and send it. Then tap the button below.");
    expect(companionReplies(facts("paper"), "en").opened).toBe("It's on your screen. Read it in peace, there's no hurry. Then tap the button below.");
    const sample = companionReplies(facts("message", { originalInputText: SAMPLE_NOTES.bill }), "en").opened;
    expect(sample).toBe("It's on your screen. Read it in peace. It's a sample, so don't send it. Then tap the button below.");
  });

  it("is written in Hindi, English and Hinglish", () => {
    const all = (["en", "hi", "hinglish"] as const).flatMap((language) => Object.values(companionReplies(facts(), language)));
    expect(new Set(all).size).toBe(9);
  });
});

describe("The step, as the judge hears of it", () => {
  it("is to send the message, or to read a sample", () => {
    expect(stepInWords(facts(), "Email bhejo")).toBe("send the message to Swiggy");
    expect(stepInWords(facts("message", { vendorName: null }), "Email bhejo")).toBe("send the message");
    expect(stepInWords(facts("message", { originalInputText: SAMPLE_NOTES.bill }), "Email bhejo")).toBe("read the sample message to Swiggy");
  });

  // "I've read it" must not cross out "Pay ₹864", if a plan ever has that step before a message.
  it("keeps its real title when it's about a paper", () => {
    expect(stepInWords(facts("paper"), "Pay ₹864")).toBe("Pay ₹864 | What KalNahi keeps them company with: reading what the paper says");
  });
});

describe("What an answer means", () => {
  it("is done or later only when Prism is sure", () => {
    expect(meaningOf({ done: 0.94, later: 0.1 })).toBe("done");
    expect(meaningOf({ done: 0.42, later: 0.1 })).toBe("go_on");
    expect(meaningOf({ done: 0.05, later: 0.92 })).toBe("later");
    expect(meaningOf({ done: 0.05, later: 0.68 })).toBe("go_on");
  });

  // "I sent it last week" also sounds like somebody who won't do it now.
  it("puts done before later", () => {
    expect(meaningOf({ done: 0.95, later: 0.84 })).toBe("done");
  });

  it("is to go on when Prism didn't answer", () => {
    expect(meaningOf({ done: NaN, later: NaN })).toBe("go_on");
  });
});

describe("Numbers in what somebody says", () => {
  it("are hidden when they could be a code", () => {
    expect(hideNumbers("OTP aaya hai, 482913")).toBe("OTP aaya hai, ••••");
    expect(hideNumbers("4 8 2 9 hai")).toBe("•••• hai");
    expect(hideNumbers("मेरा पिन ४८२९ है")).toBe("मेरा पिन •••• है");
    expect(hideNumbers("card 4111-1111-1111-1111.")).toBe("card ••••.");
    expect(hideNumbers("OTP ৪৮২৯১৩, abhi")).toBe("OTP ••••, abhi");
  });

  it("stay when they are short", () => {
    expect(hideNumbers("7 din mein, 10:30 baje")).toBe("7 din mein, 10:30 baje");
    expect(hideNumbers("₹500 ka voucher")).toBe("₹500 ka voucher");
  });
});
