import { cn } from "@/lib/utils";

// Fixed heights, so server and browser draw the same wave.
const BARS = Array.from({ length: 88 }, (_, i) => ({
  peak: 0.25 + 0.75 * Math.abs(Math.sin(i * 1.7) * Math.cos(i * 0.61)),
  at: -((i * 137) % 900),
}));

/** What makes the phone line wave. Lies on a `voice-line` with `data-live`, which starts and stops it. */
export function Wave({ bars = BARS.length, className }: { bars?: number; className?: string }) {
  return (
    <span className={cn("absolute inset-0 flex items-center justify-between", className)}>
      {BARS.slice(0, bars).map((bar, i) => (
        <span
          key={i}
          className={cn("voice-bar h-full w-1 bg-current", i % 3 !== 0 && "max-sm:hidden")}
          style={{ "--peak": bar.peak, "--at": `${bar.at}ms` } as React.CSSProperties}
        />
      ))}
    </span>
  );
}
