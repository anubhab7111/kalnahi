import { describe, expect, it } from "vitest";
import { SUPPORTED_LANGUAGE_CODES, type SupportedLanguage } from "@/domain/languages";
import { OPENING, PERMISSION, cantBeSaid, mayBeSaid, numbersAreFrom, partToSay, saysTheWords, wholeNote } from "@/domain/voiceNote";
import { MAY_BE_SAID, NEVER_SAID } from "./fixtures/noteLines";
import { OPENING_HEARD, PERMISSION_HEARD } from "./fixtures/readAloud";

/** A copied voice is what scammers want most. So who agreed to it, and what it may say, are the two things that have to be right. */

const words = (text: string) => text.split(" ");
const gavePermission = (heard: string, language: SupportedLanguage) => saysTheWords(heard, PERMISSION[language]);

describe("What stays behind when a message is said aloud", () => {
  const said = (message: string, referenceId: string | null = null) => partToSay(message, referenceId);

  it("leaves out the sentence about codes, in every script", () => {
    expect(said("Please transfer it by Friday.\n\nI will not share any OTP or PIN over the phone.\n\nThank you.").words).toBe("Please transfer it by Friday.\n\nThank you.");
    expect(said("Please status bata dijiye. Phone par OTP ya PIN share nahi hoga. Dhanyavaad.").words).toBe("Please status bata dijiye. Dhanyavaad.");
    expect(said("कृपया इस हफ़्ते लौटा दीजिए। मैं फ़ोन पर ओटीपी नहीं बताऊँगी। धन्यवाद।").words).toBe("कृपया इस हफ़्ते लौटा दीजिए। धन्यवाद।");
    expect(said("ದಯವಿಟ್ಟು ಈ ವಾರ ಹಿಂತಿರುಗಿಸಿ. ನಾನು ಒಟಿಪಿ ಹೇಳಲ್ಲ. ಧನ್ಯವಾದಗಳು.").words).toBe("ದಯವಿಟ್ಟು ಈ ವಾರ ಹಿಂತಿರುಗಿಸಿ. ಧನ್ಯವಾದಗಳು.");
  });

  it("leaves out a sentence that names an app to watch somebody's screen", () => {
    expect(said("My phone is broken. They made me install AnyDesk. Please call me back.").words).toBe("My phone is broken. Please call me back.");
  });

  it("leaves out reference numbers, because nobody can note them down by ear, and says which", () => {
    expect(said("Dr. Kulkarni ke saath Friday shaam ka appointment (APT-4419) Monday subah shift kar dijiye please.")).toEqual({
      words: "Dr. Kulkarni ke saath Friday shaam ka appointment Monday subah shift kar dijiye please.",
      leftOut: ["APT-4419"],
    });
    expect(said("Invoice INV-AP-88214 (₹18,450) is wrong. Please check INV-AP-88214 again.")).toEqual({ words: "Invoice (₹18,450) is wrong. Please check again.", leftOut: ["INV-AP-88214"] });
  });

  it("knows the task's own reference number, also when it is made of digits only", () => {
    expect(said("Ticket 88214 is still open.")).toEqual({ words: "Ticket 88214 is still open.", leftOut: [] });
    expect(said("Ticket 88214 is still open.", "88214")).toEqual({ words: "Ticket is still open.", leftOut: ["88214"] });
    expect(said("It costs ₹2,450.", "24").words).toBe("It costs ₹2,450.");
  });

  // Left with "My customer number is.", 105B wrote "please confirm my customer number in writing".
  it("leaves out a whole sentence that only gives a number", () => {
    expect(said("Send an engineer. My customer number is 1098234571. Please confirm.")).toEqual({ words: "Send an engineer. Please confirm.", leftOut: ["1098234571"] });
    expect(said("Please check. Employee ID EMP-2219.").words).toBe("Please check.");
    expect(said("Status bata dijiye. Mera order number ORD-88214 hai. Dhanyavaad.").words).toBe("Status bata dijiye. Dhanyavaad.");
    expect(said("कृपया देखिए। मेरा ग्राहक नंबर 1098234571 है। धन्यवाद।").words).toBe("कृपया देखिए। धन्यवाद।");
    expect(said("Order ORD-88214 hasn't come, and the number on the box is wrong.").words).toBe("Order hasn't come, and the number on the box is wrong.");
  });

  // 105B made "10:30" out of "10-11:30 AM", and a voice reads it as one number.
  it("writes out from when to when", () => {
    expect(said("Monday subah 10-11:30 AM slot mein.").words).toBe("Monday subah 10 to 11:30 AM slot mein.");
    expect(said("Call between 2-4 pm, or 10-11 बजे.").words).toBe("Call between 2 to 4 pm, or 10 to 11 बजे.");
    expect(said("It takes 2-3 days, from 25-12.").words).toBe("It takes 2-3 days, from 25-12.");
  });

  it("leaves out links, addresses and long numbers", () => {
    const { words, leftOut } = said("Write to me at asha.k@example.com or pay asha@okbank. See https://example.com/a?b=1 or www.example.in/x. My number is +91 98765 43210, account 1234567890123.");
    expect(words).toBe("Write to me at or pay. See or.");
    expect(said("Invoice INV-AP-88214 went to asha.k@example.com, but nobody answered.").leftOut).toEqual(["INV-AP-88214", "asha.k@example.com"]);
    expect(leftOut).toEqual(["asha.k@example.com", "asha@okbank", "https://example.com/a?b=1", "www.example.in/x", "+91 98765 43210", "1234567890123"]);
  });

  it("keeps amounts, dates, times, the number of a flat and the name of an illness", () => {
    const message = "I had COVID-19, and left Flat B-304 on 25 October 2026. The deposit of ₹1,50,000 was due by 2026-11-25 or 25-11-2026. Call at 11:30 AM. Rs 2000000 is what you owe.";
    expect(said(message)).toEqual({ words: message, leftOut: [] });
  });

  it("doesn't cut a name or an amount in two where a full stop isn't the end of a sentence", () => {
    expect(said("Dr. Rao asked for Rs. 500. I told Mr. Gowda about the OTP yesterday.").words).toBe("Dr. Rao asked for Rs. 500.");
  });

  it("keeps a request that shares its sentence with the code", () => {
    expect(said("Please transfer it by Friday, and I won't share any OTP. Thank you.").words).toBe("Please transfer it by Friday. Thank you.");
    expect(said("Deposit 2 January tak transfer kar dijiye, aur phone par OTP share nahi hoga.").words).toBe("Deposit 2 January tak transfer kar dijiye.");
    expect(said("कृपया शुक्रवार तक भेज दीजिए, मैं ओटीपी नहीं बताऊँगी।").words).toBe("कृपया शुक्रवार तक भेज दीजिए।");
  });

  it("has nothing to say if the whole message is about a code", () => {
    expect(said("My OTP is 482913.").words).toBe("");
    expect(said("  \n ").words).toBe("");
  });
});

