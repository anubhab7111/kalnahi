import { describe, expect, it } from "vitest";
import { SUPPORTED_LANGUAGE_CODES, type SupportedLanguage } from "@/domain/languages";
import { OPENING, PERMISSION, cantBeSaid, endsLike, gavePermission, inParts, mayBeSaid, namesEveryAmount, numbersAreFrom, partToSay, sameNote, saysTheNote, wholeNote } from "@/domain/voiceNote";
import { MAY_BE_SAID, NEVER_SAID } from "./fixtures/noteLines";
import { AI_HEARD, AMOUNTS_HEARD, IN_HINDI_LETTERS, NOTES_HEARD, OPENING_HEARD, PERMISSION_HEARD } from "./fixtures/readAloud";

/** A copied voice is what scammers want most. So who agreed to it, and what it may say, are the two things that have to be right. */

const words = (text: string) => text.split(" ");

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

  it("may be written out when the message has them short", () => {
    expect(numbersAreFrom("45,000 रुपये", "Give me my 45k back")).toBe(true);
    expect(numbersAreFrom("₹1,50,000", "It is ₹1.5 lakh")).toBe(true);
    expect(numbersAreFrom("₹4,500", "Give me my 45k back")).toBe(false);
    expect(numbersAreFrom("₹15,000", "It is ₹1.5 lakh")).toBe(false);
  });

  it("may be digits when the message has English words", () => {
    const words = "Please return five thousand two hundred and fifty rupees within seven days.";
    expect(numbersAreFrom("7 दिन में 5,250 रुपये लौटा दीजिए।", words)).toBe(true);
    expect(numbersAreFrom("2 दिन में 5,250 रुपये लौटा दीजिए।", words)).toBe(false);
    expect(numbersAreFrom("7 दिन में 5,000 रुपये लौटा दीजिए।", words)).toBe(false);
  });

  it.each(["Call me at 10:30 AM within seven days.", "Call me at 10.30 AM within seven days."])("may not be half of a time: %s", (message) => {
    expect(numbersAreFrom("7 दिन में सुबह 10:30 बजे", message)).toBe(true);
    expect(numbersAreFrom("7 दिन में सुबह 10 बजे", message)).toBe(false);
    expect(numbersAreFrom("30 दिन में", message)).toBe(false);
  });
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

  // The first seconds become the voice. If those are somebody else's, reading the lines after them mustn't help.
  it.each(SUPPORTED_LANGUAGE_CODES)("isn't given in %s if somebody else talks for five seconds before it", (language) => {
    const others = MAY_BE_SAID.filter(([l]) => l === language).map(([, text]) => text).join(" ");
    // About 13 letters a second.
    for (const letters of [65, 130]) expect(gavePermission(`${others.slice(0, letters)} ${PERMISSION_HEARD[language]}`, language)).toBe(false);
  });

  it("is given after a short word, and whatever people say when they have finished", () => {
    expect(gavePermission(`Okay. ${PERMISSION_HEARD.en}`, "en")).toBe(true);
    expect(gavePermission(`${PERMISSION_HEARD.en} Is that enough? I think it's still recording, let me press the button.`, "en")).toBe(true);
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
    expect(wholeNote("Hello.", language)).toBe(`${OPENING[language]} Hello.`);
  });
});

// From Latin letters the voice read "tak" as the English "take", and "mile" as a mile.
describe("Hinglish in Hindi letters, for the voice", () => {
  it.each(IN_HINDI_LETTERS)("is still the same note: %s", (hinglish, hindi) => {
    expect(sameNote(hinglish, hindi)).toBe(true);
  });

  it.each([
    ["a word is missing", "नहीं ", ""],
    ["a word has been added", "अभी ", "अभी तो "],
    ["an amount is another", "1,480", "1,840"],
    ["an amount is missing", "3,250", "कुछ"],
    ["the amounts have changed places", "3,250 रुपीज़ और डिनर के 1,480", "1,480 रुपीज़ और डिनर के 3,250"],
  ])("isn't when %s", (_, was, is) => {
    const [hinglish, hindi] = IN_HINDI_LETTERS[0]!;
    expect(hindi).toContain(was);
    expect(sameNote(hinglish, hindi.replace(was, is))).toBe(false);
  });

  it("isn't when it is still in Latin letters", () => {
    for (const [hinglish] of IN_HINDI_LETTERS) expect(sameNote(hinglish, hinglish)).toBe(false);
  });
});

