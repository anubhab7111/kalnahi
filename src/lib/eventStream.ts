import { after } from "next/server";
import { problemOf, type Problem } from "./errors";

/** Something went wrong after the answer had begun. Before that, a route answers with an ordinary error. */
export interface ProblemEvent {
  type: "problem";
  error: Problem;
  status: number;
}

/** The browser asks for this. Anybody else gets the whole answer at the end, as ever. */
export const wantsEvents = (req: Request) => req.headers.get("accept")?.includes("text/event-stream") ?? false;

/** An answer that arrives while it is being made. `run` goes on when the browser leaves, so that a note is still saved. */
export function eventStream<E>(run: (send: (event: E) => void) => Promise<void>): Response {
  const encoder = new TextEncoder();
  let open = true;
  let running: Promise<void> = Promise.resolve();
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      const send = (event: E | ProblemEvent) => {
        if (open) controller.enqueue(encoder.encode(`data: ${JSON.stringify(event)}\n\n`));
      };
      running = run(send)
        .catch((err) => send({ type: "problem", ...problemOf(err) }))
        .finally(() => {
          if (open) controller.close();
          open = false;
        });
    },
    cancel() {
      open = false;
    },
  });
  try {
    after(() => running);
  } catch {
    // Outside of a request, as in a test, nothing shuts down early.
  }
  // `no-transform` keeps a compressing proxy from collecting the pieces first.
  return new Response(body, { headers: { "Content-Type": "text/event-stream; charset=utf-8", "Cache-Control": "no-cache, no-transform", "X-Accel-Buffering": "no" } });
}
