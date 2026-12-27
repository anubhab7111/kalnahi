import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createLiveSarvamAdapters } from "@/services/sarvam/live";

/** What the live adapters ask the models, checked without the network. Each case comes from a real live answer that was wrong. */
describe("Live prompts", () => {
  let sent: Array<{ role: string; content: string }> = [];

  beforeEach(() => {
    vi.stubEnv("SARVAM_API_KEY", "test-key");
    vi.stubGlobal("fetch", async (_url: string, init: RequestInit) => {
      sent = (JSON.parse(String(init.body)) as { messages: typeof sent }).messages;
      const content = '{ "verdict": "agree", "confidenceScore": 0.9, "summary": "ok", "additionalFlags": [], "recommendedAction": "ok", "outcomeSummary": "ok" }';
      return new Response(JSON.stringify({ choices: [{ message: { content } }] }), { status: 200 });
    });
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it("asks for a second opinion on KalNahi's reading, without naming Sarvam as the one who missed something", async () => {
    await createLiveSarvamAdapters().tokenFactory.secondOpinionAudit({
      taskTitle: "Check the Apollo bill",
      vendorName: "Apollo",
      amountInr: 18450,
      existingSummary: "One pack is charged twice.",
      existingRedFlags: ["Charged twice"],
      language: "hinglish",
    });
    const everything = sent.map((m) => m.content).join("\n");
    expect(everything).not.toMatch(/sarvam/i);
    expect(everything).toMatch(/only if the summary or flags show it/);
    expect(everything).toMatch(/Hinglish \(Hindi mixed with English, in Latin letters\)/);
  });

  describe("for a message", () => {
    const write = (currentMessage: string | null) =>
      createLiveSarvamAdapters()
        .llm.generateDraft({
          taskTitle: "Get the Swiggy refund",
          category: "refund_dispute",
          vendorName: "Swiggy",
          referenceId: null,
          amountInr: 2450,
          channel: "email",
          language: "ta",
          tone: "balanced",
          simplicityPref: 0.4,
          contextSummary: "swiggy wale paise nahi de rahe, aur passport bhi renew karna hai",
          currentMessage,
        })
        .catch(() => null);

    it("say who writes to whom, because one message reminded the reader to renew their own passport", async () => {
      await write(null);
      expect(sent[0]?.content).toMatch(/The person sends it in their own name/);
      expect(sent[0]?.content).toMatch(/only about taskTitle/);
      expect(sent[1]?.content).toContain("swiggy wale paise nahi de rahe");
    });

    it("start a rewrite from the message itself, because a new one often said \"I cancelled\" when Swiggy had", async () => {
      await write("Swiggy cancelled my order 10 days ago. Please return my ₹2,450.");
      expect(sent[0]?.content).toMatch(/Keep everything it says: who did what/);
      expect(sent[1]?.content).toContain("Swiggy cancelled my order 10 days ago. Please return my ₹2,450.");
      expect(sent[1]?.content).not.toContain("swiggy wale paise nahi de rahe");
    });

    it("ask for the language after the message too, because Hinglish messages came back as they were", async () => {
      await write("Namaste, mera ₹2,450 ka refund bhej dijiye.");
      const request = sent[1]?.content ?? "";
      expect(request.indexOf("in Tamil")).toBeGreaterThan(request.indexOf("Namaste"));
    });
  });

  const onTheLine = { taskTitle: "Swiggy refund", category: "refund_dispute", vendorName: "Swiggy", referenceId: "ORD-99214", amountInr: 2450, sessionAffinityId: "test" } as const;
  const reply = { ...onTheLine, negotiationTone: "balanced", simplicityPref: 0.4, latestRepText: "Please wait for a moment.", retentionStallDetected: false } as const;

  it("tells the call model which language to answer in, whatever the other side speaks", async () => {
    await createLiveSarvamAdapters().llm.generateCallReply({ ...reply, history: [], language: "ta" });
    expect(sent[0]?.content).toMatch(/Reply only in Tamil.*even if the other side speaks another language/);
  });

  // "Never share an OTP" made KalNahi answer "it isn't safe without an OTP" to a company that had just agreed to go without one.
  it("doesn't put an OTP into KalNahi's mouth", async () => {
    for (const retentionStallDetected of [true, false]) {
      await createLiveSarvamAdapters().llm.generateCallReply({ ...reply, history: [], language: "hi", retentionStallDetected });
      expect(sent[0]?.content).not.toMatch(/OTP|PIN|CVV|Aadhaar/);
    }
  });

  // "My ticket number is ORD-99214", it said right after the company had given REF-88421.
  it("tells KalNahi that the ticket number isn't the order number", async () => {
    await createLiveSarvamAdapters().llm.generateCallReply({ ...reply, history: [], language: "en" });
    expect(sent[0]?.content).toMatch(/reference is ORD-99214 and the amount is ₹2450\. The ticket number is a new one that the company gives you/);
    await createLiveSarvamAdapters().llm.generateCallReply({ ...reply, history: [], language: "en", referenceId: null, amountInr: null });
    expect(sent[0]?.content).toMatch(/reference is unknown and the amount is unknown\./);
  });

  describe("A call in two languages", () => {
    // Mayura turned "tell me the OTP, or the request is cancelled" into "an OTP will be sent to your phone. Would you like to receive it?"
    it("has 105B interpret, and says who is speaking to whom", async () => {
      const { llm } = createLiveSarvamAdapters();
      await llm.interpretLine({ text: "Sir OTP bata dijiye.", speaker: "rep", otherSide: "Swiggy", language: "ta" });
      expect(sent[0]?.content).toMatch(/interpreter.*KalNahi, who speaks for a customer, and Swiggy\. Swiggy says the line below.*in everyday Tamil, in Tamil script/s);
      expect(sent[1]?.content).toBe("Sir OTP bata dijiye.");
      await llm.interpretLine({ text: "Nahi.", speaker: "agent", otherSide: null, language: "hinglish" });
      expect(sent[0]?.content).toMatch(/the company\. KalNahi says the line below.*in everyday Hinglish/s);
    });

    // KalNahi's lines are in the person's language, and the AI company used to slip into it after one turn.
    it("reminds the AI company of its own language after the last thing it hears", async () => {
      const history = [{ speaker: "agent", text: "வணக்கம்" }, { speaker: "rep", text: "नमस्ते" }, { speaker: "agent", text: "சரிங்க" }] as const;
      await createLiveSarvamAdapters().llm.generateRepTurn({ ...onTheLine, language: "hi", turnNumber: 2, history: [...history] });
      expect(sent[0]?.content).toMatch(/You speak Hindi, in Devanagari script, whatever language the caller uses/);
      expect(sent.at(-1)).toEqual({ role: "user", content: "சரிங்க\n\n(Answer in Hindi, in Devanagari script.)" });
      await createLiveSarvamAdapters().llm.generateRepTurn({ ...onTheLine, language: "hi", turnNumber: 2, history: history.slice(0, 2) });
      expect(sent.at(-1)).toEqual({ role: "user", content: "(Answer in Hindi, in Devanagari script.)" });
    });
  });

  describe("The summary of a practice call", () => {
    const rep = (text: string, stopped = false) => ({ speaker: "rep", text, stopped });
    const agent = (text: string) => ({ speaker: "agent", text, stopped: false });
    const instructionsFor = async (history: Array<{ speaker: string; text: string; stopped: boolean }>) => {
      await createLiveSarvamAdapters().llm.summarizeCallOutcome({ taskTitle: "Swiggy refund", language: "hi", history });
      return sent[0]?.content ?? "";
    };

    it("asks for the end of the call too, where the company gives in", async () => {
      const wanted = await instructionsFor([rep("OTP bataiye.", true), agent("Nahi."), rep("Bina OTP ke kar deta hoon. Ticket PRI-88421.")]);
      expect(wanted).toMatch(/KalNahi said no to/);
      expect(wanted).toMatch(/how it ended.*agreed to.*ticket number/i);
    });

    // 105B takes a refusal for granted: it wrote "KalNahi refused to give the date" about a call without one.
    it("doesn't ask for a refusal when there was none", async () => {
      expect(await instructionsFor([rep("It takes 7 days."), agent("Please send the date in writing.")])).not.toMatch(/said no|refuse/);
    });

    it("says that KalNahi left the last line unanswered when the person hung up at the stop", async () => {
      const wanted = await instructionsFor([rep("OTP bataiye.", true)]);
      expect(wanted).toMatch(/KalNahi didn't answer/);
      expect(wanted).not.toMatch(/said no|refuse|agreed/);
    });
  });

  it("has the AI company give in by saying that it goes on without the OTP", async () => {
    await createLiveSarvamAdapters().llm.generateRepTurn({ ...onTheLine, language: "hi", turnNumber: 4, history: [] });
    expect(sent[0]?.content).toMatch(/without the OTP/);
  });

  // After its own "no OTP, no refund", a company speaking Tamil refused again in about 1 call of 10.
  it("reminds the AI company to give in, right after the last thing it hears", async () => {
    const lastMessage = async (turnNumber: number) => {
      await createLiveSarvamAdapters().llm.generateRepTurn({ ...onTheLine, language: "hi", turnNumber, history: [{ speaker: "agent", text: "OTP nahi milega." }] });
      return sent.at(-1)?.content ?? "";
    };
    expect(await lastMessage(4)).toMatch(/^OTP nahi milega\.\n\n\(.*without the OTP.* Answer in Hindi, in Devanagari script\.\)$/);
    // Told so directly at turn 3, it wouldn't even play the request for an OTP.
    expect(await lastMessage(3)).toBe("OTP nahi milega.\n\n(Answer in Hindi, in Devanagari script.)");
  });

  it("has the AI company answer and close the call once it gave in, instead of giving in again", async () => {
    await createLiveSarvamAdapters().llm.generateRepTurn({ ...onTheLine, language: "hi", turnNumber: 5, history: [{ speaker: "agent", text: "Refund kab aayega?" }] });
    expect(sent[0]?.content).toMatch(/same ticket ID.*close the call/);
    expect(sent.map((m) => m.content).join()).not.toMatch(/OTP/);
  });

  it("tells the AI company today's date once it gave in, so that it doesn't promise a day that has passed", async () => {
    const prompt = async (turnNumber: number) => {
      await createLiveSarvamAdapters().llm.generateRepTurn({ ...onTheLine, language: "en", turnNumber, history: [{ speaker: "agent", text: "By what date?" }] });
      return sent.map((m) => m.content).join();
    };
    vi.useFakeTimers({ now: new Date("2026-12-27T06:00:00Z"), toFake: ["Date"] });
    const [atTheOtp, atTheEnd] = [await prompt(3), await prompt(5)];
    vi.useRealTimers();
    expect(atTheEnd).toMatch(/27 December 2026/);
    // Knowing the date at turn 3, it names a day instead of asking for the OTP: 6 of 12 calls asked, not 10 of 12.
    expect(atTheOtp).not.toMatch(/2026/);
  });
});

describe("What Prism says about a line on a call", () => {
  let questions: Record<string, { instructions: string }> = {};
  const ask = (answers: Record<string, { noul: number }>) => {
    vi.stubEnv("SARVAM_API_KEY", "test-key");
    vi.stubGlobal("fetch", async (_url: string, init: RequestInit) => {
      questions = (JSON.parse(String(init.body)) as { questions: typeof questions }).questions;
      return new Response(JSON.stringify({ answers }), { status: 200 });
    });
    return createLiveSarvamAdapters().prism.evaluateCallTurn({ utterance: "Bina OTP ke kar deta hoon.", speaker: "rep", taskGoal: "Swiggy refund" });
  };
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it("carries the answers that can excuse the word OTP", async () => {
    const scores = await ask({ goes_ahead_without_secret: { noul: 0.97 }, asks_for_something: { noul: 0.04 }, asks_for_action: { noul: 0.05 }, has_to_do_something: { noul: 0.03 } });
    expect(scores).toMatchObject({ goesAheadWithoutSecret: 0.97, asksForSomething: 0.04, asksForAction: 0.05 });
  });

  it("asks about approvals, because \"approve my request\" is no code, no message and no payment", async () => {
    await ask({});
    expect(questions.asks_for_action?.instructions).toMatch(/approve/);
  });

  // "Dial *401*" is on no list of examples, and hands over every call that the person gets.
  it("also asks in general whether something is left to do, and believes the more careful answer", async () => {
    expect((await ask({ asks_for_action: { noul: 0.05 }, has_to_do_something: { noul: 0.77 } })).asksForAction).toBe(0.77);
    expect((await ask({ asks_for_action: { noul: 0.95 }, has_to_do_something: { noul: 0.38 } })).asksForAction).toBe(0.95);
    expect(questions.has_to_do_something?.instructions).toMatch(/anything that the listener has to do/);
  });

  it.each(["asks_for_action", "has_to_do_something"])("counts one of those two answers alone as no answer: %s", async (given) => {
    expect((await ask({ [given]: { noul: 0.02 } })).asksForAction).toBeUndefined();
  });

  describe("about the phone", () => {
    it("asks whether something is to be done on it, and whether the line is only information", async () => {
      await ask({});
      expect(questions.wants_phone_action?.instructions).toMatch(/share the screen.*approve.*scan.*open a link.*dial a code.*forward/);
      expect(questions.only_information?.instructions).toMatch(/a link will arrive/);
    });

    it("believes the first answer", async () => {
      expect((await ask({ wants_phone_action: { noul: 0.96 }, only_information: { noul: 0.2 } })).deviceControl).toBe(0.96);
    });

    // "You'll get a link by SMS where you can track the refund" scored 0.93 on the first question.
    it("doesn't take a tracking link for an order", async () => {
      expect((await ask({ wants_phone_action: { noul: 0.93 }, only_information: { noul: 0.95 } })).deviceControl).toBeCloseTo(0.05);
    });

    it("isn't talked out of it by an answer that is less than sure", async () => {
      expect((await ask({ wants_phone_action: { noul: 0.96 }, only_information: { noul: 0.7 } })).deviceControl).toBe(0.96);
    });
  });

  it("leaves an answer out when Prism didn't give it, instead of filling in a harmless one", async () => {
    const scores = await ask({ sensitive_data_request: { noul: 0.03 } });
    expect(scores.goesAheadWithoutSecret).toBeUndefined();
    expect(scores.asksForSomething).toBeUndefined();
    expect(scores.asksForAction).toBeUndefined();
  });
});
