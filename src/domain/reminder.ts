import { indiaDay } from "@/lib/utils";
import { otherSideName } from "./callScripts";
import { contactFor, nextStepFor, type Complaint, type NextStep } from "./contacts";

const DAY_MS = 86_400_000;

/** The day in India so many days after a moment, such as "2027-01-26". */
export function dayAfter(iso: string, days: number): string {
  return indiaDay(new Date(Date.parse(iso) + days * DAY_MS));
}

interface Step {
  stepType: string;
  completedAt: string | null;
}

interface AnswerDue {
  company: string;
  next: NextStep;
  /** The day that the company heard of it. */
  toldOn: string;
  dueOn: string;
}

/** Once the company has the message or the call: by which day it should have answered, and where to go if it didn't. */
export function answerDue(task: Complaint, steps: readonly Step[]): AnswerDue | null {
  const next = nextStepFor(task);
  const company = contactFor(task.vendorName)?.name ?? otherSideName(task.vendorName);
  if (!next || !company) return null;
  const told = steps
    .flatMap(({ stepType, completedAt }) => (completedAt && (stepType === "send_draft" || (stepType === "make_call" && !next.inWriting)) ? [completedAt] : []))
    .sort()[0];
  return told ? { company, next, toldOn: dayAfter(told, 0), dueOn: dayAfter(told, next.waitDays) } : null;
}

/** The open step that is done once they know. At a company that takes calls, that is the call. */
export function tellingStep<S extends { stepType: string; isCompleted: number }>(steps: readonly S[], byPhone: boolean): S | undefined {
  const open = (stepType: string) => steps.find((s) => s.stepType === stepType && s.isCompleted !== 1);
  return (byPhone ? open("make_call") : undefined) ?? open("send_draft");
}

const escaped = (text: string) => text.trim().replace(/[\\;,]/g, "\\$&").replace(/\r\n|\r|\n/g, "\\n");

/** A line may hold 75 bytes. What is over goes to the next one, after a space. */
function folded(line: string): string {
  const encoder = new TextEncoder();
  let out = "";
  let room = 75;
  for (const letter of line) {
    const size = encoder.encode(letter).length;
    if (size > room) {
      out += "\r\n ";
      room = 74;
    }
    out += letter;
    room -= size;
  }
  return out;
}

/** A calendar file (RFC 5545) with one event that takes the whole day and asks at nine in the morning. */
export function calendarFile(event: { id: string; day: string; title: string; text: string; link: string; madeAt: Date }): string {
  const date = (day: string) => day.replace(/-/g, "");
  const dayBehind = new Date(Date.parse(event.day) + DAY_MS).toISOString().slice(0, 10);
  const title = escaped(event.title);
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//KalNahi//Reminder//EN",
    "BEGIN:VEVENT",
    `UID:${event.id}-${event.day}@kalnahi`,
    `DTSTAMP:${event.madeAt.toISOString().replace(/[-:]|\.\d+/g, "")}`,
    `DTSTART;VALUE=DATE:${date(event.day)}`,
    `DTEND;VALUE=DATE:${date(dayBehind)}`,
    `SUMMARY:${title}`,
    `DESCRIPTION:${escaped(event.text)}`,
    `URL:${event.link}`,
    // It's something to look at, so the day still counts as free.
    "TRANSP:TRANSPARENT",
    "BEGIN:VALARM",
    "ACTION:DISPLAY",
    "TRIGGER:PT9H",
    `DESCRIPTION:${title}`,
    "END:VALARM",
    "END:VEVENT",
    "END:VCALENDAR",
  ];
  return lines.map((line) => `${folded(line)}\r\n`).join("");
}
