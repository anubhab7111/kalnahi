# KalNahi — System Architecture

> **Core Principle:** Modular monolith — simple to run and deploy as a single Next.js app, strictly separated internally into **UI**, **Domain Engines**, **Service Adapters**, and **Database Repositories**.

---

## 1. High-Level System Architecture

```mermaid
flowchart TD
    User["User Browser (Desktop / Mobile)"] --> UI["Next.js App Router UI (Adaptive Design Tokens)"]
    UI --> API["Next.js API Route Handlers (Zod Validation + Rate Limit)"]

    subgraph Core["KalNahi Core Domain Layer"]
        Intake["Intake Orchestrator (Voice / Doc / Text)"]
        Decomp["Task Graph Decomposer (Intersecting Tasks)"]
        CallEngine["Live Call Orchestrator (Agent + Rep Sim)"]
        Firewall["Prism Safety Firewall (Risk Gates + Hard Blocks)"]
        Policy["Adaptive Policy Engine (Contextual Feedback Weights)"]
        Drafts["Draft & Action Generator"]
    end

    API --> Core
    Core --> DB[("Drizzle ORM + SQLite / Turso LibSQL")]
    Core --> Factory["Service Adapter Factory (MOCK_MODE Flag)"]

    subgraph Adapters["Isolated External Adapters"]
        Mock["Mock Adapters (Deterministic Fixtures + Simulated Latency)"]
        Live["Sarvam Live Adapters (HTTPS REST, Server-Only Key)"]
    end

    Factory -->|"MOCK_MODE=true"| Mock
    Factory -->|"MOCK_MODE=false"| Live

    Live --> S105["Sarvam 105B (Reasoning, Dialogue & Interpreting)"]
    Live --> Prism["Sarvam Prism (Calibrated Probabilities)"]
    Live --> DocAI["Document AI (Sarvam Vision OCR)"]
    Live --> Speech["Saaras STT + Bulbul TTS"]
    Live --> Mayura["Mayura (Fixed Lines in 9 More Languages)"]
    Live --> Cowork["Cowork Agent (Finds a Company's Own Page)"]
    Live --> Clone["Content Studio (a Message in the Person's Own Voice)"]
    Live --> Voice["Voice Agent (Keeps You Company While You Do a Step)"]
```

---

## 2. Frontend Architecture

### Routes & Pages
- `/` — **Unified KalNahi Workspace:** Clean calm header (session status, `MOCK / LIVE` transparent pill, privacy button), **Omni-Intake Bar** (text + file drop + voice mic), **Task Graph / Memory Cards** list, and 3 starter demo triggers when empty.
- `/tasks/[id]` — **Task Execution Workbench:**
  - *Left/Main Panel:* Decoded document summary, linked intersecting tasks, ordered step checklist, formal dispute/message draft editor (with `👍/👎` & *"Simpler"* quick actions), who the message goes to and what to do if they don't answer (ADR-022), a voice note in the person's own voice (ADR-025), and **"Resume Where You Left Off"** memory card + `Bulbul` audio recap. **"Do it with me"** opens a live voice that stays at the bottom of the page while they do the next step (ADR-024).
  - *Right Panel (tabbed on mobile):* **Adaptive Trace** (collapsible pill explaining *why* KalNahi adapted layout, language, pace & safety strictness).
- `/tasks/[id]/call` — **Live Multilingual Voice Call Studio:**
  - Top bar: call state, language selector (EN / HI / Hinglish / MR / TA), rep mode toggle (*AI Support Rep Simulator* vs *Human Mic*).
  - Center: live transcript with audio playback pills & turn latency badge.
  - Side HUD: **Real-Time `Sarvam Prism` Safety Firewall** showing calibrated probability bars (`sensitive_data_request`, `financial_commitment`, `retention_stall`, `goal_alignment`), green/amber/red status, and **Human Approval Modal** whenever a turn is hard-blocked.
- `/insights` — **Adaptation & Audit Log:** Clean transparency page showing how the user's feedback events shifted policy weights over time + full firewall intervention history.

### Adaptive UI Rendering (No Manual Mode Switch!)
The `GET /api/workspace` and `GET /api/tasks/[id]` responses include the computed `uiPolicy` object derived from the **Adaptive Policy Engine**:
```json
{
  "density": "guided",
  "fontScale": 1.15,
  "autoAudioRecap": true,
  "preferredLanguage": "hi",
  "stepGranularity": "atomic",
  "confirmThreshold": 0.48
}
```
`useAdaptivePolicy` applies this to the whole page: `--font-scale` on `<html>` (every size is in `rem`), `data-density` for letter width and layout, and `stepGranularity` for how much is shown at once. `guided` shows one step and folds the rest away. No manual toggle switches exist anywhere.

### State, Loading, Error & Empty States
- Server Components for initial page hydration + lightweight React client state / hooks (`useIntake`, `useLiveCall`, `usePolicyFeedback`). No heavy global Redux store needed.
- Every async step surfaces domain-meaningful states: *Reading document…* → *Splitting intersecting tasks…* → *Checking safety with Prism…* → *Preparing Hindi audio…*
- Strict Error Boundaries + clear inline retry banners (mic blocked, file rejected, API timeout/credits exhausted).