describe("The parts that a note is said in", () => {
  const all = [...MAY_BE_SAID, ...NEVER_SAID].map(([language, note]) => ({ note, whole: wholeNote(note, language) }));

  it("are whole sentences, none too short and none missing", () => {
    for (const { note, whole } of all) {
      const parts = inParts(whole);
      expect(parts.join(" ")).toBe(whole.split(/\s+/).join(" "));
      expect(Math.min(...parts.map((part) => part.length))).toBeGreaterThanOrEqual(Math.min(40, note.length));
    }
  });

  it("begin with the line about AI on its own", () => {
    for (const language of SUPPORTED_LANGUAGE_CODES) expect(inParts(wholeNote("Hello, please return my deposit of ₹45,000 by Friday.", language))).toHaveLength(2);
  });

  it("are few, also in a long note", () => {
    const long = Array.from({ length: 14 }, (_, i) => `This is sentence number ${i + 1} of a note that is very long.`).join(" ");
    expect(inParts(long).length).toBeGreaterThan(3);
    expect(inParts(long).length).toBeLessThanOrEqual(7);
  });

  it("don't end after a title or in the middle of an amount", () => {
    expect(inParts("Hello, I had an appointment with Dr. Rao today. Please give me back the Rs. 500 that I paid for it.")).toEqual([
      "Hello, I had an appointment with Dr. Rao today.",
      "Please give me back the Rs. 500 that I paid for it.",
    ]);
  });
});

