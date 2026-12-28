import { describe, expect, it } from "vitest";
import { isClosed, partialJson } from "@/lib/partialJson";

/** A plan is shown while 105B is still writing it. Whatever is cut off must not look finished. */

const PLAN = JSON.stringify({
  tasks: [
    { title: "Get the ₹2,450 refund", amountInr: 2450, ok: true, draft: null, steps: [{ title: "Send \"it\"" }] },
    { title: "डेंटिस्ट का समय बदलो", amountInr: -1.5e3, draft: { subject: null, body: "Namaste,\n\nplease\tmove it.\\ 🙂" }, steps: [] },
  ],
  links: [],
  none: {},
});

describe("JSON that is still being written", () => {
  it("is the same as the finished JSON once everything is there", () => {
    expect(partialJson(PLAN)).toEqual({ value: JSON.parse(PLAN), at: null });
    expect(partialJson(`Here it is:\n\`\`\`json\n${JSON.stringify(JSON.parse(PLAN), null, 2)}\n\`\`\``)).toEqual({ value: JSON.parse(PLAN), at: null });
  });

  it("never shows a piece of a word or of an amount, wherever it is cut off", () => {
    const whole = JSON.parse(PLAN) as { tasks: Array<{ title: string; amountInr: number; draft: { body: string } | null }> };
    for (let end = 0; end < PLAN.length; end++) {
      const { value, at } = partialJson(PLAN.slice(0, end));
      expect(at).not.toBeNull();
      const tasks = (value as typeof whole | undefined)?.tasks ?? [];
      tasks.forEach((task, i) => {
        const real = whole.tasks[i]!;
        for (const [now, final] of [[task.title, real.title], [task.draft?.body, real.draft?.body]]) {
          if (now === undefined) continue;
          expect(final!.startsWith(now)).toBe(true);
          expect(now === "" || now === final || /\s/.test(final![now.length]!)).toBe(true);
        }
        if (task.amountInr !== undefined) expect(task.amountInr).toBe(real.amountInr);
      });
    }
  });

  it("knows what is finished", () => {
    const cut = (upTo: string) => partialJson(PLAN.slice(0, PLAN.indexOf(upTo) + upTo.length));
    const writing = cut('"title":"Get the');
    expect(writing.at).toEqual(["tasks", 0, "title"]);
    expect(isClosed(writing, ["tasks", 0, "title"])).toBe(false);
    expect(isClosed(writing, ["tasks", 0])).toBe(false);
    const second = cut('}]},{"title":"');
    expect(isClosed(second, ["tasks", 0])).toBe(true);
    expect(isClosed(second, ["tasks", 1])).toBe(false);
    expect(isClosed(partialJson(PLAN), ["tasks", 1])).toBe(true);
  });

  it("doesn't mind what isn't JSON", () => {
    for (const text of ["", "I can't help with that.", "{", "{{", '{"a" 1}', '{"a": nope, "b": 1}', '{"a": [1 2]}', '{"a": "\\u09', '{"a": "\\q "}']) {
      expect(() => partialJson(text)).not.toThrow();
    }
    expect(partialJson('{"a": nope, "b": 1}').value).toEqual({});
    // Models put real line breaks into a text now and then.
    expect(partialJson('{"a": "one\ntwo"}').value).toEqual({ a: "one\ntwo" });
  });
});
