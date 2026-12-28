"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { flushSync } from "react-dom";
import { ArrowLeft, ChevronDown, Clock } from "lucide-react";
import { AdaptationDiffToast, type AdaptationDiff } from "@/components/adaptive/AdaptationDiffToast";
import { AdaptationTrace } from "@/components/adaptive/AdaptationTrace";
import { describeChange } from "@/components/adaptive/diff";
import { AppHeader } from "@/components/AppHeader";
import { DocumentPanel, documentNoun } from "@/components/tasks/DocumentPanel";
import { CompanionBar } from "@/components/tasks/DoItWithMe";
import { DraftEditor } from "@/components/tasks/DraftEditor";
import { IfNoAnswer } from "@/components/tasks/IfNoAnswer";
import { NextMove } from "@/components/tasks/NextMove";
import { SampleTag } from "@/components/tasks/SampleTag";
import { SecondOpinion, useSecondOpinion } from "@/components/tasks/SecondOpinion";
import { SendTo, useCompanySearch } from "@/components/tasks/SendTo";
import { StepList } from "@/components/tasks/StepList";
import type { Draft, TaskDetail, TaskStep } from "@/components/tasks/types";
import { button } from "@/components/ui/button";
import { Notice } from "@/components/ui/Notice";
import { ProgressLine } from "@/components/ui/ProgressLine";
import { Struck } from "@/components/ui/Struck";
import { otherSideName } from "@/domain/callScripts";
import { companionJob } from "@/domain/companion";
import { recipientFor } from "@/domain/contacts";
import type { SupportedLanguage } from "@/domain/languages";
import { describeLink, percent } from "@/domain/plainLanguage";
import { tellingStep } from "@/domain/reminder";
import { isSample } from "@/domain/samples";
import { useAdaptivePolicy, withTransition } from "@/hooks/useAdaptivePolicy";
import { useCompanion } from "@/hooks/useCompanion";
import { RequestError, postJson, request, requestEvents } from "@/lib/api";
import { playAudioResponse, type SpokenLine } from "@/lib/audio";
import { written } from "@/lib/events";
import type { RewriteEvent } from "@/lib/rewriteEvents";
import { cn, formatDue, formatInr, formatWhen, nowIso } from "@/lib/utils";

type SectionId = "steps" | "document" | "message" | "more";

