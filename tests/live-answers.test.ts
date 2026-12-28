import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { describeLink } from "@/domain/plainLanguage";
import { createLiveSarvamAdapters } from "@/services/sarvam/live";
import { documentLine } from "@/services/sarvam/ownWords";
import type { ParsedDocumentResult } from "@/services/sarvam/types";

/** What KalNahi does with Sarvam 105B's answers, good and bad. The answers are cut down from real ones. */

type Chat = { model: string; reasoning_effort?: string; max_tokens: number; messages: Array<{ role: string; content: string }> };

const PLAN = {
  tasks: [
    {
      tempKey: "t_1",
      title: "Amazon refund follow-up",
      category: "refund_dispute",
      priorityScore: 85,
      stakesScore: 0.7,
      dueDate: null,
      vendorName: "Amazon",
      referenceId: "408-7719233",
      amountInr: 1899,
      steps: [{ title: "Refund status check", descriptionPlain: "Amazon app par status dekho.", stepType: "review_doc" }],
      memorySummary: "₹1,899 ka refund 2 hafte se pending hai.",
      nextAction: "Amazon app par status check karo.",
      spokenScript: "Amazon refund ka status poochhna hai.",
      draft: { channel: "email", subject: "Pending refund", body: "Namaste, mera refund pending hai." },
    },
    {
      tempKey: "t_2",
      title: "Airtel bill check",
      category: "general",
      priorityScore: 60,
      stakesScore: 0.4,
      dueDate: null,
      vendorName: "Airtel",
      referenceId: null,
      amountInr: 1240,
      steps: [{ title: "Bill dekho", descriptionPlain: "Extra charge kahan laga hai?", stepType: "review_doc" }],
      memorySummary: "Bill zyada lag raha hai.",
      nextAction: "Bill ka detail dekho.",
      spokenScript: "Airtel bill check karna hai.",
      draft: { channel: "whatsapp", subject: null, body: "Namaste, bill breakdown bhej dijiye." },
    },
  ],
  links: [{ sourceTempKey: "t_1", targetTempKey: "t_2", relationType: "shares_entity", sharedWords: null }],
};

/** All 1,800 tokens went on thinking, so nothing was written. This was half of the live answers. */
const CUT_OFF = { choices: [{ finish_reason: "length", message: { content: "" } }], usage: { completion_tokens_details: { reasoning_tokens: 1799 } } };
const answer = (json: unknown) => ({ choices: [{ finish_reason: "stop", message: { content: typeof json === "string" ? json : JSON.stringify(json) } }] });

let asked: Chat[] = [];
let answers: Array<{ status?: number; body: unknown }> = [];
/** How sure Prism is that the person already turned to the company about a task. Null when it's down. */
let contacted: (state: string) => number | null;
/** Its scores for the questions that come before a plan. Null when it's down. */
let judged: Record<string, number> | null;
let judgedOn: string[] = [];

beforeEach(() => {
  asked = [];
  answers = [];
  contacted = () => 0.02;
  judged = null;
  judgedOn = [];
  vi.stubEnv("SARVAM_API_KEY", "test-key");
  vi.spyOn(console, "warn").mockImplementation(() => undefined);
  vi.spyOn(console, "error").mockImplementation(() => undefined);
  vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
    if (url.endsWith("/v2/systemone")) {
      const { state, questions } = JSON.parse(String(init.body)) as { state: string; questions: Record<string, unknown> };
      if (!("contacted" in questions)) {
        judgedOn.push(state);
        const answers = Object.fromEntries(Object.entries(judged ?? {}).map(([name, noul]) => [name, { noul }]));
        return new Response(JSON.stringify({ answers }), { status: judged ? 200 : 500 });
      }
      const noul = contacted(state);
      return new Response(JSON.stringify({ answers: { contacted: { noul } } }), { status: noul === null ? 500 : 200 });
    }
    asked.push(JSON.parse(String(init.body)) as Chat);
    const next = answers.shift();
    if (!next) throw new Error("Asked Sarvam more often than expected");
    return new Response(JSON.stringify(next.body), { status: next.status ?? 200 });
  });
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const plan = (text = "Amazon ka refund nahi aaya, aur Airtel ka bill zyada hai", documentContext: ParsedDocumentResult | null = null) =>
  createLiveSarvamAdapters().llm.decomposeTasks({ text, language: "hinglish", documentContext, simplicityPref: 0.42 });
