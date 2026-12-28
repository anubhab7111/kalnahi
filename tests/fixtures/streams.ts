import { readEvents } from "@/lib/events";

/** 105B's answer as Sarvam streams it, a few letters at a time. `pause` runs before each piece, `end` instead of the last one. */
export function streamed(text: string, { size = 7, pause, breaksOff = false }: { size?: number; pause?: (soFar: string) => Promise<void> | void; breaksOff?: boolean } = {}): Response {
  const encoder = new TextEncoder();
  const event = (data: unknown) => encoder.encode(`data: ${JSON.stringify(data)}\n\n`);
  const body = new ReadableStream<Uint8Array>({
    async start(controller) {
      controller.enqueue(event({ choices: [{ delta: { role: "assistant", content: null }, finish_reason: null }] }));
      for (let i = 0; i < text.length; i += size) {
        await pause?.(text.slice(0, i));
        controller.enqueue(event({ choices: [{ delta: { content: text.slice(i, i + size) }, finish_reason: null }] }));
      }
      if (!breaksOff) {
        controller.enqueue(event({ choices: [{ delta: {}, finish_reason: "stop" }] }));
        controller.enqueue(event({ choices: [], usage: { completion_tokens: 1 } }));
        controller.enqueue(encoder.encode("data: [DONE]\n\n"));
      }
      controller.close();
    },
  });
  return new Response(body, { headers: { "Content-Type": "text/event-stream" } });
}

/** Every event that a route sent. */
export async function eventsOf<E = Record<string, unknown>>(res: Response): Promise<E[]> {
  const events: E[] = [];
  for await (const data of readEvents(res.body!)) events.push(JSON.parse(data) as E);
  return events;
}
