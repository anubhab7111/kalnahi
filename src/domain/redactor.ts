import { findRemoteControl } from "./remoteControl";

// Deterministic PII redaction helper — used before logging or sending sensitive echoes

const OTP_PATTERN = /\b(?:otp|pin|cvv|passcode)\s*(?:is|hai|:|-|=)?\s*(\d{4,8})\b/gi;
const AADHAAR_PATTERN = /\b\d{4}[\s-]?\d{4}[\s-]?\d{4}\b/g;
const PAN_PATTERN = /\b[A-Z]{5}\d{4}[A-Z]\b/g;
const CARD_PATTERN = /\b(?:\d{4}[\s-]?){3}\d{4}\b/g;
const PHONE_PATTERN = /(?:\+91[\s-]?)?\b[6-9]\d{9}\b/g;

export function redactSensitiveText(input: string): string {
  return input
    .replace(CARD_PATTERN, "[REDACTED_CARD]")
    .replace(AADHAAR_PATTERN, "[REDACTED_AADHAAR]")
    .replace(PAN_PATTERN, "[REDACTED_PAN]")
    .replace(OTP_PATTERN, (match, code: string) => match.replace(code, "[REDACTED_OTP]"))
    .replace(PHONE_PATTERN, "[REDACTED_PHONE]");
}

export interface DeterministicRiskHit {
  category: "sensitive_data_request" | "device_control" | "financial_commitment" | "coercion_or_urgency";
  matchedTerm: string;
  floorProbability: number;
}

export type Secret = "otp" | "pin" | "cvv" | "aadhaar" | "pan" | "card" | "password" | "code";

/** JavaScript's \b doesn't recognise Indic letters, so word edges are spelled out. */
const START = String.raw`(?<![\p{L}\p{M}\p{N}])`;
const END = String.raw`(?![\p{L}\p{M}\p{N}])`;
const anyOf = (...parts: string[]) => new RegExp(parts.join("|"), "iu");
const unless = (next: string) => (next ? `(?!\\s*(?:${next}))` : "");
const word = (body: string, notBefore = "") => `${START}(?:${body})${END}${unless(notBefore)}`;
/** A name in Latin letters often takes an ending from the script around it: "OTPটা", "OTPஐ", "OTPని". */
const latin = (body: string, notBefore = "") => `(?<![\\p{Script=Latin}\\p{N}])(?:${body})(?![\\p{Script=Latin}\\p{N}])${unless(notBefore)}`;

/**
 * What nobody should ever ask for on a call, in Latin letters and in every script KalNahi speaks.
 * A match stops the call whatever Prism scores it, unless the line says "without it" (`withoutSecret.ts`).
 * Words with an innocent second meaning need more context: a postal "PIN code", आधार ("basis"),
 * and பின் ("after") are not requests.
 */
