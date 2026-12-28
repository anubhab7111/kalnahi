import { asc, desc, eq } from "drizzle-orm";
import { getDb } from "@/db";
import { documents, drafts, taskSteps } from "@/db/schema";
import { companionFacts, companionJob } from "@/domain/companion";
import { AppError } from "@/lib/errors";
import { getTask } from "./index";

/** The step that KalNahi keeps somebody company with. It has to be the next one, because that is what their screen shows. */
export async function companionStep(sessionId: string, taskId: string, stepId: string) {
  const task = await getTask(sessionId, taskId);
  if (!task) throw new AppError("NOT_FOUND", "Task not found.", 404);
  const db = getDb();
  const [steps, written, papers] = await Promise.all([
    db.select().from(taskSteps).where(eq(taskSteps.taskId, taskId)).orderBy(asc(taskSteps.stepOrder)),
    db.select({ id: drafts.id }).from(drafts).where(eq(drafts.taskId, taskId)).limit(1),
    db.select({ docType: documents.docType }).from(documents).where(eq(documents.taskId, taskId)).orderBy(desc(documents.createdAt)).limit(1),
  ]);
  const job = companionJob({ task, steps, drafts: written, documents: papers });
  const next = steps.find((s) => s.isCompleted !== 1);
  if (!job || next?.id !== stepId) throw new AppError("INVALID_INPUT", "KalNahi can't keep you company with this step.", 400);
  return { task, title: next.title, facts: companionFacts(job, task, papers[0]?.docType) };
}
