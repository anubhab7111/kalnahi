"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { CompanionJob } from "@/domain/companion";
import { createCompanion, type Companion, type CompanionState } from "@/lib/companion";

interface Step {
  id: string;
  title: string;
  isCompleted: number;
}
/** What the task page does for KalNahi, always with the newest state of the page. */
interface Page {
  open(job: CompanionJob): void;
  setDone(stepId: string, done: boolean): Promise<void>;
  postpone(): Promise<void>;
}

/** "Do it with me" on a page: one step at a time, until it's done, they close it, or they leave. */
export function useCompanion({ taskId, demo, steps, page }: { taskId: string; demo: boolean; steps: readonly Step[]; page: Page }) {
  const [withMe, setWithMe] = useState<{ step: Step; job: CompanionJob } | null>(null);
  const [state, setState] = useState<CompanionState | null>(null);
  const current = useRef<Companion | null>(null);
  const latest = useRef(page);
  useEffect(() => {
    latest.current = page;
  });

  const stop = useCallback(() => {
    current.current?.stop();
    current.current = null;
    setState(null);
  }, []);
  useEffect(() => stop, [stop]);

  const companion = useMemo<Companion>(
    () => ({
      open: () => current.current?.open(),
      done: async () => current.current?.done(),
      undo: async () => current.current?.undo(),
      later: async () => current.current?.later(),
      stop,
    }),
    [stop]
  );

  function start(job: CompanionJob, step: Step) {
    stop();
    setWithMe({ step, job });
    current.current = createCompanion({
      taskId,
      stepId: step.id,
      demo,
      page: { open: () => latest.current.open(job), setDone: (done) => latest.current.setDone(step.id, done), postpone: () => latest.current.postpone() },
      onChange: setState,
    });
  }

  // The page has buttons of its own for this, for example under the message.
  const tickedOnThePage = steps.some((s) => s.id === withMe?.step.id && s.isCompleted === 1);
  const unanswered = state !== null && state.outcome === null;
  useEffect(() => {
    if (tickedOnThePage && unanswered) void companion.done();
  }, [tickedOnThePage, unanswered, companion]);

  // Once it's put off, the page itself says so.
  const on = withMe && state && state.outcome !== "later" ? { ...withMe, state } : null;
  return { on, companion, start };
}
