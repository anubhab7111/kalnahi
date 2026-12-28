import type { IntakeStageName } from "@/lib/intakeEvents";
import { cn } from "@/lib/utils";

export interface IntakeStage {
  name: IntakeStageName;
  label: string;
  /** The Sarvam model doing the work. */
  model: string;
}

export type StageState = "waiting" | "working" | "done";

export function stagesFor(input: { voice: boolean; document: boolean }): IntakeStage[] {
  return [
    ...(input.voice ? [{ name: "listen" as const, label: "Listening to your note", model: "Dictate" }] : []),
    ...(input.document ? [{ name: "read" as const, label: "Reading the document", model: "Document AI" }] : []),
    { name: "plan", label: "Splitting it into tasks and writing the messages", model: "Sarvam 105B" },
    { name: "weigh", label: "Weighing what's at stake", model: "Sarvam Prism" },
  ];
}

/** What KalNahi is doing right now, as the server reports it. Two stages can be at work at the same time. */
export function IntakeProgress({ stages, states }: { stages: IntakeStage[]; states: Partial<Record<IntakeStageName, StageState>> }) {
  return (
    <ol aria-label="Progress" className="grid gap-4 sm:auto-cols-fr sm:grid-flow-col sm:gap-1">
      {stages.map(({ name, label, model }) => {
        const state = states[name] ?? "waiting";
        return (
          <li key={name} aria-current={state === "working" ? "step" : undefined}>
            <span className={cn("block h-1.5", state === "waiting" ? "bg-rule" : "bg-ink", state === "working" && "blink")} aria-hidden="true" />
            <span className={cn("mt-2 block pr-4 leading-snug", state === "working" ? "font-semibold" : "text-ink-2")}>{label}</span>
            <span className="block text-sm text-ink-2">{model}</span>
          </li>
        );
      })}
    </ol>
  );
}
