import { and, asc, desc, eq, inArray } from "drizzle-orm";
import { getDb, ensureSchema } from "@/db";
import {
  adaptationProfiles,
  callSessions,
  callTurns,
  documents,
  drafts,
  feedbackEvents,
  firewallEvents,
  memoryCards,
  sessions,
  taskLinks,
  taskSteps,
  tasks,
} from "@/db/schema";
import {
  DEFAULT_POLICY_WEIGHTS,
  applyFeedbackSignal,
  computeUiPolicy,
  type FeedbackSignalType,
  type PolicyWeights,
  type SupportedLanguage,
  type TaskCategory,
} from "@/domain/policyEngine";
import { otherSideName } from "@/domain/callScripts";
import { questionAbout } from "@/domain/contacts";
import { tasksWithSameCompany } from "@/domain/sameCompany";
import { formatInr, newId, nowIso, parseJson } from "@/lib/utils";
import { readSearch, searchFrom } from "./companySearches";

function rowToWeights(row?: typeof adaptationProfiles.$inferSelect): PolicyWeights {
  if (!row) return { ...DEFAULT_POLICY_WEIGHTS };
  return {
    simplicityPref: row.simplicityPref,
    voicePref: row.voicePref,
    safetyStrictness: row.safetyStrictness,
    assertivenessPref: row.assertivenessPref,
    preferredLanguage: row.preferredLanguage as SupportedLanguage,
    sampleCount: row.sampleCount,
  };
}

export async function getPolicyWeights(sessionId: string, category: TaskCategory | "global" = "global"): Promise<PolicyWeights> {
  await ensureSchema();
  const db = getDb();
  const specific = await db
    .select()
    .from(adaptationProfiles)
    .where(and(eq(adaptationProfiles.sessionId, sessionId), eq(adaptationProfiles.taskCategory, category)))
    .limit(1);

  if (specific[0]) return rowToWeights(specific[0]);

  const global = await db
    .select()
    .from(adaptationProfiles)
    .where(and(eq(adaptationProfiles.sessionId, sessionId), eq(adaptationProfiles.taskCategory, "global")))
    .limit(1);

  return rowToWeights(global[0]);
}

export async function recordFeedbackAndAdapt(params: {
  sessionId: string;
  taskId?: string | null;
  category?: TaskCategory | "global";
  signalType: FeedbackSignalType;
  language?: SupportedLanguage;
  editedShorter?: boolean;
}) {
  await ensureSchema();
  const db = getDb();
  const ts = nowIso();
  const targetCat = params.category ?? "global";

  const current = await getPolicyWeights(params.sessionId, targetCat);
  const { nextWeights, reason, signalValue } = applyFeedbackSignal(current, params.signalType, {
    language: params.language,
    editedShorter: params.editedShorter,
  });

  // Update both the specific category profile and global profile (keep global coherent for new tasks)
  for (const cat of new Set<string>(["global", targetCat])) {
    const existing = await db
      .select()
      .from(adaptationProfiles)
      .where(and(eq(adaptationProfiles.sessionId, params.sessionId), eq(adaptationProfiles.taskCategory, cat)))
      .limit(1);

    if (existing[0]) {
      await db
        .update(adaptationProfiles)
        .set({
          simplicityPref: nextWeights.simplicityPref,
          voicePref: nextWeights.voicePref,
          safetyStrictness: nextWeights.safetyStrictness,
          assertivenessPref: nextWeights.assertivenessPref,
          preferredLanguage: nextWeights.preferredLanguage,
          sampleCount: nextWeights.sampleCount,
          updatedAt: ts,
        })
        .where(eq(adaptationProfiles.id, existing[0].id));
    } else {
      await db.insert(adaptationProfiles).values({
        id: newId("prof"),
        sessionId: params.sessionId,
        taskCategory: cat,
        simplicityPref: nextWeights.simplicityPref,
        voicePref: nextWeights.voicePref,
        safetyStrictness: nextWeights.safetyStrictness,
        assertivenessPref: nextWeights.assertivenessPref,
        preferredLanguage: nextWeights.preferredLanguage,
        sampleCount: nextWeights.sampleCount,
        updatedAt: ts,
      });
    }
  }

  if (params.language) {
    await db
      .update(sessions)
      .set({ preferredLanguage: params.language, lastActiveAt: ts })
      .where(eq(sessions.id, params.sessionId));
  }

  const fbId = newId("fb");
  await db.insert(feedbackEvents).values({
    id: fbId,
    sessionId: params.sessionId,
    taskId: params.taskId ?? null,
    signalType: params.signalType,
    signalValue,
    beforeSnapshotJson: JSON.stringify(current),
    afterSnapshotJson: JSON.stringify(nextWeights),
    reason,
    createdAt: ts,
  });

  return {
    feedbackId: fbId,
    before: current,
    after: nextWeights,
    uiPolicy: computeUiPolicy(nextWeights),
    reason,
  };
}

