/**
 * Server-sent events, both ways: what Sarvam streams to the server, and what the server streams to the browser.
 * Chunks can end anywhere, also in the middle of a line or of a letter.
 */
export async function* readEvents(body: ReadableStream<Uint8Array>): AsyncGenerator<string> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let rest = "";
  let data: string[] = [];
  try {
    for (;;) {
      const { done, value } = await reader.read();
      rest += done ? `${decoder.decode()}\n\n` : decoder.decode(value, { stream: true });
      const lines = rest.split("\n");
      rest = lines.pop() ?? "";
      for (const raw of lines) {
        const line = raw.endsWith("\r") ? raw.slice(0, -1) : raw;
        if (line.startsWith("data:")) data.push(line.slice(line[5] === " " ? 6 : 5));
        else if (line === "" && data.length > 0) {
          yield data.join("\n");
          data = [];
        }
      }
      if (done) return;
    }
  } finally {
    // Whoever reads may stop early. Then nobody needs the rest.
    void reader.cancel().catch(() => undefined);
  }
}

/** What people write to is shown word by word: `text` replaces everything from `from` on. */
export interface WriteEvent {
  type: "write";
  key: string;
  from: number;
  text: string;
}

const sharedStart = (a: string, b: string) => {
  let i = 0;
  while (i < a.length && a[i] === b[i]) i++;
  return i;
};

/** Sends only what is new about some texts that are still being written. An empty text takes one away. */
export function writer(send: (event: WriteEvent) => void) {
  let shown: Record<string, string> = {};
  return (texts: Record<string, string>) => {
    for (const key of new Set([...Object.keys(shown), ...Object.keys(texts)])) {
      const before = shown[key] ?? "";
      const now = texts[key] ?? "";
      if (before === now) continue;
      const from = sharedStart(before, now);
      send({ type: "write", key, from, text: now.slice(from) });
    }
    shown = { ...texts };
  };
}

/** The other end of `writer`. */
export const written = (texts: Record<string, string>, { key, from, text }: WriteEvent): Record<string, string> => ({
  ...texts,
  [key]: (texts[key] ?? "").slice(0, from) + text,
});