describe("Listening to the note before anybody else does", () => {
  const heardFirst = (language: SupportedLanguage) => OPENING_HEARD[language]?.[0] ?? OPENING[language];
  const withAmounts = Object.entries(AMOUNTS_HEARD).map(([language, { said, heard }]) => ({ language: language as SupportedLanguage, said, heard: `${heardFirst(language as SupportedLanguage)} ${heard}` }));

  it.each(withAmounts)("knows the note again in $language", ({ language, said, heard }) => {
    expect(saysTheNote(heard, said, language)).toBe(true);
  });

  it.each(NOTES_HEARD)("tells a whole note that came out right from one that didn't: $heard", ({ language, note, heard, right }) => {
    expect(saysTheNote(`${heardFirst(language)} ${heard}`, note, language)).toBe(right);
  });

  it("knows it again when only one of 105B and Saaras sets the dots under the letters", () => {
    const dots = "प्लीज़ फ़्लैट का डिपॉज़िट वापस कर दीजिए, रिफ़ंड ज़रूरी है।";
    const noDots = dots.normalize("NFD").replaceAll("\u093c", "");
    expect(saysTheNote(`${heardFirst("hi")} ${noDots}`, dots, "hi")).toBe(true);
    expect(saysTheNote(`${heardFirst("hi")} ${dots}`, noDots, "hi")).toBe(true);
  });

  // Saaras writes "₹3250" for "3,250 रुपीज़".
  it("knows it again with three amounts, however they are written", () => {
    const note = "हाय रोहन, ट्रिप 3,250 रुपीज़, होटल 2,100 रुपीज़, डिनर 1,480 रुपीज़. प्लीज भेज़ दो.";
    expect(saysTheNote(`${heardFirst("hi")} हाय रोहन, ट्रिप ₹3250, होटल ₹2100, डिनर ₹1480। प्लीज़ भेज दो।`, note, "hi")).toBe(true);
    expect(saysTheNote(`${heardFirst("ta")} ₹3250, ₹2100, ₹1480 திருப்பித் தாருங்கள்.`, "3,250 ரூபாய், 2,100 ரூபாய், 1,480 ரூபாய் திருப்பித் தாருங்கள்.", "ta")).toBe(true);
  });

  it("knows it again when a name is written another way", () => {
    const note = "ನಮಸ್ಕಾರ, ದಯವಿಟ್ಟು ನನ್ನ ₹45,000 ಠೇವಣಿಯನ್ನು ಈ ವಾರ ಹಿಂತಿರುಗಿಸಿ. ಈ ಸಂದೇಶವನ್ನು KalNahi ನನ್ನ ಧ್ವನಿಯಲ್ಲಿ ತಯಾರಿಸಿದೆ.";
    const heard = "ನಮಸ್ಕಾರ, ದಯವಿಟ್ಟು ನನ್ನ 45,000 ರುಪೀಸ್ ಠೇವಣಿಯನ್ನು ಈ ವಾರ ಹಿಂತಿರುಗಿಸಿ. ಈ ಸಂದೇಶವನ್ನು ಕೇಳಲೈನ್ಹಿ ನನ್ನ ಧ್ವನಿಯಲ್ಲಿ ತಯಾರಿಸಿದೆ.";
    expect(saysTheNote(`${heardFirst("kn")} ${heard}`, note, "kn")).toBe(true);
  });

  // The person may not know the language, and couldn't tell ₹45,000 from ₹4,500 by ear.
  it.each(withAmounts)("notices a wrong amount in $language", ({ language, said, heard }) => {
    const amount = said.match(/₹(\d[\d,]*\d)/)![1]!;
    expect(saysTheNote(heard, said.replace(amount, `${amount}0`), language)).toBe(false);
    expect(saysTheNote(heard, said.replace(amount, amount.replace(/,?\d$/, "")), language)).toBe(false);
  });

  it.each(withAmounts)("notices a missing amount in $language", ({ said, heard }) => {
    expect(namesEveryAmount(heard, said)).toBe(true);
    for (const [amount] of heard.matchAll(/\d[\d,]*\d/g)) expect(namesEveryAmount(heard.replace(amount, ""), said)).toBe(false);
  });

  it("goes by the amount, and not by how it is written", () => {
    const heard = `${OPENING.en} Please send 1500 rupees 50 paise by 5 January, 10:30 in the morning.`;
    expect(saysTheNote(heard, "Please send ₹1,500.50 by 5 January, 10.30 in the morning.", "en")).toBe(true);
    // "Twice" may come back as "2 times".
    expect(saysTheNote(`${OPENING.en} Pack B is on the bill 2 times. Please call me at 5.`, "Pack B is on the bill two times. Please call me at five.", "en")).toBe(true);
    expect(saysTheNote(`${heardFirst("hi")} कृपया 1500 रुपये भेज दीजिए।`, "कृपया ₹१,५०० भेज दीजिए।", "hi")).toBe(true);
  });

  it.each<[SupportedLanguage, string, string, string]>([
    ["hi", "इनवॉइस 18,450 रुपये में ग़लत है।", "इनवॉइस 18 हजार 450 रुपये में ग़लत है।", "इनवॉइस 18 हजार 540 रुपये में ग़लत है।"],
    ["hi", "मेरे ₹1.5 लाख इस हफ़्ते वापस कर दीजिए।", "मेरे ₹1,50,000 इस हफ़्ते वापस कर दीजिए।", "मेरे ₹1,05,000 इस हफ़्ते वापस कर दीजिए।"],
    ["ta", "என் ₹1,05,000 திருப்பித் தாருங்கள்.", "என் 1 லட்சத்து 5 ஆயிரம் ரூபாய் திருப்பித் தாருங்கள்.", "என் 1 லட்சத்து 50 ஆயிரம் ரூபாய் திருப்பித் தாருங்கள்."],
  ])("goes by the amount in %s too when a part of it is in words: %s", (language, note, heard, wrong) => {
    expect(saysTheNote(`${heardFirst(language)} ${heard}`, note, language)).toBe(true);
    expect(namesEveryAmount(heard, note)).toBe(true);
    expect(saysTheNote(`${heardFirst(language)} ${wrong}`, note, language)).toBe(false);
    expect(namesEveryAmount(wrong, note)).toBe(false);
  });

  // The first is what Saaras wrote for a copied voice when it was asked for every word as spoken. Nobody can check such an
  // amount here, but it isn't another one either, so the second try goes through.
  it.each<[SupportedLanguage, string, string]>([
    [
      "hi",
      "नमस्ते अपोलो बिलिंग टीम, इनवॉइस 18,450 रुपये में कंज़्यूमेबल्स पैक बी 2,200 रुपये दो बार दिख रहा है।",
      "नमस्ते अपोलो बिलिंग टीम इनवॉइस अठारह हज़ार चार सौ पचास रुपये में कंज़्यूमेबल्स पैक बी दो हज़ार दो सौ रुपये दो बार दिख रहा है।",
    ],
    ["ta", "வணக்கம் சார், என்னோட 18,450 ரூபாய் திருப்பிக் குடுங்க.", "வணக்கம் சார், என்னோட பதினெட்டு ஆயிரத்து நானூற்று ஐம்பது ரூபாய் திருப்பிக் குடுங்க."],
  ])("counts an amount as missing, not as wrong, when all of it is in words, in %s", (language, note, heard) => {
    expect(saysTheNote(`${heardFirst(language)} ${heard}`, note, language)).toBe(true);
    expect(namesEveryAmount(heard, note)).toBe(false);
  });

  // So Saaras wrote it down on 28 December 2026. The second time the voice had left out the fifty.
  it("reads an amount in English words", () => {
    const note = "Hello, I paid 12,999 rupees for the fridge and 1,250 rupees for the delivery, but it never came. Please refund both amounts by 5 January.";
    const heard = (amount: string) => `${heardFirst("en")} Hello, I paid twelve thousand nine hundred ninety nine rupees for the fridge and ${amount} rupees for the delivery. But it never came. Please refund both amounts by fifth January.`;
    expect(saysTheNote(heard("one thousand two hundred and fifty"), note, "en")).toBe(true);
    expect(namesEveryAmount(heard("one thousand two hundred and fifty"), note)).toBe(true);
    expect(saysTheNote(heard("one thousand two hundred"), note, "en")).toBe(false);
    expect(saysTheNote(heard("one two hundred and fifty"), note, "en")).toBe(false);
  });

  // Now and then a copied voice goes on for a moment after the last word. These four are real.
  it.each(["Tori.", "What is the", "but.", "to."])("notices a sound that nobody wrote at the end: %s", (sound) => {
    const note = "Hello, I paid 1,250 rupees for the delivery, but it never came. Please refund it by 5 January.";
    expect(endsLike(`${OPENING.en} Hello, I paid ₹1250 for the delivery. But it never came. Please refund it by fifth January.`, note)).toBe(true);
    expect(endsLike(`${OPENING.en} Hello, I paid ₹1250 for the delivery. But it never came. Please refund it by fifth January. ${sound}`, note)).toBe(false);
  });

  it.each([...withAmounts.map(({ said, heard }) => [heard, said] as const), ...NOTES_HEARD.map(({ note, heard }) => [heard, note] as const)])("takes other spellings for the same end: %s", (heard, note) => {
    expect(endsLike(heard, note)).toBe(true);
  });

  // Whoever gets it has to know, so this line isn't one word among many.
  it.each(SUPPORTED_LANGUAGE_CODES)("notices in %s when it doesn't begin by saying that it's made by AI", (language) => {
    for (const [l, note] of MAY_BE_SAID) {
      if (l !== language) continue;
      expect(saysTheNote(note, note, language)).toBe(false);
      expect(saysTheNote(`${PERMISSION_HEARD[language]} ${note}`, note, language)).toBe(false);
      expect(saysTheNote(`${note} ${heardFirst(language)}`, note, language)).toBe(false);
      expect(saysTheNote(`${heardFirst(language)} ${note}`, note, language)).toBe(true);
    }
  });

  const firstLines = Object.entries(OPENING_HEARD).flatMap(([language, lines]) => lines.map((line) => [language as SupportedLanguage, line] as const));
  const aNote = (language: SupportedLanguage) => MAY_BE_SAID.find(([l]) => l === language)![1];
  it.each(firstLines)("knows the first line again, in %s: %s", (language, line) => {
    expect(saysTheNote(`${line} ${aNote(language)}`, aNote(language), language)).toBe(true);
  });

  // Until 28 December 2026 the line said "app AI" in Tamil and Bengali. The voice drew the two together, and nobody could hear the AI.
  it.each(firstLines)("notices when nobody can hear in it that it's made by AI, in %s: %s", (language, line) => {
    const slurred = AI_HEARD.reduce((text, ai) => text.replace(ai, ""), line);
    expect(slurred).not.toBe(line);
    expect(saysTheNote(`${slurred} ${aNote(language)}`, aNote(language), language)).toBe(false);
  });
  it.each<[SupportedLanguage, string]>([
    ["ta", "இது என் குரல் கல்நஹி ஆப்ப மூலம் உருவாக்கியது."],
    ["bn", "এটা আমার গলা কাল নেহি অ্যাপে দিয়ে বানিয়েছি।"],
    ["kn", "ಇದು ನನ್ನ ಧ್ವನಿ, ಎ ಮೂಲಕ ಮಾಡಿದ್ದು ಕಲ್ ನಹಿ ಎಂಬ ಆ್ಯಪ್‌ನಲ್ಲಿ."],
  ])("doesn't take the lines that came out like that, in %s", (language, line) => {
    expect(saysTheNote(`${line} ${aNote(language)}`, aNote(language), language)).toBe(false);
  });

  it.each(SUPPORTED_LANGUAGE_CODES)("notices in %s when it breaks off half-way, or says something else", (language) => {
    const all = MAY_BE_SAID.filter(([l]) => l === language).map(([, note]) => note);
    for (const note of all) {
      const half = words(note).slice(0, Math.ceil(words(note).length / 2)).join(" ");
      const others = all.filter((other) => other !== note);
      for (const said of [half, ...others, PERMISSION_HEARD[language], ""]) expect(saysTheNote(`${heardFirst(language)} ${said}`, note, language)).toBe(false);
    }
  });
});
