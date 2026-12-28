import type { ProblemEvent } from "./eventStream";
import type { WriteEvent } from "./events";

/** What a new note becomes. */
export interface IntakeResult {
  /** What a voice note was heard as. */
  transcribedText: string | null;
  tasks: Array<{ id: string; title: string }>;
  links: Array<{ id: string }>;
}

/** What KalNahi does with a note. Some of it happens at the same time. */
export type IntakeStageName = "listen" | "read" | "plan" | "weigh";

/**
 * What the browser hears while a note is being worked on. The keys of `write`:
 * `heard`, `paper` (what the document says), `fact.<label>` from the document, and for each task
 * `<n>.title`, `<n>.step.<m>` and `<n>.message`.
 */
export type IntakeEvent<Workspace = unknown> =
  | { type: "stage"; stage: IntakeStageName; done: boolean }
  | WriteEvent
  | { type: "done"; result: IntakeResult; workspace: Workspace }
  | ProblemEvent;

/** A plan as single texts, so that only the new words travel. */
export function planTexts(plan: { tasks: Array<{ title: string; steps: string[]; message: string }> }): Record<string, string> {
  return Object.fromEntries(
    plan.tasks.flatMap(({ title, steps, message }, i) => [
      [`${i}.title`, title],
      ...steps.map((step, n) => [`${i}.step.${n}`, step]),
      [`${i}.message`, message],
    ])
  ) as Record<string, string>;
}

/** The other way round, for the screen. */
export function planFromTexts(texts: Record<string, string>): Array<{ title: string; steps: string[]; message: string }> {
  const tasks: Array<{ title: string; steps: string[]; message: string }> = [];
  for (let i = 0; texts[`${i}.title`]; i++) {
    const steps: string[] = [];
    for (let n = 0; texts[`${i}.step.${n}`]; n++) steps.push(texts[`${i}.step.${n}`]!);
    tasks.push({ title: texts[`${i}.title`]!, steps, message: texts[`${i}.message`] ?? "" });
  }
  return tasks;
}