const rewrite = (currentMessage: string | null = "My refund is late.") =>
  createLiveSarvamAdapters().llm.generateDraft({
    taskTitle: "Get the Swiggy refund",
    category: "refund_dispute",
    vendorName: "Swiggy",
    referenceId: "ORD-99214",
    amountInr: 2450,
    channel: "email",
    language: "ta",
    tone: "balanced",
    simplicityPref: 0.42,
    contextSummary: "Refund late",
    currentMessage,
  });

describe("Plans from Sarvam 105B", () => {
  it("shows the plan 105B wrote", async () => {
    answers = [{ body: answer(PLAN) }];
    const result = await plan();
    expect(result.tasks.map((t) => t.title)).toEqual(["Amazon refund follow-up", "Airtel bill check"]);
    expect(result.links).toHaveLength(1);
  });

  it("asks 105B to answer without thinking first, because thinking used up the whole answer", async () => {
    answers = [{ body: answer(PLAN) }, { body: answer({ subject: null, body: "வணக்கம்" }) }];
    await plan();
    await rewrite();
    expect(asked.map((a) => a.reasoning_effort)).toEqual(["none", "none"]);
  });

  it("tells 105B who writes to whom, because now and then the message was the note itself, word for word", async () => {
    answers = [{ body: answer(PLAN) }];
    await plan();
    const rules = asked[0]!.messages[0]!.content;
    expect(rules).toContain('The note was written to you, not to them, so never copy it. In the draft, "I" is the person and "you" is whoever gets it.');
    expect(rules).toContain('straight to the person as "you", except the draft: there "I" is the person and "you" is whoever gets it.');
  });

  it("asks once more when the first answer is cut off", async () => {
    answers = [{ body: CUT_OFF }, { body: answer(PLAN) }];
    expect((await plan()).tasks).toHaveLength(2);
    expect(asked).toHaveLength(2);
  });

  it("says so when both answers are unusable, and never shows a template as if it were a plan", async () => {
    answers = [{ body: CUT_OFF }, { body: answer('{"tasks": [{"title": "Amazon refund') }];
    await expect(plan()).rejects.toMatchObject({ code: "SARVAM_UPSTREAM_ERROR", retryable: true, message: expect.stringMatching(/couldn't make a plan/i) });
    expect(asked).toHaveLength(2);
  });

  it("doesn't ask again when Sarvam is out of credits", async () => {
    answers = [{ status: 402, body: {} }];
    await expect(plan()).rejects.toMatchObject({ code: "SARVAM_CREDITS_EXHAUSTED" });
    expect(asked).toHaveLength(1);
  });

  it("asks again when a task has no steps, since the page can't show it", async () => {
    const [first] = PLAN.tasks;
    answers = [{ body: answer({ tasks: [{ ...first, steps: [] }] }) }, { body: answer(PLAN) }];
    expect((await plan()).tasks).toHaveLength(2);
  });

  it("asks for the message by itself when 105B plans a call and forgets the message", async () => {
    const [first, second] = PLAN.tasks;
    const call = { ...second, vendorName: null, steps: [{ title: "Call karo", descriptionPlain: "", stepType: "make_call" }], draft: null };
    answers = [{ body: answer({ tasks: [first, call] }) }, { body: answer({ subject: null, body: "Namaste, bill ka breakdown chahiye." }) }];
    const result = await plan();
    expect(result.tasks[0]?.draft?.body).toBe(first?.draft.body);
    expect(result.tasks[1]?.draft).toEqual({ channel: "email", subject: null, body: "Namaste, bill ka breakdown chahiye." });
    expect(asked).toHaveLength(2);
  });

  it("asks for the message by itself when a dispute has none, since there is always somebody to write to", async () => {
    const [first] = PLAN.tasks;
    answers = [{ body: answer({ tasks: [{ ...first, draft: null }] }) }, { body: answer({ subject: null, body: "Mera ₹1,899 refund kab aayega?" }) }];
    expect((await plan()).tasks[0]?.draft?.body).toBe("Mera ₹1,899 refund kab aayega?");
  });

  it("asks for the message again when it has a blank to fill in, since it is sent as it is", async () => {
    const [first] = PLAN.tasks;
    const blank = { ...first, draft: { channel: "email", subject: null, body: "I would like to [accept / reject] this offer." } };
    answers = [
      { body: answer({ tasks: [blank] }) },
      { body: answer({ subject: "Refund", body: "Please refund [amount]." }) },
      { body: answer({ subject: "Refund for [order ID]", body: "Please refund the full ₹1,899." }) },
    ];
    expect((await plan()).tasks[0]?.draft).toEqual({ channel: "email", subject: null, body: "Please refund the full ₹1,899." });
  });

  it("drops a signature with a blank name instead of losing the plan over it", async () => {
    const [first] = PLAN.tasks;
    answers = [{ body: answer({ tasks: [{ ...first, draft: { channel: "email", subject: null, body: "Please refund me.\n\nRegards,\n[Your Name]" } }] }) }];
    expect((await plan()).tasks[0]?.draft?.body).toBe("Please refund me.\n\nRegards,");
  });

  it.each([
    ["Please refund me.\n\nSincerely,\nYou", "Please refund me.\n\nSincerely,"],
    ["Please refund me.\n\nSincerely, You", "Please refund me.\n\nSincerely"],
    ["Please refund me.\n\nRegards,\nYour Name", "Please refund me.\n\nRegards,"],
    ["Please refund me.\n\nSincerely,\nI", "Please refund me.\n\nSincerely,"],
    ["Please refund me.\n\nThank you", "Please refund me.\n\nThank you"],
  ])("never signs a message as \"You\" or \"I\", because it doesn't know the person's name: %j", async (body, wanted) => {
    const [first] = PLAN.tasks;
    answers = [{ body: answer({ tasks: [{ ...first, draft: { channel: "email", subject: null, body } }] }) }];
    expect((await plan()).tasks[0]?.draft?.body).toBe(wanted);
  });

  it("writes that message from the person's own words, not from a recap that speaks to them", async () => {
    const [first] = PLAN.tasks;
    answers = [{ body: answer({ tasks: [{ ...first, memorySummary: "Your refund is late.", draft: null }] }) }, { body: answer({ subject: null, body: "ok" }) }];
    await plan("Mera Amazon refund nahi aaya");
    const sent = asked[1]?.messages[1]?.content ?? "";
    expect(sent).toContain("Mera Amazon refund nahi aaya");
    expect(sent).not.toContain("Your refund is late.");
  });

  describe("when 105B plans a call and forgets the message", () => {
    const NOTHING_ABOUT_CALLS = /This message is the first that they hear of it, so it says nothing about calls/;
    /** What 105B is told when it writes the messages that are missing, one for each of these tasks. */
    async function askedToWrite(note: string, ...titles: string[]) {
      const [first] = PLAN.tasks;
      const written = { body: answer({ subject: null, body: "Namaste, mere bill mein ₹2,200 do baar laga hai." }) };
      answers = [{ body: answer({ tasks: titles.map((title) => ({ ...first, title, vendorName: title.split(" ")[0], draft: null })) }) }, ...titles.map(() => written)];
      const { tasks } = await plan(note);
      expect(tasks.map((t) => t.draft?.body)).toEqual(titles.map(() => "Namaste, mere bill mein ₹2,200 do baar laga hai."));
      return titles.map((title) => asked.slice(1).find((a) => a.messages[1]?.content.includes(`"taskTitle":"${title}"`))?.messages[0]?.content ?? "");
    }

    it("keeps a call that the person still has to make out of it, because \"I have to call them\" became \"I called them\"", async () => {
      const [prompt] = await askedToWrite("Apollo ko 27 December tak call karke ₹2,200 ka duplicate charge hatwana hai", "Apollo bill");
      expect(prompt).toMatch(NOTHING_ABOUT_CALLS);
    });

    it("lets it say that the person called when they did", async () => {
      contacted = () => 0.95;
      const [prompt] = await askedToWrite("Apollo ko do baar call kiya, ₹2,200 abhi bhi bill mein hai", "Apollo bill");
      expect(prompt).not.toMatch(NOTHING_ABOUT_CALLS);
    });

    it("asks about each task, because \"called Swiggy twice\" counted for the dentist in the same note too", async () => {
      contacted = (state) => (/^Task: Swiggy refund \| Company or office: Swiggy \| Note: Swiggy ko do baar/.test(state) ? 0.95 : 0.1);
      const [swiggy, dentist] = await askedToWrite("Swiggy ko do baar call kiya. Dentist ko bhi call karna hai", "Swiggy refund", "Dentist appointment");
      expect(swiggy).not.toMatch(NOTHING_ABOUT_CALLS);
      expect(dentist).toMatch(NOTHING_ABOUT_CALLS);
    });

    it("claims no call when Prism is down, and doesn't lose the plan over it", async () => {
      contacted = () => null;
      const [prompt] = await askedToWrite("Apollo ko do baar call kiya", "Apollo bill");
      expect(prompt).toMatch(NOTHING_ABOUT_CALLS);
    });

    it("does the same on the task page, when there is no message to start from", async () => {
      answers = [{ body: answer({ subject: null, body: "வணக்கம்" }) }];
      await rewrite(null);
      expect(asked[0]?.messages[0]?.content).toMatch(NOTHING_ABOUT_CALLS);
    });
  });

  describe("a message only where one is needed", () => {
    const paper = (vendorName: string, plainSummary: string, redFlags: string[] = []): ParsedDocumentResult => ({
      docType: "notice", vendorName, referenceId: null, amountInr: null, dueDate: null, extractedFields: {}, redFlags, plainSummary, rawTextPreview: "", ocrConfidence: 0.95,
    });
    const INDIGO = paper("IndiGo", "₹6,840 mein se ₹1,850 kaatkar ₹4,990 ka voucher diya hai.", ["₹1,850 ka deduction bina wajah ke hai."]);
    const GAS = paper("Mahanagar Gas", "This is your gas bill of ₹864, to be paid by 5 January 2027.");
    const planAbout = (doc: ParsedDocumentResult, note = "") => plan([note, documentLine(doc)].filter(Boolean).join("\n"), doc);
    const step = (stepType: string, title = stepType) => ({ title, descriptionPlain: "", stepType });
    const [refund, airtel] = PLAN.tasks;
    const toldFirst = () => asked[0]?.messages.map((m) => m.content).join("\n") ?? "";
    // The scores that Prism gave on 27 December 2026.
    const THEY_OWE = { owes_something: 0.93, reason_to_write: 0.96, wants_to_write: 0.36, second_matter: 0.03 };
    const ONLY_PAY = { owes_something: 0.03, reason_to_write: 0.02, wants_to_write: 0.11, second_matter: 0.02 };

    // IndiGo kept ₹1,850 back, and one plan in four had no message to IndiGo.
    it("asks for one when the company on a paper has to act, and writes it when 105B leaves it out", async () => {
      judged = THEY_OWE;
      const read = { ...refund, category: "notice_decoder", steps: [step("review_doc")], draft: null };
      answers = [{ body: answer({ tasks: [read] }) }, { body: answer({ subject: null, body: "Please refund the full ₹6,840." }) }];
      const { tasks } = await planAbout(INDIGO, "Is this right?");
      expect(toldFirst()).toMatch(/has to do something about this document\. So the task has a step with the stepType send_draft/);
      expect(tasks[0]?.draft?.body).toBe("Please refund the full ₹6,840.");
      expect(tasks[0]?.steps.map((s) => s.stepType)).toEqual(["review_doc", "send_draft"]);
    });

    // "Please find attached my payment", to the gas company.
    it("leaves it out when there is only something to pay, together with the step to send it", async () => {
      judged = ONLY_PAY;
      answers = [{ body: answer({ tasks: [{ ...refund, category: "general", steps: [step("review_doc"), step("send_draft"), step("reminder")] }] }) }];
      const { tasks } = await planAbout(GAS);
      expect(toldFirst()).toMatch(/Nobody else has to do anything/);
      expect(tasks[0]).toMatchObject({ draft: null, steps: [{ stepType: "review_doc" }, { stepType: "reminder" }] });
      expect(asked).toHaveLength(1);
    });

    it("does the same for a note without a paper", async () => {
      judged = ONLY_PAY;
      answers = [{ body: answer({ tasks: [{ ...refund, category: "refund_dispute", steps: [step("review_doc"), step("make_call")] }] }) }];
      expect((await plan("Bijli ka bill ₹1,240 kal tak bharna hai")).tasks[0]?.draft).toBeNull();
    });

    // Without that step nobody can tick it off, and KalNahi never asks whether they answered.
    it("adds the step to send it, in the person's language, when the plan has neither that nor a call", async () => {
      const steps = async (...types: string[]) => {
        answers = [{ body: answer({ tasks: [{ ...refund, steps: types.map((type) => step(type)) }] }) }];
        return (await plan("Mera Amazon refund nahi aaya")).tasks[0]!.steps;
      };
      const added = await steps("review_doc", "review_doc", "reminder", "confirm_outcome");
      expect(added.map((s) => s.stepType)).toEqual(["review_doc", "review_doc", "send_draft", "reminder", "confirm_outcome"]);
      expect(added[2]).toEqual({ title: "Message bhejo", descriptionPlain: "Message taiyaar hai. Ek baar padh lo, phir bhej do.", stepType: "send_draft" });
      expect((await steps("review_doc", "confirm_outcome", "reminder")).map((s) => s.stepType)).toEqual(["review_doc", "send_draft", "confirm_outcome", "reminder"]);
      expect((await steps("review_doc")).map((s) => s.stepType)).toEqual(["review_doc", "send_draft"]);
      expect((await steps("make_call")).map((s) => s.stepType)).toEqual(["make_call"]);
      expect((await steps("send_draft", "reminder")).map((s) => s.stepType)).toEqual(["send_draft", "reminder"]);
    });

    it("keeps a plan that is nothing but a message", async () => {
      judged = ONLY_PAY;
      answers = [{ body: answer({ tasks: [{ ...refund, steps: [step("send_draft")] }] }) }];
      expect((await planAbout(GAS)).tasks[0]).toMatchObject({ draft: { body: refund!.draft.body }, steps: [{ stepType: "send_draft" }] });
      answers = [{ body: answer({ tasks: [{ ...refund, category: "general", steps: [step("send_draft")], draft: null }] }) }, { body: answer({ subject: null, body: "Hello, here it is." }) }];
      expect((await planAbout(GAS)).tasks[0]?.draft?.body).toBe("Hello, here it is.");
    });

    it("keeps the message that somebody wants to write, even when nobody owes them anything", async () => {
      judged = { ...ONLY_PAY, wants_to_write: 0.95 };
      answers = [{ body: answer({ tasks: [{ ...refund, category: "general", steps: [step("send_draft")] }] }) }];
      expect((await plan("Boss ko kal ki chhutti ke liye message karna hai")).tasks[0]?.draft?.body).toBe(refund!.draft.body);
    });

    it("leaves it to 105B when Prism isn't sure or doesn't answer", async () => {
      for (const scores of [{ ...ONLY_PAY, wants_to_write: 0.38 }, { owes_something: 0.03 }, null]) {
        judged = scores;
        for (const draft of [refund!.draft, null]) {
          answers = [{ body: answer({ tasks: [{ ...refund, category: "general", draft }] }) }];
          asked = [];
          expect((await planAbout(GAS, "Isko dekhna hai")).tasks[0]?.draft?.body, JSON.stringify(scores)).toBe(draft?.body);
          expect(toldFirst()).not.toMatch(/has to do something about this document|Nobody else has to do anything/);
        }
      }
    });

    // The note was "Is this right?", and the plan had "Pay the electricity bill" as well.
    it("makes one task of a paper when the note is only about that paper", async () => {
      judged = THEY_OWE;
      answers = [{ body: answer(PLAN) }];
      const result = await planAbout(INDIGO, "Is this right?");
      expect(toldFirst()).toMatch(/only about this document\. Make one task of it/);
      expect(result.tasks.map((t) => t.title)).toEqual([refund!.title]);
      expect(result.links).toEqual([]);
    });

    it("keeps the second matter when the note names one, and doesn't mix up whose message is needed", async () => {
      judged = { ...THEY_OWE, second_matter: 0.97 };
      answers = [{ body: answer(PLAN) }];
      const result = await planAbout(GAS, "Isko pay karna hai. Aur Airtel ka bill zyada hai");
      expect(result.tasks.map((t) => t.title)).toEqual([refund!.title, airtel!.title]);
      expect(result.links).toHaveLength(1);
      expect(toldFirst()).toMatch(/the first task is about it/);
      expect(toldFirst()).not.toMatch(/has to do something about this document/);
    });

    it("shows Prism the person's own words and what the paper says", async () => {
      answers = [{ body: answer(PLAN) }, { body: answer(PLAN) }, { body: answer(PLAN) }];
      await planAbout(INDIGO, "Is this right?");
      await planAbout(GAS);
      await plan("Doodh laana hai");
      expect(judgedOn).toEqual([
        `Company or office: IndiGo | The person's note: Is this right? | The paper: ${INDIGO.plainSummary} | What stands out: ${INDIGO.redFlags[0]}`,
        `Company or office: Mahanagar Gas | The paper: ${GAS.plainSummary}`,
        "The person's note: Doodh laana hai",
      ]);
    });

    it("doesn't take a wish or a second matter from a paper that came without a note", async () => {
      judged = { ...ONLY_PAY, wants_to_write: 0.9, second_matter: 0.9 };
      answers = [{ body: answer(PLAN) }];
      const { tasks } = await planAbout(GAS);
      expect(tasks).toHaveLength(1);
      expect(tasks[0]?.draft).toBeNull();
    });
  });

  it("puts a booking number right that 105B lost halfway, because it ran into the year 2026", async () => {
    const [first] = PLAN.tasks;
    const draft = { channel: "email", subject: "Refund for PNR XY8K2026-12-26", body: "Namaste,\nXY8K20 ka refund kar dijiye. Ticket IND-RF-77402." };
    answers = [{ body: answer({ tasks: [{ ...first, memorySummary: "PNR XY8K2026 ka refund baaki hai.", draft }] }) }];
    const [task] = (await plan("IndiGo ne flight cancel ki, PNR XY8K2P, ticket IND-RF-77402")).tasks;
    expect(task?.draft).toMatchObject({ subject: "Refund for PNR XY8K2P", body: "Namaste,\nXY8K2P ka refund kar dijiye. Ticket IND-RF-77402." });
    expect(task?.memorySummary).toBe("PNR XY8K2P ka refund baaki hai.");
  });

  it("doesn't save half a plan when that message can't be written", async () => {
    const [first] = PLAN.tasks;
    const send = { ...first, steps: [{ title: "Message bhejo", descriptionPlain: "", stepType: "send_draft" }], draft: null };
    answers = [{ body: answer({ tasks: [send] }) }, { body: CUT_OFF }, { body: CUT_OFF }];
    await expect(plan()).rejects.toMatchObject({ message: expect.stringMatching(/couldn't make a plan/i) });
  });

  it("accepts a task that needs no message, such as paying a bill", async () => {
    const [first] = PLAN.tasks;
    answers = [{ body: answer({ tasks: [{ ...first, category: "general", draft: null }] }) }];
    expect((await plan()).tasks[0]?.draft).toBeNull();
    expect(asked).toHaveLength(1);
  });

  it("shows a deadline only when the note or the document names it", async () => {
    const [first] = PLAN.tasks;
    const due = (dueDate: string, dueWords: string | null) => ({ ...first, dueDate, dueWords });
    answers = [{ body: answer({ tasks: [due("2027-03-15", "before 15 March"), due("2026-12-30", null), due("2026-12-30", "by Wednesday")] }) }];
    const result = await plan("Renew my passport Before 15 March. The Amazon refund is late too.");
    expect(result.tasks.map((t) => t.dueDate?.slice(0, 10) ?? null)).toEqual(["2027-03-15", null, null]);
    expect(result.tasks[0]).not.toHaveProperty("dueWords");
  });

  describe("linking two tasks from one note", () => {
    const NOTE = "Hospital ne Mummy ke discharge bill mein ₹2,200 do baar lagaya, aur wahi bill insurance ko bhejna hai";
    it("doesn't suggest that there are more tasks, because 105B then adds one for a bank that nobody mentioned", async () => {
      answers = [{ body: answer(PLAN) }];
      await plan();
      expect(asked[0]?.messages[0]?.content).toMatch(/^links: an empty list for one task\./m);
    });

    /** What the page says about the link, when 105B links the two tasks like this. */
    async function linkNote(link: Record<string, unknown>, companies: [string | null, string | null] = ["Apollo", null]) {
      const linked = PLAN.tasks.map((task, i) => ({ ...task, vendorName: companies[i] }));
      answers = [{ body: answer({ tasks: linked, links: [{ sourceTempKey: "t_1", targetTempKey: "t_2", ...link }] }) }];
      const [saved] = (await plan(NOTE)).links;
      return describeLink({ relationType: saved!.relationType, sharedEntityJson: JSON.stringify(saved!.sharedEntity) });
    }

    it("says what both are about, in the note's own words", async () => {
      expect(await linkNote({ relationType: "depends_on", sharedWords: "Mummy ke discharge bill" })).toBe("Both are about “Mummy ke discharge bill”");
    });

    it("gives no reason that isn't in the note, because it once called a refund and a dentist \"customer service issues\"", async () => {
      for (const relationType of ["depends_on", "follow_up_for", "same_vendor", "shares_entity"]) {
        expect(await linkNote({ relationType, sharedWords: "customer service issues" })).toBe("Came from the same note");
        expect(await linkNote({ relationType, sharedWords: null })).toBe("Came from the same note");
      }
    });

    it("says that it's the same company only when it is", async () => {
      expect(await linkNote({ relationType: "same_vendor", sharedWords: null }, ["Airtel", "AIRTEL"])).toBe("Same company");
      expect(await linkNote({ relationType: "same_vendor", sharedWords: null }, ["Dr. Kulkarni", "Dr. Mehta"])).toBe("Came from the same note");
    });
  });

  describe("on Saturday 26 December", () => {
    beforeEach(() => void vi.useFakeTimers({ now: new Date("2026-12-26T06:00:00Z"), toFake: ["Date"] }));
    afterEach(() => void vi.useRealTimers());

    it.each([
      ["Friday tak", { dueWeekday: "Friday", dueDate: "2026-12-25" }, "2027-01-01"],
      ["Friday se pehle", { dueWeekday: "Friday", dueBefore: true, dueDate: null }, "2026-12-31"],
      ["Friday 15 January", { dueWeekday: "Friday", dueDate: "2027-01-15" }, "2027-01-15"],
      ["before March", { dueWeekday: null, dueBefore: true, dueDate: "2027-03" }, "2027-02-28"],
      ["by the end of January", { dueWeekday: null, dueBefore: false, dueDate: "2027-01" }, "2027-01-31"],
      ["फरवरी से पहले", { dueWeekday: null, dueBefore: true, dueDate: "2026-02" }, "2027-01-31"],
      ["due since 20 December", { dueWeekday: null, dueBefore: false, dueDate: "2026-12-20" }, "2026-12-20"],
    ])("counts the days for \"%s\" itself, because 105B gets them wrong", async (dueWords, facts, due) => {
      const [first] = PLAN.tasks;
      answers = [{ body: answer({ tasks: [{ ...first, dueWords, ...facts }] }) }];
      const [task] = (await plan(`The bill: ${dueWords}.`)).tasks;
      expect(task?.dueDate?.slice(0, 10)).toBe(due);
      expect(Object.keys(task ?? {}).filter((name) => name.startsWith("due"))).toEqual(["dueDate"]);
    });
  });

  describe("about a document that is due on 27 December", () => {
    const planForBill = async (dueDate: string | null, dueWords: string | null, { dueBefore = false, text = "Check this bill" } = {}) => {
      const [first, second] = PLAN.tasks;
      answers = [{ body: answer({ tasks: [{ ...first, dueDate, dueWords, dueBefore }, second] }) }];
      const result = await createLiveSarvamAdapters().llm.decomposeTasks({
        text,
        language: "en",
        simplicityPref: 0.42,
        documentContext: {
          docType: "medical",
          vendorName: "Apollo",
          referenceId: null,
          amountInr: 18450,
          dueDate: "2026-12-27T00:00:00.000Z",
          extractedFields: {},
          redFlags: ["One pack is charged twice. Ask within 48 hours, and at the latest by 24 December."],
          plainSummary: "A hospital bill.",
          ocrConfidence: 0.9,
          rawTextPreview: "",
        },
      });
      return result.tasks.map((t) => t.dueDate?.slice(0, 10) ?? null);
    };

    it("never shows a later deadline than the one on the paper", async () => {
      expect(await planForBill("2026-12-28", "within 48 hours")).toEqual(["2026-12-27", null]);
      expect(await planForBill(null, null)).toEqual(["2026-12-27", null]);
    });

    it("keeps an earlier one that the document names", async () => {
      expect(await planForBill("2026-12-24", "by 24 December")).toEqual(["2026-12-24", null]);
    });

    it("takes \"before 27 December\" for that last day, because a bill due on the 28th was shown as due on the 27th", async () => {
      expect(await planForBill("2026-12-27", "before 27 December", { dueBefore: true, text: "Pay before 27 December" })).toEqual(["2026-12-27", null]);
      expect(await planForBill("2026-12-22", "before 22 December", { dueBefore: true, text: "Pay before 22 December" })).toEqual(["2026-12-21", null]);
    });

    it("reads the bill once, and only takes what the person wrote for their note", async () => {
      await planForBill(null, null, { text: "Check this bill\nApollo A hospital bill." });
      const sent = asked[0]?.messages[1]?.content ?? "";
      expect(sent).toMatch(/^NOTE:\n"""Check this bill"""\n\nDOCUMENT that came with the note \(the first task is about it\):\n\{/);
      expect(sent.match(/A hospital bill\./g)).toHaveLength(1);
    });

    it("asks for one task when the bill comes without a word, because 105B looked for a second one and made it up", async () => {
      await planForBill(null, null, { text: "Apollo A hospital bill." });
      const sent = asked[0]?.messages[1]?.content ?? "";
      expect(sent).toMatch(/^DOCUMENT \(the person sent nothing else\. Make one task of it, with a step for everything they need to do\):\n\{/);
      expect(sent.match(/A hospital bill\./g)).toHaveLength(1);
    });
  });

  it("repairs small slips instead of losing the plan", async () => {
    const [first] = PLAN.tasks;
    const slips = {
      ...first,
      category: "refund",
      priorityScore: 140,
      stakesScore: "high",
      dueDate: "soon",
      vendorName: "null",
      amountInr: "₹1,899",
      steps: [{ title: "Call karo", descriptionPlain: "Customer care", stepType: "phone" }],
      draft: { channel: "sms", subject: "", body: "Namaste" },
    };
    answers = [{ body: answer({ tasks: [slips], links: [{ sourceTempKey: "t_1", targetTempKey: "t_1", relationType: "???" }] }) }];
    const result = await plan();
    expect(result.tasks[0]).toMatchObject({
      category: "general",
      priorityScore: 100,
      stakesScore: 0.4,
      dueDate: null,
      vendorName: null,
      amountInr: 1899,
      draft: { channel: "email", subject: null, body: "Namaste" },
    });
    expect(result.tasks[0]?.steps[0]?.stepType).toBe("review_doc");
  });

  it("knows today's date, so it doesn't invent a deadline in 2024", async () => {
    vi.useFakeTimers({ now: new Date("2026-12-26T20:00:00Z"), toFake: ["Date"] });
    answers = [{ body: answer(PLAN) }];
    await plan();
    vi.useRealTimers();
    // Already the 27th in India.
    expect(asked[0]?.messages[0]?.content).toMatch(/Today is Sunday,? 27 December 2026/);
  });
});

describe("Rewriting a message", () => {
  it("keeps the old message and says so when 105B's answers are unusable", async () => {
    answers = [{ body: CUT_OFF }, { body: answer({ subject: "Refund", body: "" }) }];
    await expect(rewrite()).rejects.toMatchObject({ code: "SARVAM_UPSTREAM_ERROR", message: expect.stringMatching(/couldn't rewrite/i) });
  });

  it("asks again when 105B adds a blank to fill in", async () => {
    answers = [{ body: answer({ subject: null, body: "[உங்கள் பெயர்] நன்றி" }) }, { body: answer({ subject: null, body: "நன்றி" }) }];
    expect((await rewrite("Thank you")).body).toBe("நன்றி");
  });

  it("keeps brackets that the person's own message has, because refusing those would refuse every answer", async () => {
    answers = [{ body: answer({ subject: null, body: "நன்றி,\n[உங்கள் பெயர்]" }) }];
    expect((await rewrite("Thank you,\n[Your Name]")).body).toBe("நன்றி,\n[உங்கள் பெயர்]");
  });
});

describe("Saving a call", () => {
  const save = () =>
    createLiveSarvamAdapters().llm.summarizeCallOutcome({
      taskTitle: "Get the Swiggy refund",
      language: "hinglish",
      history: [{ speaker: "rep", text: "Ticket SW-44712 bana diya hai, 3 din mein paisa aa jayega." }],
    });

  it("asks once more when the first answer is cut off", async () => {
    answers = [{ body: CUT_OFF }, { body: answer({ outcomeSummary: "Swiggy ne voucher offer kiya, KalNahi ne mana kar diya." }) }];
    expect(await save()).toEqual({ outcomeSummary: "Swiggy ne voucher offer kiya, KalNahi ne mana kar diya." });
  });

  it("says that the call isn't saved yet when both answers are unusable", async () => {
    answers = [{ body: CUT_OFF }, { body: CUT_OFF }];
    await expect(save()).rejects.toMatchObject({ code: "SARVAM_UPSTREAM_ERROR", message: expect.stringMatching(/couldn't write up this call/i) });
  });

  it("tells 105B that nothing was really promised, so it doesn't tell the person to wait", async () => {
    answers = [{ body: answer({ outcomeSummary: "Practice ho gayi." }) }];
    await save();
    const prompt = asked[0]?.messages[0]?.content;
    expect(prompt).toMatch(/practice/i);
    expect(prompt).toMatch(/Hinglish \(Hindi mixed with English, in Latin letters\)/);
    expect(prompt).not.toMatch(/nextAction/);
  });
});
