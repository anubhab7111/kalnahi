import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { DraftEditor } from "@/components/tasks/DraftEditor";
import { IfNoAnswer } from "@/components/tasks/IfNoAnswer";
import { SendTo } from "@/components/tasks/SendTo";
import type { Draft } from "@/components/tasks/types";
import { button } from "@/components/ui/button";
import { recipientFor, type CompanySearch } from "@/domain/contacts";

/** Where the message goes, as people read it next to the message. A wrong word here sends somebody's data to the wrong place. */

const draft = { id: "drf_1", channel: "email", language: "en", tone: "firm", subject: "Refund & ticket", body: "Please refund ₹2,450.", wasUserEdited: 0 } as Draft;
const text = (html: string) => html.replace(/<[^>]+>/g, " ").replace(/&#x27;/g, "'").replace(/&amp;/g, "&").replace(/\s+/g, " ").trim();
const links = (html: string) => [...html.matchAll(/<a [^>]*href="([^"]*)"/g)].map((m) => m[1]!.replace(/&amp;/g, "&"));
/** The one button that stands out, as the thing to do next. */
const mainButtons = (html: string) => [...html.matchAll(/<(a|button)\b([^>]*)>(.*?)<\/\1>/gs)].filter((m) => m[2]!.includes(`class="${button("primary")}"`)).map((m) => text(m[3]!));
const buttons = (html: string) => [...html.matchAll(/<button[^>]*>(.*?)<\/button>/gs)].map((m) => text(m[1]!));

const editor = (vendorName: string | null, more: { category?: string; sample?: boolean; channel?: Draft["channel"] } = {}) =>
  renderToStaticMarkup(
    createElement(DraftEditor, {
      draft: { ...draft, channel: more.channel ?? "email" },
      taskTitle: "Get the refund",
      busy: false,
      contact: recipientFor({ vendorName, category: more.category ?? "refund_dispute" }),
      sample: more.sample ?? false,
      onSave: async () => undefined,
      onRewrite: async () => undefined,
      onRate: () => undefined,
    })
  );
interface State {
  search?: Exclude<CompanySearch, { status: "searching" }> | null;
  looking?: boolean;
  error?: string | null;
}
const sendTo = (vendorName: string | null, { search = null, looking = false, error = null }: State = {}, more: { category?: string; sample?: boolean; canSearch?: boolean } = {}) =>
  renderToStaticMarkup(
    createElement(SendTo, {
      task: { vendorName, category: more.category ?? "refund_dispute" },
      sample: more.sample ?? false,
      canSearch: more.canSearch ?? true,
      state: { search, looking, error, start: async () => undefined },
    })
  );

describe("A company with an address", () => {
  it("shows the address, who reads it, where it's from and when that was checked", () => {
    const html = sendTo("Swiggy");
    expect(text(html)).toBe("Send to support@swiggy.in The grievance officer at Swiggy reads it. This is from swiggy.com , and KalNahi checked it on 27 December 2026.");
    expect(links(html)).toEqual(["https://www.swiggy.com/terms-and-conditions"]);
    expect(buttons(html)).toEqual([]);
  });

  it("fills it in when the email opens", () => {
    expect(links(editor("Swiggy"))).toContain("mailto:support@swiggy.in?subject=Refund%20%26%20ticket&body=Please%20refund%20%E2%82%B92%2C450.");
  });

  it("puts email first, because nobody at the company gets a message on WhatsApp", () => {
    expect(mainButtons(editor("Swiggy", { channel: "whatsapp" }))).toEqual(["Open in email"]);
    // Without an address, the way that the message was written for comes first.
    expect(mainButtons(editor("Tata Play", { channel: "whatsapp" }))).toEqual(["Open in WhatsApp"]);
    expect(mainButtons(editor("Tata Play"))).toEqual(["Open in email"]);
  });

  it("doesn't fill it in for a sample, and says why", () => {
    expect(links(editor("Swiggy", { sample: true })).filter((l) => l.startsWith("mailto:"))[0]).toMatch(/^mailto:\?subject=/);
    expect(text(sendTo("Swiggy", {}, { sample: true }))).toContain("This is a sample, so KalNahi leaves the address out when you open the email. Real people read it.");
    expect(text(sendTo("Swiggy"))).not.toContain("sample");
  });
});

describe("A company that takes calls", () => {
  // "Send to 198" would make people text that number.
  it("says to call, with what its page says about that", () => {
    expect(text(sendTo("Airtel"))).toBe(
      "Call 198 Airtel takes complaints by phone. Use the message as your notes. Calling is free from an Airtel mobile. For broadband, call 121 from your landline. This is from airtel.in , and KalNahi checked it on 27 December 2026."
    );
    expect(text(sendTo("BESCOM"))).toContain("Call 1912 BESCOM takes complaints by phone. Use the message as your notes.");
  });

  it("makes the call the thing to do next, and doesn't open a page where nobody can paste a message", () => {
    const html = editor("Airtel", { channel: "whatsapp" });
    expect(mainButtons(html)).toEqual(["Call 198"]);
    expect(links(html)[0]).toBe("tel:198");
    expect(text(html)).not.toContain("open their page");
    expect(buttons(html)).toContain("Copy");
  });

  it("doesn't call anybody about a sample", () => {
    const html = editor("Airtel", { sample: true });
    expect(links(html).filter((l) => l.startsWith("tel:"))).toEqual([]);
    expect(mainButtons(html)).toEqual(["Open in email"]);
    expect(links(sendTo("Airtel", {}, { sample: true })).filter((l) => l.startsWith("tel:"))).toEqual([]);
  });
});

describe("A company that takes messages in its app or on its page", () => {
  // The RBI Ombudsman asks PhonePe's customers for proof in writing, so the number on the same page is the wrong advice.
  it("says what to do there", () => {
    expect(text(sendTo("PhonePe"))).toBe(
      "Send to The PhonePe app Tap the ? icon on its home screen, pick the topic and paste the message there. This is from phonepe.com , and KalNahi checked it on 27 December 2026."
    );
    expect(text(sendTo("Indian Railways"))).toBe(
      "Send to Rail Madad Paste the message into the form there, or call 139. The form takes no commas and no signs such as ₹. This is from railmadad.indianrailways.gov.in , and KalNahi checked it on 27 December 2026."
    );
    for (const company of ["PhonePe", "Indian Railways"]) expect(mainButtons(editor(company)), company).toEqual(["Copy and open their page"]);
  });
});

describe("A company without an address", () => {
  it("sends people to its own page, with the message in the clipboard", () => {
    const html = editor("IndiGo");
    expect(links(html)[0]).toBe("https://www.goindigo.in/contact-us/feedback.html");
    expect(mainButtons(html)).toEqual(["Copy and open their page"]);
    expect(links(html).filter((l) => l.startsWith("mailto:"))[0]).toMatch(/^mailto:\?subject=/);
  });

  it("says so when it couldn't open the page itself", () => {
    expect(text(sendTo("IndiGo"))).toBe(
      "Send to IndiGo's own page KalNahi has no address for them, only their page on goindigo.in . It couldn't open that page to check it, so have a look before you write."
    );
  });

  it("doesn't put a made-up complaint in front of a real desk", () => {
    expect(text(editor("Apollo Multispeciality Hospital", { sample: true }))).not.toContain("open their page");
    expect(text(sendTo("Apollo Multispeciality Hospital", {}, { sample: true }))).toMatch(
      /have a look before you write\. This is a sample, so please don't write to them or call\. Real people answer there\.$/
    );
  });

  it("writes names that end in s the way people do", () => {
    expect(text(sendTo("Tata Motors", { looking: true }))).toContain("Looking for Tata Motors' own page.");
    expect(text(sendTo("Tata Motors", { search: { status: "nothing", checkedOn: "2026-12-27" } }))).toContain("no page that is surely Tata Motors' own.");
  });
});

describe("A company that KalNahi doesn't know", () => {
  it("offers to look, and says what the agent learns", () => {
    const html = sendTo("Tata Play / Billing");
    expect(text(html)).toBe("Send to KalNahi doesn't know where Tata Play takes complaints. Sarvam's AI agent can look for their own page on the web. It learns the name “Tata Play” and that you have a complaint, and nothing else. Find their page");
    expect(buttons(html)).toEqual(["Find their page"]);
  });

  it("says that it's about a booking when it is", () => {
    const words = text(sendTo("Apollo Clinic / Dr. Kulkarni", {}, { category: "booking_followup" }));
    expect(words).toContain("KalNahi doesn't know where Apollo Clinic takes bookings.");
    expect(words).toContain("It learns the name “Apollo Clinic” and that you have a booking to change, and nothing else.");
    // The list is for complaints, so it doesn't answer this.
    expect(text(sendTo("IndiGo", {}, { category: "booking_followup" }))).toContain("KalNahi doesn't know where IndiGo takes bookings.");
  });

  it("asks for patience while it looks", () => {
    const html = sendTo("Tata Play", { looking: true });
    expect(text(html)).toContain("Looking for Tata Play's own page. This can take half a minute.");
    expect(buttons(html)).toEqual([]);
    expect(html).toContain('aria-live="polite"');
  });

  it("shows whole addresses, so that people can see where a link goes, and asks them to check", () => {
    const html = sendTo("Tata Play", { search: { status: "found", pages: ["https://www.tataplay.com/dth/help/our-nodal-officer", "https://www.tataplay.com/dth/help?from=x"], checkedOn: "2026-12-27" } });
    expect(links(html)).toEqual(["https://www.tataplay.com/dth/help/our-nodal-officer", "https://www.tataplay.com/dth/help?from=x"]);
    expect(text(html)).toBe(
      "Send to tataplay.com/dth/help/our-nodal-officer tataplay.com/dth/help Sarvam's AI agent found this on the web on 27 December 2026. Nobody at KalNahi has checked it, so make sure it's really Tata Play's site before you write there. Never give an OTP or PIN on it."
    );
    expect(html.match(/rel="noopener noreferrer"/g)).toHaveLength(2);
    expect(buttons(html)).toEqual([]);
  });

  // Every visitor gets the sample about the Apollo Clinic, and the search finds a real clinic.
  it("asks people not to write there about a sample", () => {
    const warning = "This is a sample, so please don't write to them or call. Real people answer there.";
    const sample = { category: "booking_followup", sample: true };
    const found: State["search"] = { status: "found", pages: ["https://www.apolloclinic.com/contact-us"], checkedOn: "2026-12-27" };
    expect(text(sendTo("Apollo Clinic / Dr. Kulkarni", { search: found }, sample))).toContain(warning);
    expect(text(sendTo("Apollo Clinic / Dr. Kulkarni", { search: found }, { category: "booking_followup" }))).not.toContain("sample");
    // As long as there is nobody to write to, it would only be in the way.
    expect(text(sendTo("Apollo Clinic / Dr. Kulkarni", {}, sample))).not.toContain("sample");
    expect(text(sendTo("Apollo Clinic / Dr. Kulkarni", { search: { status: "nothing", checkedOn: "2026-12-27" } }, sample))).not.toContain("sample");
  });

  it("says when there is nothing, and what to do then", () => {
    expect(text(sendTo("Zyntavora Dental Clinic", { search: { status: "nothing", checkedOn: "2026-12-27" } }))).toBe(
      "Send to Sarvam's AI agent looked on 27 December 2026 and found no page that is surely Zyntavora Dental Clinic's own. Look for a contact on your bill or receipt."
    );
  });

  it("can be asked again after a search that didn't work", () => {
    const html = sendTo("Tata Play", { error: "The search didn't work this time. Try again." });
    expect(text(html)).toContain("The search didn't work this time. Try again.");
    expect(buttons(html)).toEqual(["Find their page"]);
  });

  it("doesn't offer a search that can't happen", () => {
    const html = sendTo("Tata Play", {}, { canSearch: false });
    expect(text(html)).toBe("Send to KalNahi doesn't know where Tata Play takes complaints. KalNahi can't search the web right now. Look for a contact on your bill, or on the company's own website.");
    expect(buttons(html)).toEqual([]);
    // What was found before is still good.
    expect(links(sendTo("Tata Play", { search: { status: "found", pages: ["https://www.tataplay.com/"], checkedOn: "2026-12-27" } }, { canSearch: false }))).toHaveLength(1);
  });

  it("isn't there when the task names no company", () => {
    expect(sendTo(null)).toBe("");
  });
});

describe("If they don't answer", () => {
  const block = (vendorName: string | null, category: string, completedAt: string | null, stepType = "send_draft") =>
    renderToStaticMarkup(createElement(IfNoAnswer, { taskId: "tsk_1", task: { vendorName, category, amountInr: null }, steps: [{ stepType, completedAt }] }));

  it("says how long they have and where to go then, with no date before the message is out", () => {
    const html = block("HDFC Bank", "refund_dispute", null);
    expect(text(html)).toBe(
      "If they don't answer A bank or a wallet has 30 days to answer. After that: RBI Ombudsman It's free. They ask for proof that you wrote to the bank or wallet first, and you have 90 days to go there. Open cms.rbi.org.in"
    );
    expect(links(html)).toEqual(["https://cms.rbi.org.in/"]);
  });

  it("counts from the day it was sent, and puts the day in the calendar", () => {
    const html = block("Swiggy", "refund_dispute", "2026-12-27T09:30:00.000Z");
    expect(text(html)).toContain("Online shops and apps have a month to settle a complaint. You told them on 27 December. If they haven't answered by 27 January, go here: National Consumer Helpline");
    expect(links(html)).toEqual(["tel:1915", "https://consumerhelpline.gov.in/public/", "/api/tasks/tsk_1/reminder"]);
    expect(text(html)).toContain("Put 27 January in my calendar");
  });

  // 105B often plans a call. Then there is no message to tick off, and the day never came.
  it("counts from the call when that is how they heard of it", () => {
    const html = block("Airtel", "general", "2026-12-27T09:30:00.000Z", "make_call");
    expect(text(html)).toContain(
      "A phone or internet company has 3 days to repair a fault, 7 days for most other complaints, and 4 weeks for one about a bill. You told them on 27 December. If they haven't answered by 3 January, go here: Airtel's appeal desk"
    );
    expect(text(html)).toContain("Put 3 January in my calendar");
    expect(text(block("HDFC Bank", "refund_dispute", "2026-12-27T09:30:00.000Z", "make_call"))).not.toContain("27 December");
  });

  it("calls a week its own advice when no rule says how long", () => {
    expect(text(block("Apollo Hospitals", "health_admin", null))).toContain("Give them a week. After that: National Consumer Helpline");
    expect(text(block("Apollo Hospitals", "health_admin", "2026-12-27T09:30:00.000Z"))).toContain("If they don't answer You told them on 27 December. If they haven't answered by 3 January, go here: National Consumer Helpline");
  });

  it("isn't there for a booking, or when KalNahi can't say", () => {
    expect(block("Apollo Clinic", "booking_followup", null)).toBe("");
    expect(block("Ramesh Kumar", "general", null)).toBe("");
  });
});