export default function TaskPage() {
  const { id: taskId } = useParams<{ id: string }>();
  const [data, setData] = useState<TaskDetail | null>(null);
  const [health, setHealth] = useState<{ mockMode: boolean; companion: boolean } | null>(null);
  const [loadError, setLoadError] = useState<{ message: string; missing: boolean } | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [diff, setDiff] = useState<AdaptationDiff | null>(null);
  const [busy, setBusy] = useState(false);
  const [rewriting, setRewriting] = useState("");
  const [tab, setTab] = useState<SectionId>("steps");
  const [unfolded, setUnfolded] = useState<ReadonlySet<SectionId>>(new Set());
  const sectionRefs = useRef<Partial<Record<SectionId, HTMLElement | null>>>({});

  const secondOpinion = useSecondOpinion(taskId);
  const companySearch = useCompanySearch(taskId, data?.companySearch ?? null);
  useAdaptivePolicy(data?.uiPolicy);
  const dismissDiff = useCallback(() => setDiff(null), []);

  const fetchDetail = useCallback(() => request<TaskDetail>(`/api/tasks/${taskId}`), [taskId]);

  const load = useCallback(async () => {
    try {
      const [detail, health] = await Promise.all([
        fetchDetail(),
        request<{ mockMode: boolean; companion: boolean }>("/api/health").catch(() => null),
      ]);
      setLoadError(null);
      setData(detail);
      if (health) setHealth(health);
    } catch (err) {
      setLoadError({
        message: err instanceof Error ? err.message : "This task didn't load.",
        missing: err instanceof RequestError && err.status === 404,
      });
    }
  }, [fetchDetail]);

  useEffect(() => {
    void load();
  }, [load]);

  /** Runs a change on the server, reloads the task, and shows what KalNahi learned from it. */
  async function change(run: () => Promise<{ reason?: string } | null | undefined>) {
    if (!data) return;
    const before = { policy: data.uiPolicy, weights: data.weights };
    setBusy(true);
    setNote(null);
    try {
      const learned = await run();
      const next = await fetchDetail();
      withTransition(() => setData(next));
      if (learned?.reason) {
        setDiff(describeChange(before, { policy: next.uiPolicy, weights: next.weights }, learned.reason));
      }
    } catch (err) {
      setNote(err instanceof Error ? err.message : "That didn't work. Try again.");
    } finally {
      setBusy(false);
      setRewriting("");
    }
  }

  /** The new version is on the page while 105B is still writing it. */
  function rewrite(channel: Draft["channel"], language: SupportedLanguage) {
    const ask = { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ channel, language }) };
    return requestEvents<RewriteEvent>(`/api/tasks/${taskId}/drafts`, ask, (event) => setRewriting((body) => written({ body }, event).body ?? ""));
  }

  function sendFeedback(signalType: "thumbs_up" | "thumbs_down" | "simpler_requested") {
    return change(() => postJson<{ reason: string }>("/api/feedback", { taskId, signalType }));
  }

  async function explainSimpler() {
    await sendFeedback("simpler_requested");
    // Read the recap again straight away, at the calmer pace just learned.
    const line = await postJson<SpokenLine>(`/api/tasks/${taskId}/speak`, { isReplay: false }).catch(() => null);
    if (line) void playAudioResponse(line);
  }

  async function toggleStep(step: TaskStep) {
    if (!data) return;
    const isCompleted = step.isCompleted !== 1;
    // Draw the line at once; the server's answer follows with the next step.
    const ticked = { isCompleted: isCompleted ? 1 : 0, completedAt: isCompleted ? nowIso() : null };
    setData({ ...data, steps: data.steps.map((s) => (s.id === step.id ? { ...s, ...ticked } : s)) });
    try {
      await postJson(`/api/tasks/${taskId}/steps/${step.id}`, { isCompleted }, "PATCH");
      setData(await fetchDetail());
    } catch (err) {
      setData(data);
      setNote(err instanceof Error ? err.message : "That step wasn't saved. Try again.");
    }
  }

  function openSection(section: SectionId) {
    // On a phone the section is hidden until its tab is chosen, and nobody can scroll to something hidden.
    flushSync(() => {
      setTab(section);
      setUnfolded((current) => new Set(current).add(section));
    });
    sectionRefs.current[section]?.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  function putOff() {
    return change(async () => {
      const res = await postJson<{ adaptation: { reason: string } }>(`/api/tasks/${taskId}`, { snooze: true }, "PATCH");
      return res.adaptation;
    });
  }

  const mockMode = health?.mockMode ?? null;
  const withMe = useCompanion({
    taskId,
    demo: mockMode === true,
    steps: data?.steps ?? [],
    page: {
      open: (job) => openSection(job === "message" ? "message" : "document"),
      async setDone(stepId, isCompleted) {
        await postJson(`/api/tasks/${taskId}/steps/${stepId}`, { isCompleted }, "PATCH");
        setData(await fetchDetail());
      },
      postpone: putOff,
    },
  });

  if (loadError) {
    return (
      <>
        <AppHeader mockMode={mockMode} />
        <main className="mx-auto max-w-6xl px-4 py-12 sm:px-6">
          <h1 className="text-3xl">{loadError.missing ? "This task isn't here" : "This task didn't load"}</h1>
          <p className="mt-3 max-w-prose text-lg">
            {loadError.missing
              ? "It may have been erased, or it belongs to another browser. KalNahi keeps tasks only in the browser that made them."
              : loadError.message}
          </p>
          <div className="mt-6 flex flex-wrap gap-3">
            <Link href="/" className={button("primary")}>
              Go to your tasks
            </Link>
            {!loadError.missing && (
              <button type="button" onClick={() => void load()} className={button("quiet")}>
                Try again
              </button>
            )}
          </div>
        </main>
      </>
    );
  }

  if (!data) {
    return (
      <>
        <AppHeader mockMode={mockMode} />
        <main className="mx-auto max-w-6xl px-4 py-12 sm:px-6" role="status" aria-label="Loading the task">
          <div className="blink h-48 border-l-8 border-t-8 border-rule" />
        </main>
      </>
    );
  }

  const { task, steps, memoryCard, uiPolicy, weights } = data;
  const doc = data.documents[0];
  const draft = data.drafts[0];
  const done = steps.filter((s) => s.isCompleted === 1).length;
  const finished = steps.length > 0 && done === steps.length;
  const practiceCalls = data.calls.filter((c) => c.outcomeSummary);
  const guided = uiPolicy.density === "guided";
  const due = formatDue(task.dueDate);
  const contact = recipientFor(task);
  const byPhone = Boolean(contact?.phone);
  const sendStep = tellingStep(steps, byPhone);
  const next = steps.find((s) => s.isCompleted !== 1);
  const job = health?.companion ? companionJob(data) : null;
  const companion = job && next && !withMe.on && {
    demo: mockMode === true,
    onStart() {
      dismissDiff();
      withMe.start(job, next);
    },
  };

  const sections: Array<{ id: SectionId; tab: string; title: string; body: React.ReactNode }> = [
    {
      id: "steps",
      tab: "Steps",
      title: guided ? "All the steps" : "Steps",
      body: (
        <StepList
          steps={steps}
          granularity={uiPolicy.stepGranularity}
          onToggle={(s) => void toggleStep(s)}
        />
      ),
    },
    ...(doc
      ? [
          {
            id: "document" as const,
            tab: "Bill",
            title: `What the ${documentNoun(doc.docType)} says`,
            body: (
              <div className="space-y-10">
                <DocumentPanel doc={doc} />
                <SecondOpinion state={secondOpinion} subject={documentNoun(doc.docType)} heading="h3" />
              </div>
            ),
          },
        ]
      : []),
    ...(draft
      ? [
          {
            id: "message" as const,
            tab: "Message",
            title: byPhone ? "What to say on the phone" : draft.channel === "whatsapp" ? "WhatsApp message to send" : draft.channel === "email" ? "Email to send" : "Letter to send",
            body: (
              <div className="space-y-10">
                <DraftEditor
                  key={draft.id}
                  draft={draft}
                  taskTitle={task.title}
                  busy={busy}
                  rewriting={rewriting}
                  contact={contact}
                  sample={isSample(task)}
                  voiceNote={{ taskId, speaks: weights.preferredLanguage }}
                  onSave={(body) =>
                    change(async () => {
                      const res = await postJson<{ adaptation: { reason: string } }>(`/api/drafts/${draft.id}`, { body }, "PATCH");
                      return res.adaptation;
                    })
                  }
                  onRewrite={(language: SupportedLanguage) =>
                    change(async () => {
                      await rewrite(draft.channel, language);
                      return language === weights.preferredLanguage ? null : { reason: "You switched language, so new drafts, recaps and calls will use it." };
                    })
                  }
                  onRate={(helpful) => void sendFeedback(helpful ? "thumbs_up" : "thumbs_down")}
                  onSent={sendStep ? () => void toggleStep(sendStep) : undefined}
                >
                  <SendTo task={task} sample={isSample(task)} canSearch={mockMode !== true} state={companySearch} />
                </DraftEditor>
                <IfNoAnswer taskId={taskId} task={task} steps={steps} />
              </div>
            ),
          },
        ]
      : []),
  ];

  const secondary = !finished && (
    <div className="mt-5 flex flex-wrap items-center gap-x-5 gap-y-2">
      <button type="button" onClick={() => void explainSimpler()} disabled={busy} className={button("quiet")}>
        Explain simpler
      </button>
      <button type="button" disabled={busy} className={button("text")} onClick={() => void putOff()}>
        Put it off a day
      </button>
      {task.snoozeCount > 0 && (
        <span className="text-ink-2">Put off {task.snoozeCount === 1 ? "once" : `${task.snoozeCount} times`} already</span>
      )}
    </div>
  );

  const more = (
    <div className="space-y-8">
      {data.links.some((l) => l.relatedTask) && (
        <section aria-labelledby="linked-title">
          <h2 id="linked-title" className="text-xl">
            Linked task{data.links.length > 1 ? "s" : ""}
          </h2>
          <ul className="mt-3 space-y-4">
            {data.links.map(
              (link) =>
                link.relatedTask && (
                  <li key={link.id}>
                    <Link href={`/tasks/${link.relatedTask.id}`} className="group block border-l-8 border-t-8 border-ink pl-4 pt-3">
                      <span className="font-semibold group-hover:underline group-hover:decoration-2 group-hover:underline-offset-4">
                        {link.relatedTask.title}
                      </span>
                      <span className="block text-ink-2">
                        {link.relatedTask.status === "done" ? "Finished" : describeLink(link)}
                      </span>
                    </Link>
                  </li>
                )
            )}
          </ul>
        </section>
      )}

      {data.vendorHistory && (
        <section aria-labelledby="history-title">
          <h2 id="history-title" className="text-xl">
            You know {otherSideName(task.vendorName)} already
          </h2>
          <p className="mt-2">
            {data.vendorHistory.count} of your tasks are with them
            {data.vendorHistory.redFlagCount > 0
              ? `, and KalNahi has flagged ${data.vendorHistory.redFlagCount} ${data.vendorHistory.redFlagCount === 1 ? "thing" : "things"} in their papers.`
              : "."}
          </p>
        </section>
      )}

      {practiceCalls.length > 0 && (
        <section aria-labelledby="calls-title">
          <h2 id="calls-title" className="text-xl">
            Practice calls
          </h2>
          <ul className="mt-2 divide-y divide-rule border-y border-rule">
            {practiceCalls.map((call) => (
              <li key={call.id} className="py-3">
                {call.outcomeSummary}
                {call.endedAt && <span className="block text-sm text-ink-2">{formatWhen(call.endedAt)}</span>}
              </li>
            ))}
          </ul>
        </section>
      )}

      {!doc && <SecondOpinion state={secondOpinion} subject="task" heading="h2" />}

      <section aria-labelledby="limits-title">
        <h2 id="limits-title" className="text-xl">
          On calls for this task
        </h2>
        <p className="mt-2">
          Sarvam Prism scores every line the other side says. KalNahi checks with you at{" "}
          <strong className="font-bold">{percent(uiPolicy.confirmThreshold)}</strong> risk and stops at{" "}
          <strong className="font-bold">{percent(uiPolicy.hardBlockThreshold)}</strong>. An OTP or PIN stops the call whatever the score,
          unless they agree to go on without it. So does an app that shows them your screen, such as AnyDesk.
        </p>
      </section>

      <AdaptationTrace policy={uiPolicy} weights={weights} latestReason={data.recentFeedback[0]?.reason} />
    </div>
  );

  return (
    <>
      <AppHeader mockMode={mockMode} />

      <main className={cn("mx-auto px-4 pt-4 sm:px-6", guided ? "max-w-4xl" : "max-w-6xl", withMe.on ? "pb-80" : "pb-24")}>
        <Link href="/" className="inline-flex min-h-11 items-center gap-2 font-semibold hover:underline hover:underline-offset-4">
          <ArrowLeft className="size-5" aria-hidden="true" />
          Your tasks
        </Link>

        <ProgressLine done={done} total={steps.length} className="mt-2" />
        <div className="border-l-8 border-ink pb-1 pl-5 pt-6 sm:pl-8">
          <h1 className="max-w-[24ch] text-3xl sm:text-4xl">
            <Struck on={finished}>{task.title}</Struck>
          </h1>
          <p className="mt-3 flex flex-wrap items-center gap-x-5 gap-y-1 text-lg">
            {isSample(task) && <SampleTag />}
            {task.vendorName && <span>{task.vendorName}</span>}
            {task.amountInr ? <span className="font-bold">{formatInr(task.amountInr)}</span> : null}
            {task.referenceId && <span className="text-ink-2">{task.referenceId}</span>}
            {due && !finished && (
              <span className={cn("inline-flex items-center gap-1.5", due.soon ? "font-bold" : "text-ink-2")}>
                <Clock className="size-5" aria-hidden="true" />
                {due.label}
              </span>
            )}
          </p>
          {!guided && secondary}
        </div>

        {note && (
          <Notice tone="stop" className="mt-6">
            {note}
          </Notice>
        )}

        <div className="mt-8">
          <NextMove
            taskId={taskId}
            steps={steps}
            memory={memoryCard}
            policy={uiPolicy}
            hasDocument={Boolean(doc)}
            companion={companion || null}
            onOpen={openSection}
            onDone={(s) => void toggleStep(s)}
            onReplayed={() =>
              void change(async () => ({ reason: "You replayed the audio, so spoken recaps matter more now and the pace gets calmer." }))
            }
            onSilent={setNote}
          />
          {guided && secondary}
        </div>

        {guided ? (
          <div className="mt-6 space-y-3">
            {sections.map((s) => (
              <details
                key={s.id}
                ref={(el) => {
                  sectionRefs.current[s.id] = el;
                }}
                open={unfolded.has(s.id)}
                onToggle={(e) => {
                  const { open } = e.currentTarget;
                  setUnfolded((current) => {
                    if (current.has(s.id) === open) return current;
                    const next = new Set(current);
                    if (open) next.add(s.id);
                    else next.delete(s.id);
                    return next;
                  });
                }}
                className="group scroll-mt-4 border-t-2 border-ink"
              >
                <summary className="flex min-h-16 list-none items-center justify-between gap-4 text-xl font-bold [&::-webkit-details-marker]:hidden">
                  {s.title}
                  <ChevronDown className="size-7 shrink-0 transition-transform group-open:rotate-180" aria-hidden="true" />
                </summary>
                <div className="pb-8 pt-2">{s.body}</div>
              </details>
            ))}
            <div className="border-t-2 border-ink pt-8">{more}</div>
          </div>
        ) : (
          <>
            <div role="tablist" aria-label="Parts of this task" className="mt-8 flex gap-1 overflow-x-auto border-b border-rule lg:hidden">
              {[...sections.map((s) => ({ id: s.id, label: s.tab })), { id: "more" as const, label: "More" }].map((t) => (
                <button
                  key={t.id}
                  type="button"
                  role="tab"
                  id={`tab-${t.id}`}
                  aria-selected={tab === t.id}
                  aria-controls={`section-${t.id}`}
                  onClick={() => setTab(t.id)}
                  className={cn("min-h-12 shrink-0 border-b-4 px-4 font-semibold", tab === t.id ? "border-ink" : "border-transparent text-ink-2")}
                >
                  {t.label}
                </button>
              ))}
            </div>
            <div className="mt-8 grid gap-x-14 lg:grid-cols-[7fr_4fr]">
              <div className="space-y-14">
                {sections.map((s) => (
                  <section
                    key={s.id}
                    id={`section-${s.id}`}
                    ref={(el) => {
                      sectionRefs.current[s.id] = el;
                    }}
                    aria-labelledby={`title-${s.id}`}
                    className={cn("scroll-mt-4", tab !== s.id && "max-lg:hidden")}
                  >
                    <h2 id={`title-${s.id}`} className="mb-4 text-2xl">
                      {s.title}
                    </h2>
                    {s.body}
                  </section>
                ))}
              </div>
              <aside id="section-more" className={cn(tab !== "more" && "max-lg:hidden")}>
                {more}
              </aside>
            </div>
          </>
        )}
      </main>

      {/* Both belong at the bottom, and together they would cover most of a phone. So this one waits. */}
      <AdaptationDiffToast diff={withMe.on ? null : diff} onDismiss={dismissDiff} />
      {withMe.on && (
        <CompanionBar
          state={withMe.on.state}
          title={withMe.on.step.title}
          opens={withMe.on.job === "message" || !doc ? "message" : documentNoun(doc.docType)}
          toSend={withMe.on.job === "message" && !isSample(task)}
          companion={withMe.companion}
        />
      )}
    </>
  );
}
