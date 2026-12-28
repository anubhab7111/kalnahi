import { afterEach, describe, expect, it, vi } from "vitest";
import { AppError } from "@/lib/errors";
import { eventStream, wantsEvents } from "@/lib/eventStream";
import { readEvents, writer, written, type WriteEvent } from "@/lib/events";

/** The way from Sarvam to the server and on to the browser, in pieces of any size. */

const pieces = (bytes: Uint8Array, size: number) =>
  new ReadableStream<Uint8Array>({
    start(controller) {
      for (let i = 0; i < bytes.length; i += size) controller.enqueue(bytes.slice(i, i + size));
      controller.close();
    },
  });
const all = async (body: ReadableStream<Uint8Array>) => {
  const events: string[] = [];
  for await (const event of readEvents(body)) events.push(event);
  return events;
};

afterEach(() => vi.restoreAllMocks());

describe("Reading events", () => {
  it("puts them together again, wherever the chunks end", async () => {
    const bytes = new TextEncoder().encode(': hello\n\ndata: {"a":"नमस्ते 🙂"}\r\n\r\nevent: x\ndata:one\ndata: two\n\ndata: [DONE]');
    for (const size of [1, 2, 3, 7, 1000]) expect(await all(pieces(bytes, size))).toEqual(['{"a":"नमस्ते 🙂"}', "one\ntwo", "[DONE]"]);
  });

  it("lets go of the connection when nobody reads on", async () => {
    const cancel = vi.fn();
    const body = new ReadableStream<Uint8Array>({ start: (c) => c.enqueue(new TextEncoder().encode("data: 1\n\ndata: 2\n\n")), cancel });
    for await (const event of readEvents(body)) {
      expect(event).toBe("1");
      break;
    }
    expect(cancel).toHaveBeenCalled();
  });
});

describe("Showing what is being written", () => {
  it("sends only what is new, and the browser ends up with the same words", () => {
    const sent: WriteEvent[] = [];
    const show = writer((event) => sent.push(event));
    const states: Array<Record<string, string>> = [{ a: "Get" }, { a: "Get the refund", b: "Namaste" }, { a: "Get the bill", b: "Namaste" }, { a: "Get the bill" }];
    let there: Record<string, string> = {};
    for (const state of states) {
      sent.length = 0;
      show(state);
      there = sent.reduce(written, there);
      expect(Object.fromEntries(Object.entries(there).filter(([, text]) => text))).toEqual(state);
    }
    expect(sent).toEqual([{ type: "write", key: "b", from: 0, text: "" }]);
    show(states.at(-1)!);
    expect(sent).toHaveLength(1);
  });
});

describe("An answer that arrives while it is being made", () => {
  it("is only for whoever asks for it", () => {
    expect(wantsEvents(new Request("http://localhost", { headers: { Accept: "text/event-stream" } }))).toBe(true);
    expect(wantsEvents(new Request("http://localhost"))).toBe(false);
  });

  it("says what went wrong in the same words as an ordinary answer", async () => {
    const res = eventStream<{ type: string }>(async (send) => {
      send({ type: "stage" });
      throw new AppError("UNREADABLE_DOCUMENT", "No text in it.", 422);
    });
    expect(res.headers.get("cache-control")).toContain("no-transform");
    expect((await all(res.body!)).map((e) => JSON.parse(e) as unknown)).toEqual([
      { type: "stage" },
      { type: "problem", status: 422, error: { code: "UNREADABLE_DOCUMENT", message: "No text in it.", retryable: false } },
    ]);
  });

  it("goes on when the browser has left", async () => {
    let finish!: () => void;
    const saved = new Promise<string>((resolve) => {
      const res = eventStream<{ type: string }>(async (send) => {
        await new Promise<void>((r) => (finish = r));
        send({ type: "done" });
        resolve("saved");
      });
      void res.body!.cancel();
    });
    finish();
    expect(await saved).toBe("saved");
  });
});