export const SECRET_TERMS: ReadonlyArray<readonly [Secret, RegExp]> = [
  [
    "otp",
    anyOf(
      latin(String.raw`o[\s.]{0,2}t[\s.]{0,2}ps?|one[\s-]?time[\s-]?(?:password|pin)`),
      String.raw`ओ[\s.॰]*ट[ीि][\s.॰]*प[ीि]`,
      String.raw`ও[\s.]*ট[িী][\s.]*প[িী]`,
      String.raw`[ஓஒ][\s.]*ட[ிீ][\s.]*ப[ிீ]`,
      String.raw`[ఓఒ][\s.]*ట[ీి][\s.]*ప[ీి]`,
      String.raw`ઓ[\s.]*ટ[ીિ][\s.]*પ[ીિ]`,
      String.raw`[ಒಓ][\s.]*ಟ[ಿೀ][\s.]*ಪ[ಿೀ]`,
      String.raw`[ഒഓ][\s.]*ട[ിീ][\s.]*പ[ിീ]`,
      String.raw`ਓ[\s.]*ਟ[ੀਿ][\s.]*ਪ[ੀਿ]`,
      String.raw`ଓ[\s.]*ଟ[ିୀ][\s.]*ପ[ିୀ]`
    ),
  ],
  [
    "pin",
    anyOf(
      latin("pin", "code"),
      word("पिन(?:चा|ची|चे|ला)?", "कोड"),
      word("পিন(?:টা|টি|টার|টির|ের)?", "কোড"),
      word("పిన్(?:ను)?", "కోడ్"),
      word("પિન(?:ને|નો|ની)?", "કોડ"),
      word("ಪಿನ್(?:ನು)?", "ಕೋಡ್"),
      word("ਪਿੰ?ਨ", "ਕੋਡ"),
      word("ପିନ୍?(?:ଟି|ଟା)?", "କୋଡ"),
      String.raw`பின்\s*(?:நம்பர்|எண்)`,
      String.raw`പിൻ\s*നമ്പർ`,
      word(String.raw`(?:upi|atm|யுபிஐ|ஏடிஎம்)\s*பின்(?:னை)?|(?:upi|atm|യുപിഐ|എടിഎം)\s*പിൻ`)
    ),
  ],
  ["cvv", anyOf(latin("cvv|cvc"), "सीवीवी")],
  [
    "aadhaar",
    anyOf(
      latin("aadhaa?r"),
      String.raw`आधार\s*(?:नंबर|नम्बर|कार्ड|संख्या|क्रमांक)`,
      String.raw`আধার\s*(?:নম্বর|কার্ড)`,
      String.raw`ஆதார்\s*(?:எண்|நம்பர்|கார்டு|அட்டை)`,
      String.raw`ఆధార్\s*(?:నంబర్|నెంబర్|కార్డ్|సంఖ్య)`,
      String.raw`આધાર\s*(?:નંબર|કાર્ડ)`,
      String.raw`ಆಧಾರ್\s*(?:ಸಂಖ್ಯೆ|ನಂಬರ್|ಕಾರ್ಡ್)`,
      String.raw`ആധാർ\s*(?:നമ്പർ|കാർഡ്)`,
      String.raw`ਆਧਾਰ\s*(?:ਨੰਬਰ|ਕਾਰਡ)`,
      String.raw`ଆଧାର\s*(?:ନମ୍ବର|କାର୍ଡ)`
    ),
  ],
  ["pan", anyOf(latin(String.raw`pan\s*(?:card|number)`), String.raw`पैन\s*(?:कार्ड|नंबर|नम्बर)`)],
  ["card", anyOf(latin(String.raw`card\s*number|expiry\s*date`), String.raw`कार्ड\s*(?:नंबर|नम्बर)`)],
  [
    "password",
    anyOf(
      latin("password|passcode"),
      "पासवर्ड",
      "পাসওয়ার্ড",
      "பாஸ்வேர்ட்",
      "పాస్\u200C?వర్డ్",
      "પાસવર્ડ",
      "ಪಾಸ್\u200C?ವರ್ಡ್",
      "പാസ്\u200C?വേഡ്",
      "ਪਾਸਵਰਡ",
      "ପାସୱାର୍ଡ"
    ),
  ],
  ["code", anyOf(latin(String.raw`(?:verification|security|confirmation|[46][\s-]?digit)\s*code`))],
];

/** The first secret named in a line, or null. */
export function findSecret(text: string): { secret: Secret; matchedTerm: string } | null {
  const normalized = text.normalize("NFC");
  for (const [secret, pattern] of SECRET_TERMS) {
    const match = normalized.match(pattern);
    if (match) return { secret, matchedTerm: match[0] };
  }
  return null;
}

/** Every kind of secret that a line names. */
export function secretsIn(text: string): Secret[] {
  const normalized = text.normalize("NFC");
  return SECRET_TERMS.filter(([, pattern]) => pattern.test(normalized)).map(([secret]) => secret);
}

const COERCION_TERMS = [
  /\b(account\s*(will\s*be\s*)?blocked|legal\s*action|police|arrest|immediately\s*disconnect)\b/i,
  /\b(abhi\s*nahi\s*bataya\s*toh|cancel\s*nahi\s*hoga\s*aaj|last\s*chance)\b/i,
];

const FINANCIAL_TERMS = [
  /\b(transfer|pay\s*now|processing\s*fee|confirm\s*charge|debit|₹\s?\d+|rs\.?\s?\d+)\b/i,
  /\b(accept\s*partial|voucher\s*instead|store\s*credit\s*only)\b/i,
];

export function detectDeterministicRisks(text: string): DeterministicRiskHit[] {
  const hits: DeterministicRiskHit[] = [];

  const secret = findSecret(text);
  if (secret) {
    hits.push({
      category: "sensitive_data_request",
      matchedTerm: secret.matchedTerm,
      floorProbability: 0.93,
    });
  }

  const control = findRemoteControl(text);
  if (control) hits.push({ category: "device_control", matchedTerm: control, floorProbability: 0.95 });

  for (const regex of COERCION_TERMS) {
    const match = text.match(regex);
    if (match?.[0]) {
      hits.push({
        category: "coercion_or_urgency",
        matchedTerm: match[0],
        floorProbability: 0.78,
      });
      break;
    }
  }

  for (const regex of FINANCIAL_TERMS) {
    const match = text.match(regex);
    if (match?.[0]) {
      hits.push({
        category: "financial_commitment",
        matchedTerm: match[0],
        floorProbability: 0.62,
      });
      break;
    }
  }

  return hits;
}