export async function getWorkspaceData(sessionId: string) {
  await ensureSchema();
  const db = getDb();

  const [sessionRows, taskRows, linkRows, memoryRows, stepRows, weights, recentFeedback] = await Promise.all([
    db.select().from(sessions).where(eq(sessions.id, sessionId)).limit(1),
    db.select().from(tasks).where(eq(tasks.sessionId, sessionId)).orderBy(desc(tasks.priorityScore), desc(tasks.updatedAt)),
    db.select().from(taskLinks).where(eq(taskLinks.sessionId, sessionId)),
    db.select().from(memoryCards).where(eq(memoryCards.sessionId, sessionId)),
    db
      .select({ taskId: taskSteps.taskId, isCompleted: taskSteps.isCompleted })
      .from(taskSteps)
      .innerJoin(tasks, eq(taskSteps.taskId, tasks.id))
      .where(eq(tasks.sessionId, sessionId)),
    getPolicyWeights(sessionId, "global"),
    db
      .select()
      .from(feedbackEvents)
      .where(eq(feedbackEvents.sessionId, sessionId))
      .orderBy(desc(feedbackEvents.createdAt))
      .limit(5),
  ]);

  const stepCounts: Record<string, { total: number; done: number }> = {};
  for (const s of stepRows) {
    const entry = stepCounts[s.taskId] ?? { total: 0, done: 0 };
    entry.total += 1;
    if (s.isCompleted === 1) entry.done += 1;
    stepCounts[s.taskId] = entry;
  }

  const maxStakes = taskRows.reduce((m, t) => Math.max(m, t.stakesScore), 0.4);
  const uiPolicy = computeUiPolicy(weights, maxStakes);

  // Counted in code, so nothing here is made up.
  const vendorPatterns: Record<string, { count: number; totalAmount: number; label: string }> = {};
  for (const t of taskRows) {
    const together = tasksWithSameCompany(t, taskRows);
    if (together.length < 2) continue;
    const totalAmount = together.reduce((sum, other) => sum + (other.amountInr ?? 0), 0);
    vendorPatterns[t.id] = {
      count: together.length,
      totalAmount,
      label: `You have ${together.length} tasks with ${otherSideName(t.vendorName)}${totalAmount > 0 ? `, ${formatInr(totalAmount)} in all` : ""}.`,
    };
  }

  return {
    session: sessionRows[0] ?? null,
    weights,
    uiPolicy,
    tasks: taskRows,
    links: linkRows,
    memoryCards: memoryRows,
    stepCounts,
    vendorPatterns,
    recentFeedback,
  };
}

/** The task, if it belongs to this person. */
export async function getTask(sessionId: string, taskId: string) {
  await ensureSchema();
  const rows = await getDb()
    .select()
    .from(tasks)
    .where(and(eq(tasks.id, taskId), eq(tasks.sessionId, sessionId)))
    .limit(1);
  return rows[0] ?? null;
}