---

## 3. Backend Architecture & Communication Flow

```mermaid
sequenceDiagram
    participant U as User Browser
    participant A as POST /api/calls/[id]/turn
    participant V as GET /api/voice/[id]
    participant P as Adaptive Policy Engine
    participant Stt as SpeechAdapter (Saaras)
    participant Pr as DecisionAdapter (Prism)
    participant Llm as LlmAdapter (Sarvam 105B)
    participant Tts as SpeechAdapter (Bulbul)
    participant D as Drizzle DB

    U->>A: Rep audio/text + session cookie
    A->>P: Load user policy weights + task stakes
    P-->>A: Thresholds, language, tone, step style
    A->>Stt: Transcribe rep audio (if audio)
    Stt-->>A: Hinglish/regional transcript
    A->>Pr: Evaluate risk probabilities (rep utterance)
    Pr-->>A: sensitive_data=0.96, stall=0.18, financial=0.12
    alt Hard-Block Threshold Exceeded
        A->>D: Log CallTurn (BLOCKED) + FirewallEvent
        A-->>U: 200 OK { status: "BLOCKED", scores, options }
    else Safe / Allowed
        A->>Llm: Draft agent reply with task facts + policy tone
        Llm-->>A: Concise, goal-aligned reply
        A->>Pr: Post-check agent reply (no accidental PII leak)
        Pr-->>A: aligned=0.94, leak_risk=0.02
        A->>D: Save CallTurn + words to speak + FirewallEvent
        A-->>U: 200 OK { status: "SENT", transcript, voice url, scores }
        U->>V: GET the voice (the words are on the screen already)
        V->>Tts: Speak this line (Bulbul)
        Tts-->>V: MP3, while it is still speaking
        V-->>U: The same stream
    end
```

The voice has a request of its own, so the words never wait for it (ADR-021).

### Clean Internal Layers
1. **Route Handlers (`src/app/api/**/route.ts`)** — HTTP parsing, cookie session check, rate limiting, `zod` input validation, consistent error envelopes.
2. **Domain Services (`src/domain/*.ts`)** — Pure business logic (task decomposition rules, `Prism` gate policy, contextual bandit/EMA weight updates, memory card builder, PII redactor). *Zero raw `fetch` calls.*
3. **Adapters (`src/services/sarvam/*.ts`, `src/services/channel/*.ts`, `src/services/storage/*.ts`)** — Typed interfaces with paired `mock` and `live` implementations selected once by `MOCK_MODE`.
4. **Repositories (`src/db/repositories/*.ts`)** — All Drizzle SQL queries isolated here so schema/DB engine changes never leak into domain code.

---

## 4. Adaptive Policy Engine (Honest, Real Contextual Feedback Loop)

Instead of pretending to run GPU RL training in 4.5 days, KalNahi runs a **lightweight, auditable contextual feedback loop** (exponential moving average + bounded policy parameters keyed by `(session_id, task_category)`):

- **Tracked Continuous Weights `[0.0 .. 1.0]`:**
  - `simplicity_pref`: drives summary brevity vs. atomic step-by-step cards & font scale.
  - `voice_pref`: drives automatic spoken readback emphasis (`Bulbul`) & voice pace.
  - `safety_strictness`: lowers `Prism` confirm/block thresholds for high-stakes tasks or cautious users.
  - `assertiveness_pref`: tunes call negotiation style (polite collaborative vs. firm policy-citing).
- **Signal Update Rules (explicit + implicit):**
  - User clicks *"Explain simpler"* or asks clarification → `simplicity_pref += α`
  - User taps `Repeat audio` / prefers mic intake → `voice_pref += α`
  - User edits a draft shorter / clicks `Concise` → `simplicity_pref` shifts toward dense executive style (`compact`)
  - User rejects a risky step or deals with medical/financial PDF → `safety_strictness += α`
  - Task outcome succeeds with firm policy citation vs. polite approach → updates **task-category strategy prior** (`assertiveness_pref`)!
  - Every single weight update inserts a row into `feedback_events` with `before_snapshot`, `after_snapshot`, and human-readable `reason` so the **Adaptation Trace** UI is 100% honest and inspectable.

---

## 5. External API Integration Flow

```mermaid
flowchart LR
    Core["Domain Orchestrator"] --> Ifc["Typed Adapter Interfaces"]
    Ifc -->|"MOCK_MODE=true"| MockSet["Mock Fixture Suite (Realistic EN/HI/MR/TA + OTP Trap)"]
    Ifc -->|"MOCK_MODE=false"| LiveSet["Sarvam Live HTTP Clients (Timeout + Retry + Redacted Logs)"]
    LiveSet --> E1["POST /v2/chat/completions (sarvam-105b / sarvam-105b-conversations)"]
    LiveSet --> E2["POST /v2/systemone (sarvam-prism: noul / choice / score)"]
    LiveSet --> E3["POST /doc-ai/v1/job/parse + /status + /results"]
    LiveSet --> E4["POST /speech-to-text (saaras:v4, codemix) + /text-to-speech/stream (bulbul:v4-flash)"]
    LiveSet --> E5["POST /translate (mayura:v1: modern-colloquial / formal / code-mixed)"]
    LiveSet --> E6["Managed Agents (Cowork): POST /v1/conversations + /v1/responses, then ask until it's done"]
    LiveSet --> E7["Voice Agents: GET .../apps/{id}/url for a signed address, and the browser opens a WebSocket there"]
    LiveSet --> E8["Content Studio, instant voice cloning: POST /voices/clone, one request for each part of a note"]
```

