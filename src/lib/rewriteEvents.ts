import type { ProblemEvent } from "./eventStream";
import type { WriteEvent } from "./events";

/** What the browser hears while a message is being rewritten: its words (`write`, with the key `body`), and then that it is saved. */
export type RewriteEvent = WriteEvent | { type: "done"; draft: { id: string } } | ProblemEvent;
