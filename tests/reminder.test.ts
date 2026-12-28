import { describe, expect, it } from "vitest";
import { answerDue, calendarFile, dayAfter, tellingStep } from "@/domain/reminder";

/** The day to look again. It has to be right in India, and every calendar has to be able to read it. */

describe("The day by which they should have answered", () => {
  it("counts whole days from the day it was sent", () => {
    expect(dayAfter("2026-12-27T09:30:00.000Z", 30)).toBe("2027-01-26");
    expect(dayAfter("2028-02-20T09:30:00.000Z", 15)).toBe("2028-03-06");
  });

  it("goes by the day in India, not by the server's", () => {
    // 1:30 at night on the 28th in India is still the 27th in London, where the clock of the server is.
    expect(dayAfter("2026-12-27T20:00:00.000Z", 7)).toBe("2027-01-04");
    expect(dayAfter("2026-12-27T18:29:59.000Z", 7)).toBe("2027-01-03");
  });
});

describe("The day that the company heard of it", () => {
  const due = (vendorName: string, category: string, steps: Array<[string, string | null]>) =>
    answerDue({ vendorName, category, amountInr: null }, steps.map(([stepType, completedAt]) => ({ stepType, completedAt })));
  const [monday, thursday] = ["2026-12-28T06:00:00.000Z", "2026-12-31T06:00:00.000Z"];

  it("is the day of the message or of the call, whichever came first", () => {
    expect(due("Airtel", "general", [["make_call", monday]])).toMatchObject({ company: "Airtel", toldOn: "2026-12-28", dueOn: "2027-01-04" });
    expect(due("Airtel", "general", [["send_draft", monday]])).toMatchObject({ toldOn: "2026-12-28" });
    expect(due("Airtel", "general", [["send_draft", thursday], ["make_call", monday]])).toMatchObject({ toldOn: "2026-12-28" });
    expect(due("Airtel", "general", [["send_draft", monday], ["make_call", thursday]])).toMatchObject({ toldOn: "2026-12-28" });
  });

  it("isn't the day of a call where the next desk wants to see a letter", () => {
    for (const company of ["HDFC Bank", "Star Health Insurance"]) {
      expect(due(company, "refund_dispute", [["make_call", monday]]), company).toBeNull();
      expect(due(company, "refund_dispute", [["make_call", monday], ["send_draft", thursday]]), company).toMatchObject({ toldOn: "2026-12-31" });
    }
  });

  it("isn't there as long as nobody has told them, whatever else is done", () => {
    expect(due("Airtel", "general", [["review_doc", monday], ["send_draft", null], ["make_call", null], ["confirm_outcome", monday], ["reminder", monday]])).toBeNull();
  });
});

describe("The step that is done once they know", () => {
  const step = (stepType: string, isCompleted = 0) => ({ stepType, isCompleted });
  const [message, call] = [step("send_draft"), step("make_call")];

  it("is the message, and at a company that takes calls it's the call", () => {
    expect(tellingStep([step("review_doc"), call, message], false)).toBe(message);
    expect(tellingStep([step("review_doc"), message, call], true)).toBe(call);
  });

  it("is the message too when the plan has no call left", () => {
    expect(tellingStep([message], true)).toBe(message);
    expect(tellingStep([step("make_call", 1), message], true)).toBe(message);
  });

  it("is never a call that they didn't make", () => {
    expect(tellingStep([call], false)).toBeUndefined();
    expect(tellingStep([step("send_draft", 1), call], false)).toBeUndefined();
    expect(tellingStep([step("review_doc")], true)).toBeUndefined();
  });
});

describe("The calendar file", () => {
  const file = calendarFile({
    id: "tsk_1",
    day: "2026-12-31",
    title: "Has Swiggy answered?",
    text: "Refund, order ORD-99214; ₹2,450.\nIf not: National Consumer Helpline, 1915.",
    link: "https://kalnahi.example/tasks/tsk_1",
    madeAt: new Date("2026-12-27T09:30:05.123Z"),
  });
  const unfolded = file.replace(/\r\n /g, "");

  it("is one event that takes the whole day", () => {
    expect(file.startsWith("BEGIN:VCALENDAR\r\nVERSION:2.0\r\n")).toBe(true);
    expect(file.endsWith("END:VEVENT\r\nEND:VCALENDAR\r\n")).toBe(true);
    expect(file.match(/BEGIN:VEVENT/g)).toHaveLength(1);
    expect(unfolded).toContain("\r\nDTSTART;VALUE=DATE:20261231\r\n");
    // The end is the first day after it, even across the year.
    expect(unfolded).toContain("\r\nDTEND;VALUE=DATE:20270101\r\n");
    expect(unfolded).toContain("\r\nDTSTAMP:20261227T093005Z\r\n");
  });

  it("asks at nine in the morning, because a day without an alarm is easily missed", () => {
    expect(unfolded).toContain("BEGIN:VALARM\r\nACTION:DISPLAY\r\nTRIGGER:PT9H\r\nDESCRIPTION:Has Swiggy answered?\r\nEND:VALARM\r\n");
  });

  it("keeps commas, semicolons and new lines from ending the text early", () => {
    expect(unfolded).toContain("\r\nDESCRIPTION:Refund\\, order ORD-99214\\; ₹2\\,450.\\nIf not: National Consumer Helpline\\, 1915.\r\n");
    expect(unfolded).toContain("\r\nURL:https://kalnahi.example/tasks/tsk_1\r\n");
  });

  it("can't be made to say more than its text", () => {
    const evil = calendarFile({ id: "tsk_1", day: "2026-12-31", title: "A\r\nEND:VEVENT\r\nBEGIN:VEVENT\nX\\", text: "B\rC", link: "https://kalnahi.example/", madeAt: new Date(0) });
    expect(evil.match(/^(BEGIN|END):VEVENT/gm)).toHaveLength(2);
    expect(evil.replace(/\r\n /g, "")).toContain("\r\nSUMMARY:A\\nEND:VEVENT\\nBEGIN:VEVENT\\nX\\\\\r\n");
    expect(evil.replace(/\r\n/g, "")).not.toMatch(/[\r\n]/);
  });

  it("has no line over 75 bytes, and cuts no letter in two", () => {
    const long = calendarFile({ id: "tsk_1", day: "2026-12-31", title: "क्या स्विगी ने जवाब दिया? ".repeat(8), text: "₹".repeat(90), link: "https://kalnahi.example/", madeAt: new Date(0) });
    for (const line of long.split("\r\n")) expect(Buffer.byteLength(line)).toBeLessThanOrEqual(75);
    const whole = long.replace(/\r\n /g, "");
    expect(whole).toContain("₹".repeat(90));
    expect(whole).toContain("क्या स्विगी ने जवाब दिया? ".repeat(8).trimEnd());
  });
});