*(All endpoints, model IDs, and headers verified directly against `docs.sarvam.ai` — auth header: `api-subscription-key`, multi-turn cache affinity: `x-session-affinity`. The agents live at `chat.sarvamclaw.sarvam.ai` and take the same key as `Authorization: Bearer`. Voice Agents live at `apps.sarvam.ai` and take a key of their own as `X-API-Key`.)*

---

## 6. Deployment Architecture

```mermaid
flowchart LR
    Dev["Developer Local (MOCK_MODE=true, SQLite file)"] --> GH["GitHub Public Repo (CI: lint + typecheck + vitest)"]
    GH --> Vercel["Vercel Production (Next.js App + API Routes)"]
    Vercel --> Env["Server Env Secrets (SARVAM_API_KEY, SESSION_SECRET, DATABASE_URL)"]
    Vercel --> Turso[("Turso Cloud LibSQL (Free Tier)")]
    Vercel --> Sarvam["Sarvam AI Cloud APIs"]
```

- **Local Development:** `MOCK_MODE=true`, `DATABASE_URL=file:./data/kalnahi.db` — works fully offline in seconds.
- **Staging / Production:** `MOCK_MODE=false`, `DAILY_LIMIT_*` if the daily share should be larger or smaller, `DATABASE_URL=libsql://...`, secrets strictly inside Vercel Environment Variables (never `NEXT_PUBLIC_*`). If the credits run out, the samples and their practice calls go on with the script, and new notes are paused with an honest message (ADR-020).
- **CI/CD:** GitHub Actions runs `tsc --noEmit`, `eslint`, and `vitest` on every push/PR; Vercel auto-deploys `main`.
- **Region:** `vercel.json` runs the API routes in Mumbai (`bom1`), next to the Turso database and Sarvam's servers. Vercel's default is Washington, which sent every database query halfway around the world and back.

---

## 7. Security Architecture (Built In From Day One)

| Threat / OWASP Risk | Mitigation |
| :--- | :--- |
| **Exposed API Keys** | `SARVAM_API_KEY`, `VOICE_AGENT_API_KEY` & `SESSION_SECRET` strictly server-side; the browser only gets a signed address for one conversation (ADR-024); zero `NEXT_PUBLIC_` secrets; `.env*` gitignored; `.env.example` committed cleanly |
| **Cross-Session Data Leak (IDOR)** | Every DB query scopes by `session_id` read from an **HttpOnly, SameSite=Lax, HMAC-signed cookie** (never trusting client-sent `session_id` in body!) |
| **Prompt Injection (Malicious PDF / Rep Script)** | Untrusted document text & rep utterances placed inside delimited prompt roles; `Sarvam Prism` runs as an **independent System-1 firewall** outside the dialogue generator |
| **Sensitive Data Leakage (OTP / Aadhaar / PAN)** | Regex pre-screen + `Prism` semantic gate block outbound sensitive data; apps that show the caller the screen, such as AnyDesk, stop the call (ADR-019); raw uploaded files **never persisted** in V1; PII redactor masks digits in logs |
| **A Voice That Is Recorded Elsewhere** | Sarvam records the line of "Do it with me". The app says so before the microphone opens, doesn't offer it for a bill that only has to be paid, and tells the agent only the step, the company and the amount (ADR-024) |
| **False Contact Details** | Addresses and phone numbers only come from a list that was checked by hand. A page from a web search counts only if its site carries the company's name, and it's shown as unchecked (ADR-022) |
| **A Copied Voice in the Wrong Hands** | Only the voice that has read out the permission is copied, and only for one note. The note begins by saying that AI made it. KalNahi refuses to say anything that asks for more than what is owed, and listens to the finished note before anybody gets it. It stores neither the recording nor the voice (ADR-025) |
| **Malicious File Uploads** | Magic-byte / MIME allowlist (`pdf`, `png`, `jpg`, `webp`), 4 MB hard limit, zero execution/serving of uploaded binaries |
| **SQL Injection / XSS** | Parameterized Drizzle ORM queries only; React JSX escaping; zero `dangerouslySetInnerHTML` |
| **Credit Exhaustion / Abuse** | Per-session sliding-window rate limits on live AI & audio routes + explicit payload length caps + a daily share for the whole site, counted in the database (ADR-020) |
| **CORS / CSRF** | Same-origin App Router routes + `SameSite=Lax` cookie + origin header check on mutating API calls |
