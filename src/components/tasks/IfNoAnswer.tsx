import { CalendarPlus } from "lucide-react";
import { button } from "@/components/ui/button";
import { nextStepFor, type Complaint } from "@/domain/contacts";
import { answerDue } from "@/domain/reminder";
import { formatDay, siteOf } from "@/lib/utils";

interface IfNoAnswerProps {
  taskId: string;
  task: Complaint;
  steps: ReadonlyArray<{ stepType: string; completedAt: string | null }>;
}

const link = "inline-flex min-h-11 items-center font-semibold underline decoration-2 underline-offset-4 hover:decoration-board-deep";

/** How long the company has, and the official place to go to after that. The day itself appears once the company knows. */
export function IfNoAnswer({ taskId, task, steps }: IfNoAnswerProps) {
  const next = nextStepFor(task);
  if (!next) return null;
  const due = answerDue(task, steps);
  const wait = [
    next.rule ?? (!due && "Give them a week."),
    due ? `You ${due.byPhone ? "called them" : "sent it"} on ${formatDay(due.toldOn)}. If they haven't answered by ${formatDay(due.dueOn)}, go here:` : "After that:",
  ];
  return (
    <section aria-labelledby="no-answer-title">
      <h3 id="no-answer-title" className="text-xl">
        If they don&apos;t answer
      </h3>
      <p className="mt-1 max-w-prose">{wait.filter(Boolean).join(" ")}</p>
      <div className="mt-3 border-l-8 border-t-8 border-ink pl-4 pt-3">
        <p className="text-lg font-bold">{next.name}</p>
        <p className="max-w-prose text-ink-2">{next.about}</p>
        <p className="flex flex-wrap gap-x-6">
          {next.phone && (
            <a href={`tel:${next.phone}`} className={link}>
              Call {next.phone}
            </a>
          )}
          <a href={next.page} target="_blank" rel="noopener noreferrer" className={link}>
            Open {siteOf(next.page)}
          </a>
        </p>
      </div>
      {due && (
        <a href={`/api/tasks/${taskId}/reminder`} className={button("quiet", "md", "mt-4")}>
          <CalendarPlus className="size-5" aria-hidden="true" />
          Put {formatDay(due.dueOn)} in my calendar
        </a>
      )}
    </section>
  );
}
