import type { LiveLine } from "@/services/sarvam/types";
import type { SpokenLine } from "./audio";

/** What the server answers when somebody presses "Do it with me". */
export interface CompanionStart {
  /** The live line. Null when the buttons have to answer. */
  line: LiveLine | null;
  /** Why there is no live voice, if the server knows. */
  note: string | null;
  greeting: SpokenLine;
  /** What KalNahi says after a button. Null on a live line, where the agent answers. */
  replies: Record<"opened" | "done" | "later", SpokenLine> | null;
}
