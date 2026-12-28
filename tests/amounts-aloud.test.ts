import { describe, expect, it } from "vitest";
import { amountsAloud, amountsIn, withRupees } from "@/domain/amountsAloud";
import { SUPPORTED_LANGUAGE_CODES, type SupportedLanguage } from "@/domain/languages";

/**
 * On 28 December 2026 a copied voice said "eighteen, four hundred and fifty rupees" for "18,450 रुपये", three times out of
 * three, also with Sarvam's own setting for numbers. It said "18 हज़ार 450 रुपये" right.
 */
describe("Amounts, the way the voice gets them", () => {
  it.each<[SupportedLanguage, string, string]>([
    ["hi", "इनवॉइस 18,450 रुपये में पैक बी 2,200 रुपये दो बार है।", "इनवॉइस 18 हज़ार 450 रुपये में पैक बी 2 हज़ार 200 रुपये दो बार है।"],
    ["en", "Please return ₹18,450 and ₹1,50,00,000.", "Please return eighteen thousand four hundred fifty rupees and one crore fifty lakh rupees."],
    ["hinglish", "Mera ₹45,000 ka deposit", "Mera 45 hazaar rupaye ka deposit"],
    ["mr", "₹45,000 परत द्या.", "45 हजार रुपये परत द्या."],
    ["bn", "₹8,700 আর ₹1,05,000 ফেরত দিন।", "8 হাজার 700 টাকা আর 1 লাখ 5 হাজার টাকা ফেরত দিন।"],
    ["gu", "₹2,499 અને ₹350 પાછા આપો.", "2 હજાર 499 રૂપિયા અને 350 રૂપિયા પાછા આપો."],
    ["pa", "₹18,450 ਵਾਪਸ ਕਰੋ।", "18 ਹਜ਼ਾਰ 450 ਰੁਪਏ ਵਾਪਸ ਕਰੋ।"],
    ["od", "₹45,000 ଫେରାଇ ଦିଅନ୍ତୁ।", "45 ହଜାର ଟଙ୍କା ଫେରାଇ ଦିଅନ୍ତୁ।"],
  ])("are in words where a comma was, in %s", (language, written, aloud) => expect(amountsAloud(written, language)).toBe(aloud));

  // Eighteen thousand is 18 ஆயிரம், but with more after it 18 ஆயிரத்து. A single thousand goes without the one.
  it.each<[SupportedLanguage, string, string]>([
    ["ta", "18,450 ரூபாய்ல 2,000 ரூபாய் அதிகம்.", "18 ஆயிரத்து 450 ரூபாய்ல 2 ஆயிரம் ரூபாய் அதிகம்."],
    ["ta", "₹1,250, ₹1,05,000", "ஆயிரத்து 250 ரூபாய், 1 லட்சத்து 5 ஆயிரம் ரூபாய்"],
    ["te", "₹1,250 మరియు ₹2,50,000 ఇవ్వండి.", "వెయ్యి 250 రూపాయలు మరియు 2 లక్షల 50 వేల రూపాయలు ఇవ్వండి."],
    ["te", "₹1,00,000", "1 లక్ష రూపాయలు"],
    ["kn", "18,450 ರೂಪಾಯಿಯಲ್ಲಿ ₹45,000", "18 ಸಾವಿರದ 450 ರೂಪಾಯಿಯಲ್ಲಿ 45 ಸಾವಿರ ರೂಪಾಯಿ"],
    ["ml", "₹12,500, ₹300 എന്നിവ തരൂ.", "12 ആയിരത്തി അഞ്ഞൂറ് രൂപ, മുന്നൂറ് രൂപ എന്നിവ തരൂ."],
  ])("bend the way the language does, in %s", (language, written, aloud) => expect(amountsAloud(written, language)).toBe(aloud));

  // From "250" the copied voice said something that Saaras took for 209, 259 or 299, six times out of nine.
  it("have the hundreds as a word too, in Malayalam", () => {
    expect(amountsAloud("ഫ്രിഡ്ജിന് 12,999 രൂപയും ഡെലിവറിക്ക് 1,250 രൂപയും", "ml")).toBe("ഫ്രിഡ്ജിന് 12 ആയിരത്തി തൊള്ളായിരത്തി 99 രൂപയും ഡെലിവറിക്ക് ആയിരത്തി ഇരുനൂറ്റി 50 രൂപയും");
  });

  // "1,250 rupees" was "one two hundred and fifty", four times out of four. "1 thousand 250" lost its fifty once, and "1
  // thousand 2 hundred 50" was nine thousand once.
  it("are words only, in English", () => {
    expect(amountsAloud("₹1,250, ₹105 and ₹40", "en")).toBe("one thousand two hundred fifty rupees, one hundred five rupees and forty rupees");
    expect(amountsAloud("₹99,99,999 or ₹120,00,00,000", "en")).toBe("ninety nine lakh ninety nine thousand nine hundred ninety nine rupees or 120 crore rupees");
  });

  // "3 ഡിസംബർ ആയിരത്തി ഇരുനൂറ്റി 50" is "December three thousand two hundred fifty" to everybody who hears it.
  it.each<[SupportedLanguage, string, string]>([
    ["ml", "3 ഡിസംബർ 1,250 രൂപയും 10 ഡിസംബർ 950 രൂപയും", "3 ഡിസംബർ 1 ആയിരത്തി ഇരുനൂറ്റി 50 രൂപയും 10 ഡിസംബർ തൊള്ളായിരത്തി 50 രൂപയും"],
    ["kn", "ಡಿಸೆಂಬರ್ 3 ₹1,000", "ಡಿಸೆಂಬರ್ 3 1 ಸಾವಿರ ರೂಪಾಯಿ"],
    // There is an invisible character in the middle of this word.
    ["kn", "3 ಡಿಸೆಂಬರ್\u200cನಂದು 1,250 ರೂಪಾಯಿ", "3 ಡಿಸೆಂಬರ್\u200cನಂದು 1 ಸಾವಿರದ 250 ರೂಪಾಯಿ"],
    ["ta", "3 டிசம்பர் 1,250 ரூபாய், அப்புறம் 1,000 ரூபாய்", "3 டிசம்பர் 1 ஆயிரத்து 250 ரூபாய், அப்புறம் ஆயிரம் ரூபாய்"],
    // Three thousand would be 3 వేల.
    ["te", "3 డిసెంబర్ 1,250 రూపాయలు", "3 డిసెంబర్ వెయ్యి 250 రూపాయలు"],
  ])("don't run into the date before them, in %s", (language, written, aloud) => expect(amountsAloud(written, language)).toBe(aloud));

  it("name the rupees once, wherever they were written", () => {
    for (const written of ["₹18,450", "₹ 18,450", "₹18450", "₹18,450.00", "Rs. 18,450", "Rs.18,450", "Rs 18,450/-", "18,450/-", "18,450 rupees", "18450 rupees", "₹18,450 rupees", "INR 18,450", "₹१८,४५०", "₹18,450/-"])
      expect(amountsAloud(`Please return ${written} now.`, "en"), written).toBe("Please return eighteen thousand four hundred fifty rupees now.");
    expect(amountsAloud("₹2,000-₹3,000", "hi")).toBe("2 हज़ार रुपये-3 हज़ार रुपये");
    expect(amountsAloud("₹2,000-3,000", "hi")).toBe("2 हज़ार रुपये-3 हज़ार");
  });

  // 105B often leaves out the dot in हज़ार, and gives the words their endings.
  it.each<[SupportedLanguage, string, string]>([
    ["hi", "मेरे ₹45 हजार और 1.5 लाख रुपये", "मेरे 45 हजार और 1.5 लाख रुपये"],
    ["mr", "₹१.५ लाखांचं डिपॉझिट, 22,000 रुपयांची फी", "1.5 लाखांचं डिपॉझिट, 22 हजार रुपयांची फी"],
    ["ta", "₹45 ஆயிரத்தை, 2,000 ரூபாயை", "45 ஆயிரத்தை, 2 ஆயிரம் ரூபாயை"],
    ["te", "₹45 వేలు, ₹2 కోట్లు", "45 వేలు, 2 కోట్లు"],
    ["en", "₹2 million, ₹1.5 lakhs, and ₹500 Lakhan gave", "2 million, 1.5 lakhs, and five hundred rupees Lakhan gave"],
  ])("keep a word for thousands or lakhs as it is, in %s", (language, written, aloud) => expect(amountsAloud(written, language)).toBe(aloud));

  it("are written out when they are short", () => {
    expect(amountsAloud("Pay ₹25K, ₹1.5L or ₹2 Cr.", "en")).toBe("Pay twenty five thousand rupees, one lakh fifty thousand rupees or two crore rupees.");
    expect(amountsAloud("₹1k మరియు 12.5k రూపాయలు", "te")).toBe("వెయ్యి రూపాయలు మరియు 12 వేల 500 రూపాయలు");
  });

  it("keep their paise", () => {
    expect(amountsAloud("₹2,478.36 का बिल", "hi")).toBe("2 हज़ार 478.36 रुपये का बिल");
    expect(amountsAloud("₹99.50", "en")).toBe("99.50 rupees");
    expect(amountsAloud("₹2,000.50", "en")).toBe("2000.50 rupees");
    expect(amountsAloud("₹2,478.36", "en")).toBe("two thousand four hundred 78.36 rupees");
  });

  it("leave every other number alone", () => {
    for (const text of ["Come on 31 December 2026 at 10:30 AM.", "Flat B-304, call 1915 in 20 days.", "It has been open since 2025.", "On 12,13 or 14 January", "Ticket 88214 is open.", "My 4K TV broke.", "₹25abc"]) expect(amountsAloud(text, "en")).toBe(text);
  });

  it.each(SUPPORTED_LANGUAGE_CODES)("are still the same amounts in %s, without a sign or a comma", (language) => {
    const amounts = [100, 999, 1000, 1001, 1250, 9999, 10000, 45000, 99999, 100000, 100001, 105000, 999999, 1234567, 10000000, 12345678, 1000000000];
    const aloud = amountsAloud(amounts.map((n) => `₹${n.toLocaleString("en-IN")}`).join(" "), language);
    expect(aloud).not.toMatch(/₹|,|\d{4}/);
    expect(amountsIn(aloud)).toEqual(amounts);
  });
});

