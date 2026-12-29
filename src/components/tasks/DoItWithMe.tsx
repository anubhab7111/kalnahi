"use client";

import { useEffect, useRef } from "react";
import { Check, Undo2 } from "lucide-react";
import { button } from "@/components/ui/button";
import { Struck } from "@/components/ui/Struck";
import { Wave } from "@/components/ui/Wave";
import type { Companion, CompanionState } from "@/lib/companion";
import { cn } from "@/lib/utils";

interface CompanionBarProps {
  state: CompanionState;
  /** The step that they are doing. */
  title: string;
  /** What the app opens for them. */
  opens: "message" | "bill" | "notice" | "receipt" | "document";
  /** A real message is sent. A sample and a paper are only read. */
  toSend: boolean;
  companion: Companion;
}

const nothingHasFocus = () => document.activeElement === document.body;

/** KalNahi keeps somebody company while they do one step. It stays at the bottom, so that they can read the page meanwhile. */
export function CompanionBar({ state, title, opens, toSend, companion }: CompanionBarProps) {
  const { line, said, heard, talking, note, opened, waits, outcome } = state;
  const done = outcome === "done";
  const opening = line === "opening";
  const bar = useRef<HTMLElement>(null);

  // It covers the lower edge of the page. What sticks there has to know how much.
  useEffect(() => {
    const root = document.documentElement.style;
    const height = new ResizeObserver(() => root.setProperty("--bar", `${bar.current?.offsetHeight ?? 0}px`));
    if (bar.current) height.observe(bar.current);
    return () => {
      height.disconnect();
      root.removeProperty("--bar");
    };
  }, []);

  // A pressed button often disappears, and the keyboard's place on the page with it. So the bar takes it over, also when it
  // first appears, because it comes after everything else on the page.
  useEffect(() => {
    if (nothingHasFocus()) bar.current?.focus({ preventScroll: true });
  }, [done]);
  useEffect(
    () => () => {
      const back = document.getElementById("do-it-with-me") ?? document.getElementById("next-step");
      if (nothingHasFocus()) back?.focus({ preventScroll: true });
    },
    []
  );
  return (
    <section ref={bar} tabIndex={-1} aria-label="KalNahi is with you" className="on-plate rise fixed inset-x-0 bottom-0 z-40 bg-plate text-plate-ink">
      <div className="mx-auto max-w-6xl px-4 pb-5 pt-2 sm:px-6">
        <div className="flex items-center gap-3 sm:gap-5">
          <span className="font-bold">KalNahi</span>
          <span className={cn("voice-line relative h-9 flex-1", line === "live" || talking ? "text-white" : "text-plate-2")} data-live={talking} aria-hidden="true">
            <span className="absolute inset-x-0 top-1/2 h-1.5 -translate-y-1/2 bg-current" />
            <Wave bars={48} />
          </span>
          <span className="font-bold">You</span>
          <button type="button" onClick={() => companion.stop()} className={button("onPlate", "md", "ml-1")}>
            {line === "live" ? "Hang up" : "Close"}
          </button>
        </div>

        <div className="mt-2 flex flex-wrap items-end justify-between gap-x-10 gap-y-4">
          <div className="min-w-0 max-w-[60ch] flex-1 basis-80">
            {done ? (
              <p className="text-xl font-bold text-plate-ink-2 [--struck-color:var(--color-white)]">
                <Struck on drawOnMount>
                  {title}
                </Struck>
              </p>
            ) : (
              heard && <p className="truncate text-plate-ink-2">“{heard}”</p>
            )}
            {said && <p className={cn("text-lg font-semibold", done ? "mt-1" : "sm:text-xl")}>{said}</p>}
            <div role="status">
              {opening && <p className="text-lg font-semibold">Opening the line. If your browser asks for the microphone, allow it.</p>}
              {line === "live" && !done && <p className="sr-only">On the line. You can talk to KalNahi.</p>}
              {done && <p className="sr-only">Done: {title}</p>}
              {note && <p className="mt-1 text-plate-ink-2">{note}</p>}
            </div>
          </div>

          {done ? (
            <button type="button" onClick={() => void companion.undo()} className={button("onPlate", "lg")}>
              <Undo2 className="size-5" aria-hidden="true" />
              Undo
            </button>
          ) : (
            !opening && (
              <div className="flex flex-wrap gap-3 max-sm:[&>button]:px-4">
                {opened ? (
                  <button type="button" onClick={() => void companion.done()} className={button(waits ? "onPlate" : "onStop", "lg")}>
                    <Check className="size-5" aria-hidden="true" />
                    {toSend ? "I've sent it" : "I've read it"}
                  </button>
                ) : (
                  <button type="button" onClick={() => companion.open()} className={button(waits ? "onPlate" : "onStop", "lg")}>
                    Open the {opens}
                  </button>
                )}
                <button type="button" onClick={() => void companion.later()} className={button(waits ? "onStop" : "onPlate", "lg")}>
                  Not today
                </button>
              </div>
            )
          )}
        </div>
      </div>
    </section>
  );
}
