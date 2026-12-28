import { getTaskDetail } from "@/db/repositories";
import { answerDue, calendarFile } from "@/domain/reminder";
import { AppError, errorResponse } from "@/lib/errors";
import { requireSession } from "@/lib/requestSession";

/** The day to look again, as a file that phones and computers open in their calendar. */
export async function GET(req: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await context.params;
    const detail = await getTaskDetail(await requireSession(), id);
    const due = detail && answerDue(detail.task, detail.steps);
    if (!due) throw new AppError("NOT_FOUND", "There is no day to put in the calendar for this task.", 404);

    const { company, next, dueOn } = due;
    const file = calendarFile({
      id,
      day: dueOn,
      title: `Has ${company} answered?`,
      text: `${detail.task.title}\nIf ${company} hasn't answered, go to ${next.name}${next.phone ? ` (${next.phone})` : ""}: ${next.page}`,
      link: `${new URL(req.url).origin}/tasks/${id}`,
      madeAt: new Date(),
    });
    return new Response(file, {
      headers: {
        "Content-Type": "text/calendar; charset=utf-8",
        // An iPhone opens it in the calendar at once. As an attachment it would only land among the downloads.
        "Content-Disposition": 'inline; filename="kalnahi-reminder.ics"',
        "Cache-Control": "no-store",
      },
    });
  } catch (err) {
    return errorResponse(err);
  }
}
