import { cn } from "@/lib/utils";

interface SegmentsProps<T extends string> {
  /** What is chosen here, for a screen reader. */
  legend: string;
  name: string;
  options: ReadonlyArray<{ value: T; label: string }>;
  value: T;
  onChange: (value: T) => void;
  disabled?: boolean;
  className?: string;
}

/** Two or three short choices next to each other, with one of them on. */
export function Segments<T extends string>({ legend, name, options, value, onChange, disabled, className }: SegmentsProps<T>) {
  return (
    <fieldset disabled={disabled} className={cn("inline-flex flex-wrap rounded-md bg-wash p-1", className)}>
      <legend className="sr-only">{legend}</legend>
      {options.map((option) => (
        <label
          key={option.value}
          className={cn(
            "flex min-h-10 cursor-pointer items-center rounded-sm px-3 font-semibold sm:px-4 has-focus-visible:outline-3 has-focus-visible:outline-offset-2 has-focus-visible:outline-ink",
            value === option.value ? "bg-ink text-white" : "text-ink-2 hover:text-ink"
          )}
        >
          <input type="radio" name={name} value={option.value} checked={value === option.value} onChange={() => onChange(option.value)} className="sr-only" />
          {option.label}
        </label>
      ))}
    </fieldset>
  );
}