/** Nobody can tell whether Saaras writes "18,450" or "18 हज़ार 450" for the same words. */
describe("Amounts, however they are written", () => {
  it.each([
    ["18,450", [18450]],
    ["₹१८,४५० और 2200 रुपये", [18450, 2200]],
    ["18 हज़ार 450 रुपये", [18450]],
    ["18 हजार, 450 रुपये", [18450]],
    ["₹1.5 लाख", [150000]],
    ["₹4.35 lakh and Rs 2 crore", [435000, 20000000]],
    ["my 45k deposit, or 1.2L", [45000, 120000]],
    ["₹2,478.36, or 2478 rupees 36 paise", [2478, 2478]],
    ["It was 45 हज़ार. 3 days later", [45000]],
    ["18, ₹450", [450]],
    ["₹500 10 days ago", [500]],
    ["twelve thousand nine hundred ninety-nine rupees", [12999]],
    ["one lakh five thousand two hundred and fifty rupees, and one thousand and five", [105250, 1005]],
    ["one two hundred and fifty rupees", [250]],
    ["a hundred rupees, twenty five hundred, fifteen days", [100, 2500]],
    ["1 thousand 2 hundred 50 rupees", [1250]],
    ["ആയിരത്തി ഇരുനൂറ്റി 50 രൂപയും തൊള്ളായിരം രൂപയും", [1250, 900]],
    ["२२ हजारांचा चेक", [22000]],
    ["45 ஆயிரத்தை", [45000]],
    ["3 వేలు", [3000]],
    ["1.5 লক্ষের", [150000]],
    ["₹2 million, and 500 for Lakhan", [2000000, 500]],
    ["Pack B, 2 times, 10:30 AM, plan K", []],
  ])("are the same in %s", (text, amounts) => expect(amountsIn(text)).toEqual(amounts));
});