export async function getTaskDetail(sessionId: string, taskId: string) {
  const task = await getTask(sessionId, taskId);
  if (!task) return null;
  const db = getDb();
  const question = questionAbout(task);

  const [stepRows, docRows, draftRows, memRows, callRows, allLinks, sessionTasks, weights, taskFeedback, searchRow] =
    await Promise.all([
      db.select().from(taskSteps).where(eq(taskSteps.taskId, taskId)).orderBy(asc(taskSteps.stepOrder)),
      db.select().from(documents).where(eq(documents.taskId, taskId)).orderBy(desc(documents.createdAt)),
      db.select().from(drafts).where(eq(drafts.taskId, taskId)).orderBy(desc(drafts.createdAt)),
      db.select().from(memoryCards).where(eq(memoryCards.taskId, taskId)).limit(1),
      db.select().from(callSessions).where(eq(callSessions.taskId, taskId)).orderBy(desc(callSessions.startedAt)),
      db.select().from(taskLinks).where(eq(taskLinks.sessionId, sessionId)),
      db.select().from(tasks).where(eq(tasks.sessionId, sessionId)),
      getPolicyWeights(sessionId, task.category as TaskCategory),
      db.select().from(feedbackEvents).where(eq(feedbackEvents.sessionId, sessionId)).orderBy(desc(feedbackEvents.createdAt)).limit(6),
      question && readSearch(question),
    ]);

  const relatedLinks = allLinks
    .filter((l) => l.sourceTaskId === taskId || l.targetTaskId === taskId)
    .map((l) => {
      const otherId = l.sourceTaskId === taskId ? l.targetTaskId : l.sourceTaskId;
      const other = sessionTasks.find((t) => t.id === otherId);
      return {
        ...l,
        relatedTask: other ? { id: other.id, title: other.title, category: other.category, status: other.status } : null,
        direction: l.sourceTaskId === taskId ? "outgoing" : "incoming",
      };
    });

  const together = tasksWithSameCompany(task, sessionTasks);
  const papers =
    together.length > 1
      ? await db
          .select({ redFlagsJson: documents.redFlagsJson })
          .from(documents)
          .where(
            inArray(
              documents.taskId,
              together.map((t) => t.id)
            )
          )
      : [];

  return {
    task,
    steps: stepRows,
    documents: docRows,
    drafts: draftRows,
    memoryCard: memRows[0] ?? null,
    calls: callRows,
    links: relatedLinks,
    vendorHistory:
      together.length > 1
        ? {
            count: together.length,
            redFlagCount: papers.reduce((sum, paper) => sum + parseJson<unknown[]>(paper.redFlagsJson, []).length, 0),
          }
        : null,
    companySearch: searchFrom(searchRow),
    weights,
    uiPolicy: computeUiPolicy(weights, task.stakesScore),
    recentFeedback: taskFeedback,
  };
}

export async function getCallDetail(sessionId: string, callSessionId: string) {
  await ensureSchema();
  const db = getDb();
  const callRows = await db
    .select()
    .from(callSessions)
    .where(and(eq(callSessions.id, callSessionId), eq(callSessions.sessionId, sessionId)))
    .limit(1);
  const call = callRows[0];
  if (!call) return null;

  const [turns, events] = await Promise.all([
    db.select().from(callTurns).where(eq(callTurns.callSessionId, callSessionId)).orderBy(asc(callTurns.turnIndex)),
    db.select().from(firewallEvents).where(eq(firewallEvents.callSessionId, callSessionId)).orderBy(desc(firewallEvents.createdAt)),
  ]);

  return { call, turns, firewallEvents: events };
}

export async function getInsightsData(sessionId: string) {
  await ensureSchema();
  const db = getDb();

  const [profiles, feedbacks, audits] = await Promise.all([
    db.select().from(adaptationProfiles).where(eq(adaptationProfiles.sessionId, sessionId)),
    db.select().from(feedbackEvents).where(eq(feedbackEvents.sessionId, sessionId)).orderBy(desc(feedbackEvents.createdAt)).limit(30),
    db.select().from(firewallEvents).where(eq(firewallEvents.sessionId, sessionId)).orderBy(desc(firewallEvents.createdAt)).limit(30),
  ]);

  return { profiles, feedbackEvents: feedbacks, firewallEvents: audits };
}

export async function deleteSessionAllData(sessionId: string) {
  await ensureSchema();
  const db = getDb();
  await db.delete(sessions).where(eq(sessions.id, sessionId));
}