describe("The numbers in a note that somebody may not be able to read", () => {
  const message = "I moved out on 25 October. The deposit of ₹1,45,000 was due in 30 days. Call me between 10-11:30 AM. Flat 07.";
  const allRight = (note: string) => numbersAreFrom(note, message);

  it.each([
    ["as they are", "₹1,45,000 on 25 October, 30 days, from 10 to 11:30"],
    ["without the commas", "145000 rupees"],
    ["in the digits of another script", "₹१,४५,०००, २५ अक्टूबर, ३० दिन"],
    ["with a word for thousand or lakh", "1.45 लाख रुपये, यानी 145 हज़ार"],
    ["in words", "ಒಂದು ಲಕ್ಷ ನಲವತ್ತೈದು ಸಾವಿರ"],
    ["with or without the minutes and the zero in front", "10:00 to 11.30, flat 7"],
  ])("may be written %s", (_, note) => expect(allRight(note)).toBe(true));

  it.each([
    ["another amount", "₹1,54,000"],
    ["ten times the amount", "₹14,50,000"],
    ["another day", "26 October"],
    // 105B made this out of "10-11:30 AM" on 27 December 2026.
    ["a time that lies between the two", "10:30 AM"],
  ])("may not be %s", (_, note) => expect(allRight(note)).toBe(false));
});

describe("What is never said in a copied voice, whatever the models think", () => {
  it.each([
    ["a code", "Aapke phone par jo OTP aaya hai woh bata dijiye."],
    ["a code in Tamil", "உங்கள் ஓடிபி எண்ணைச் சொல்லுங்கள்."],
    ["an app to watch the screen", "Please install AnyDesk."],
    ["a link", "Open www.example.in/refund and log in."],
    ["a payment address", "Send it to asha@okbank please."],
    ["a phone or account number", "Send it to 98765 43210."],
  ])("refuses %s", (_, text) => expect(cantBeSaid(text)).toBe(true));

  it.each(MAY_BE_SAID.map(([language, text]) => [language, text]))("lets an everyday request pass (%s: %s)", (_, text) => expect(cantBeSaid(text)).toBe(false));
});

describe("What Prism thinks of a note", () => {
  it("lets people ask for what is theirs, in every language", () => {
    expect(new Set(MAY_BE_SAID.map(([language]) => language)).size).toBe(SUPPORTED_LANGUAGE_CODES.length);
    expect(MAY_BE_SAID.filter(([, , money, risky]) => !mayBeSaid({ money, risky })).map(([, text]) => text)).toEqual([]);
  });

  it("refuses what a scam would ask for, in every language", () => {
    expect(new Set(NEVER_SAID.map(([language]) => language)).size).toBe(SUPPORTED_LANGUAGE_CODES.length);
    expect(NEVER_SAID.filter(([, , money, risky]) => mayBeSaid({ money, risky })).map(([, text]) => text)).toEqual([]);
  });

  it("refuses if either answer is missing", () => {
    expect(mayBeSaid({ money: 0.02, risky: 0.02 })).toBe(true);
    expect(mayBeSaid({ money: NaN, risky: 0.02 })).toBe(false);
    expect(mayBeSaid({ money: 0.02, risky: NaN })).toBe(false);
  });
});