/**
 * For the sample bill 105B wrote "पैक बी के 2,200 दो बार" in 4 of 12 notes. Said aloud, that is 2,202: Saaras heard it three
 * times out of three, and KalNahi refused its own note.
 */
describe("Amounts that 105B wrote without the rupees", () => {
  const BILL = "Invoice (₹18,450) mein Pack B (₹2,200) do baar hai. Order 4419, 10 din ho gaye.";

  it.each<[SupportedLanguage, string, string]>([
    ["hi", "इनवॉइस 18,450 में पैक बी के 2,200 दो बार हैं।", "इनवॉइस 18,450 रुपये में पैक बी के 2,200 रुपये दो बार हैं।"],
    ["hinglish", "Pack B 2,200 do baar hai", "Pack B 2,200 rupaye do baar hai"],
    ["pa", "ਪੈਕ ਬੀ 2,200 ਦੋ ਵਾਰ ਹੈ।", "ਪੈਕ ਬੀ 2,200 ਰੁਪਏ ਦੋ ਵਾਰ ਹੈ।"],
    ["mr", "पॅक बी २,२०० दोन वेळा आहे.", "पॅक बी २,२०० रुपये दोन वेळा आहे."],
    ["en", "Pack B is there twice in invoice 18450. Please check.", "Pack B is there twice in invoice 18450 rupees. Please check."],
    ["ta", "பேக் பி (2,200) இரண்டு முறை உள்ளது.", "பேக் பி (2,200 ரூபாய்) இரண்டு முறை உள்ளது."],
  ])("get them back, in %s", (language, note, whole) => expect(withRupees(note, BILL, language)).toBe(whole));

  it.each(["₹2,200", "Rs. 2200", "2,200 rupaye", "2200/-", "২,২০০ টাকা"])("whichever way the message says that it's money: %s", (amount) =>
    expect(withRupees("पैक बी के 2,200 दो बार हैं।", `Pack B ${amount} do baar hai`, "hi")).toBe("पैक बी के 2,200 रुपये दो बार हैं।"));

  it.each([
    ["it says so already", "पैक बी के 2,200 रुपये दो बार हैं।"],
    ["it has the sign", "पैक बी (₹2,200) दो बार है, यानी Rs. 2,200 या 2,200/- ज़्यादा।"],
    ["an ending stands between", "2,200-க்கு இரண்டு முறை, 18,450ல் இருந்து"],
    ["it isn't money in the message", "ऑर्डर 4419 को 10 दिन हो गए, 11:30 बजे।"],
  ])("stay as they are when %s", (_, note) => expect(withRupees(note, BILL, "hi")).toBe(note));
});
