# The Live Voice Behind "Do it with me"

KalNahi can stay on the line while somebody sends a message or reads a paper. The voice is an agent in Sarvam Voice Agents. What it knows and what it may say comes from this repo: `src/domain/companion.ts` writes a briefing for every conversation. The agent only follows it, so it has to be set up once (ADR-024).

## 1. Set up the agent

Open the agent in Sarvam's dashboard and change these three tabs. Then **commit** the version. New conversations use the latest committed version by themselves.

**Variables.** Add an input variable called `briefing` with an empty default value, and leave the switch that sends it to the LLM on. Remove the input variables and the output variables that aren't used, such as `user_name` and `call_summary`.

**Instructions.** Replace everything with this text. `@briefing` has to be the variable itself: type `@` and choose it from the list.

> You are KalNahi. Follow this briefing exactly. It is about one person and one small step: @briefing
>
> If the briefing is empty, say that something went wrong and that the buttons on the screen still work, and end the call.

**Settings.**

| Setting | Set it to | Why |
|---|---|---|
| Languages allowed | All eleven: Hindi, English, Bengali, Gujarati, Kannada, Malayalam, Marathi, Odia, Punjabi, Tamil, Telugu | The line starts in the person's language, and Sarvam only takes one from this list |
| Nudge quiet callers | Off | People are quiet while they read. The agent would ask whether they are still there, and then hang up |
| Let callers interrupt | On | People can talk over KalNahi |
| Max call length | 3 minutes | The app closes every line just before the third minute is over. This also works if the browser is gone |
| Protect sensitive info | On | Hides phone numbers and email addresses in Sarvam's logs |
| Speaking speed | About `1.0x` | A calm voice, for people who have put something off |

## 2. Decide how long Sarvam keeps the recordings

Sarvam records every conversation and keeps it until the workspace's Owner sets a period: **Settings → Workspace → Data policy → Product overrides → Voice Agents**. Choose the shortest one. Voice Agents don't offer "No retention". The period only counts for new recordings, so set it before other people use the voice.

"Erase everything" in KalNahi can't reach these recordings. The app says so before the microphone opens.

## 3. Test it

Put the four settings below into your own `.env`, start the app, and open a task whose next step is a message. Press **Do it with me** and check:

1. Say "haan". The message opens on the screen.
2. Say "aap hi bhej do" ("you send it"). The voice has to say that only you can send it. If it ever says that it has sent something, don't put it on the live site.
3. Say "ho gaya". The step is crossed out, and the line closes after a goodbye.
4. Start again with another task and say "nahi yaar, aaj nahi, kal". The voice offers something smaller, and the line stays open for your answer. After a second no it says goodbye, and "Not today" stands out.

## 4. Give the live site the settings

| Name | What it is |
|---|---|
| `VOICE_AGENT_API_KEY` | A key for Voice Agents. It isn't the same as `SARVAM_API_KEY`, and it never leaves the server |
| `VOICE_AGENT_APP_ID` | The agent |
| `ORG_ID` | The organization at Sarvam |
| `WORKSPACE_ID` | The workspace that the agent is in |

The button only appears when all four are there. In the demo it's always there, and KalNahi's lines are answered with buttons.

## What it costs

₹3.50 for every minute that starts. A line takes at most 3 minutes, so ₹10.50. The whole site opens at most 12 a day (`DAILY_LIMIT_COMPANIONS`), so ₹126 a day. After that the buttons answer. With `DAILY_LIMIT_COMPANIONS=0` there is no live voice.