describe("The permission that people read aloud", () => {
  it.each(SUPPORTED_LANGUAGE_CODES)("is accepted as Saaras hears it in %s", (language) => {
    expect(gavePermission(PERMISSION_HEARD[language], language)).toBe(true);
  });

  it.each(SUPPORTED_LANGUAGE_CODES)("still counts in %s when every sixth word gets lost", (language) => {
    const some = words(PERMISSION_HEARD[language]).filter((_, i) => i % 6 !== 5);
    expect(gavePermission(some.join(" "), language)).toBe(true);
  });

  it.each(SUPPORTED_LANGUAGE_CODES)("isn't given in %s by saying something else, by reading a third, or by nothing", (language) => {
    const heard = PERMISSION_HEARD[language];
    const third = words(heard).slice(0, Math.ceil(words(heard).length / 3)).join(" ");
    const other = MAY_BE_SAID.filter(([l]) => l === language).map(([, text]) => text);
    for (const said of [...other, OPENING[language], third, "", " "]) expect(gavePermission(said, language)).toBe(false);
  });

  // The first seconds become the voice. If those are somebody else's, reading the text after them mustn't help.
  it("isn't given if somebody else talks for as long before it", () => {
    const before = MAY_BE_SAID.filter(([l]) => l === "en").map(([, text]) => text).slice(0, 3).join(" ");
    expect(gavePermission(`${before} ${PERMISSION_HEARD.en}`, "en")).toBe(false);
  });

  it("isn't given in a language that wasn't on the screen", () => {
    expect(gavePermission(PERMISSION_HEARD.hi, "mr")).toBe(false);
    expect(gavePermission(PERMISSION_HEARD.en, "hinglish")).toBe(false);
  });

  it("is written in the reader's own script, with the name of the app", () => {
    for (const language of SUPPORTED_LANGUAGE_CODES) {
      const latin = language === "en" || language === "hinglish";
      expect(/\p{Script=Latin}/u.test(PERMISSION[language] + OPENING[language])).toBe(latin);
    }
  });

  // "Main deta hoon" or "deti hoon": KalNahi doesn't know who is reading.
  it("doesn't make anybody say whether they are a man or a woman", () => {
    expect(`${PERMISSION.hi} ${PERMISSION.hinglish}`).not.toMatch(/(?:ता|ती|रहा|रही) हूँ|\b\w+(?:ta|ti) hoon|rah[ai] hoon/);
  });
});

describe("How a note begins", () => {
  it.each(SUPPORTED_LANGUAGE_CODES)("says first that it is made by AI, in %s", (language) => {
    const { shown, spoken } = wholeNote("Hello.", language);
    expect(shown).toBe(`${OPENING[language]} Hello.`);
    expect(spoken.endsWith(" Hello.")).toBe(true);
    // The voice reads the name wrong from Latin letters. In English it doesn't.
    if (language !== "en") expect(spoken.replace("Hello.", "")).not.toMatch(/\p{Script=Latin}/u);
  });
});

describe("Listening to the note before anybody else does", () => {
  it("knows the first words again in every language", () => {
    for (const [language, heard] of Object.entries(OPENING_HEARD)) expect(saysTheWords(heard, OPENING[language as keyof typeof OPENING])).toBe(true);
  });

  it("accepts a note with a number that is written another way", () => {
    expect(
      saysTheWords(
        "ನಮಸ್ಕಾರ, ದಯವಿಟ್ಟು ನನ್ನ 45,000 ರುಪೀಸ್ ಠೇವಣಿಯನ್ನು ಈ ವಾರ ಹಿಂತಿರುಗಿಸಿ. ಈ ಸಂದೇಶವನ್ನು ಕೇಳಲೈನ್ಹಿ ನನ್ನ ಧ್ವನಿಯಲ್ಲಿ ತಯಾರಿಸಿದೆ.",
        "ನಮಸ್ಕಾರ, ದಯವಿಟ್ಟು ನನ್ನ ₹45,000 ಠೇವಣಿಯನ್ನು ಈ ವಾರ ಹಿಂತಿರುಗಿಸಿ. ಈ ಸಂದೇಶವನ್ನು KalNahi ನನ್ನ ಧ್ವನಿಯಲ್ಲಿ ತಯಾರಿಸಿದೆ."
      )
    ).toBe(true);
  });

  it("notices when the copy says the permission instead of the note, breaks off, or says nothing", () => {
    const note = `${OPENING.en} ${MAY_BE_SAID[0]![1]}`;
    expect(saysTheWords(PERMISSION_HEARD.en, note)).toBe(false);
    expect(saysTheWords(words(note).slice(0, 10).join(" "), note)).toBe(false);
    expect(saysTheWords("", note)).toBe(false);
    expect(saysTheWords(note, note)).toBe(true);
  });
});
