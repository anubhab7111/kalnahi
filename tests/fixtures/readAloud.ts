import type { SupportedLanguage } from "@/domain/languages";

/** What Saaras heard on 27 December 2026 when a voice read each permission aloud. Hinglish is written down in Latin letters. */
export const PERMISSION_HEARD: Record<SupportedLanguage, string> = {
  en: "Kal nahi may use my voice for this task. The voice note is my own message and I know what it says. Kal nahi will not save my voice.",
  mr: "कल नाही ॲप या कामासाठी माझा आवाज वापरू शकतं. हा व्हॉइस नोट माझा स्वतःचा संदेश आहे आणि यात काय म्हटलं आहे ते मला माहीत आहे. कल नाही माझा आवाज सेव्ह करणार नाही.",
  hi: "कल नहीं, ऐप इस काम के लिए मेरी आवाज़ इस्तेमाल कर सकता है। यह वॉइस नोट मेरा अपना संदेश है और मुझे पता है कि इसमें क्या कहा गया है। कल नहीं, मेरी आवाज़ सेव नहीं करेगा।",
  bn: "এই কাজের জন্য কাল নেহি অ্যাপ আমার গলার আওয়াজ ব্যবহার করতে পারে। এই ভয়েস নোটটা আমার নিজের বার্তা আর এতে কি বলা আছে তা আমি জানি। কাল নেহি আমার গলার আওয়াজ সেভ করবে না।",
  ta: "இந்த வேலைக்காக கல் நஹி ஆப் என் குரலை பயன்படுத்தலாம். இந்த வாய்ஸ் நோட் என் சொந்த செய்தி. இதில் என்ன சொல்லப்பட்டுள்ளது என்று எனக்குத் தெரியும். கல் நஹி என் குரலை சேமிக்காது.",
  gu: "કલ નહીં એપ આ કામ માટે મારો અવાજ વાપરી શકે છે. આ વોઇસ નોટ મારો પોતાનો સંદેશ છે અને એમાં શું કહ્યું છે તે મને ખબર છે. કલ નહીં મારો અવાજ સેવ નહીં કરે.",
  te: "ఈ పని కోసం కల్ నహీ యాప్ నా గొంతును ఉపయోగించవచ్చు. ఈ వాయిస్ నోట్ నా సొంత సందేశం. ఇందులో ఏముందో నాకు తెలుసు. కల్ నహీ నా గొంతును సేవ్ చేయదు.",
  kn: "ಈ ಕೆಲಸಕ್ಕಾಗಿ ಕಲ್ ನಹಿ ಆ್ಯಪ್ ನನ್ನ ಧ್ವನಿಯನ್ನು ಬಳಸಬಹುದು. ಈ ವಾಯ್ಸ್ ನೋಟ್ ನನ್ನದೇ ಸಂದೇಶ, ಇದರಲ್ಲಿ ಏನು ಹೇಳಿದೆ ಎಂದು ನನಗೆ ಗೊತ್ತು. ಕಲ್ ನಹಿ ನನ್ನ ಧ್ವನಿಯನ್ನು ಸೇವ್ ಮಾಡುವುದಿಲ್ಲ.",
  od: "ଏହି କାମ ପାଇଁ କଲ୍ ନାହିଁ। ଆପ୍ ମୋ ସ୍ୱର ବ୍ୟବହାର କରିପାରିବ। ଏହି ଭଏସ୍ ନୋଟ୍ ମୋର ନିଜର ବାର୍ତ୍ତା ଏବଂ ଏଥିରେ କ'ଣ କୁହାଯାଇଛି ମୁଁ ଜାଣେ। କଲ୍ ନାହିଁ, ମୋ ସ୍ୱର ସେଭ୍ କରିବ ନାହିଁ।",
  ml: "ഈ ജോലിക്കായി കൽ നഹി ആപ്പിന് എന്റെ ശബ്ദം ഉപയോഗിക്കാം. ഈ വോയിസ് നോട്ട് എന്റെ സ്വന്തം സന്ദേശമാണ്. ഇതിൽ എന്താണ് പറയുന്നതെന്ന് എനിക്കറിയാം. കൽ നഹി എന്റെ ശബ്ദം സേവ് ചെയ്യില്ല.",
  pa: "ਕੱਲ੍ਹ ਨਹੀਂ ਐਪ ਇਸ ਕੰਮ ਲਈ ਮੇਰੀ ਆਵਾਜ਼ ਵਰਤ ਸਕਦਾ ਹੈ। ਇਹ ਵੋਇਸ ਨੋਟ ਮੇਰਾ ਆਪਣਾ ਸੁਨੇਹਾ ਹੈ ਅਤੇ ਮੈਨੂੰ ਪਤਾ ਹੈ ਕਿ ਇਸ ਵਿੱਚ ਕੀ ਕਿਹਾ ਗਿਆ ਹੈ। ਕੱਲ੍ਹ ਨਹੀਂ ਮੇਰੀ ਆਵਾਜ਼ ਸੇਵ ਨਹੀਂ ਕਰੇਗਾ।",
  hinglish: "Kal nahi, app is kaam ke liye meri awaaz istemal kar sakta hai. Yeh voice note mera apna sandesh hai aur mujhe pata hai ki ismein kya kaha gaya hai. Kal nahi, meri awaaz save nahi karega.",
};

/** What it heard when a copied voice said the first words of a note. */
export const OPENING_HEARD: Partial<Record<SupportedLanguage, string>> = {
  mr: "हा माझा आवाज आहे जो कल नाही ॲपने एआय वापरून तयार केला आहे.",
  en: "This is my voice made by AI in the Kalnahi app.",
  hi: "ये मेरी आवाज़ है जो कल 'नहीं' ऐप ने एआई से बनाई है।",
  ta: "இது என் குரல், கல் நஹி ஆப் ஏஐ மூலம் உருவாக்கியது.",
  bn: "এটা আমার গলা কাল নেহি অ্যাপ এআই দিয়ে বানিয়েছে।",
  te: "ఇది నా గొంతు కల్ నహీ యాప్ ఏఐతో తయారు చేసింది.",
  gu: "આ મારો અવાજ છે જે કલા નહીં એપે એઆઈથી બનાવ્યો છે.",
  ml: "ഇത് എന്റെ ശബ്ദമാണ്. കൽ നഹി, ആപ് എഐ ഉപയോഗിച്ച് ഉണ്ടാക്കിയതാണ്.",
  kn: "ಇದು ನನ್ನ ಧ್ವನಿ. ಕಲ್ ನಹಿ ಆ್ಯಪ್ ಇದನ್ನು ಎಐ ಮೂಲಕ ಮಾಡಿದೆ.",
  pa: "ਇਹ ਮੇਰੀ ਆਵਾਜ਼ ਹੈ ਜੋ ਕੱਲ੍ਹ ਨਹੀਂ ਐਪ ਨੇ ਏ ਆਈ ਨਾਲ ਬਣਾਈ ਹੈ।",
  od: "ଏହା ମୋ ସ୍ୱର କଲ୍ ନାହିଁ ଆପ୍, ଏହାକୁ ଏଆଇ ସାହାଯ୍ୟରେ ତିଆରି କରିଛି।",
};

/** The same for notes with two amounts each: what the copied voice was given, and what Saaras wrote down. */
export const AMOUNTS_HEARD: Partial<Record<SupportedLanguage, { said: string; heard: string }>> = {
  ta: { said: "₹18,450 மற்றும் ₹2,200 திருப்பித் தாருங்கள்.", heard: "18,450 ருபீஸ் மற்றும் 2,200 ருபீஸ் திருப்பித் தாருங்கள்." },
  te: { said: "₹45,000 మరియు ₹1,250 తిరిగి ఇవ్వండి.", heard: "45,000 రూపీస్ మరియు 1,250 రూపీస్ తిరిగి ఇవ్వండి." },
  ml: { said: "₹12,500, ₹999 എന്നിവ തിരികെ തരൂ.", heard: "12,500 റുപ്പീസ്, 999 റുപ്പീസ് എന്നിവ തിരികെ തരൂ." },
  bn: { said: "₹8,700 আর ₹1,05,000 ফেরত দিন।", heard: "8700 রুপিজ আর 1,05,000 রুপিজ ফেরত দিন।" },
  gu: { said: "₹2,499 અને ₹350 પાછા આપો.", heard: "2499 રૂપીસ અને 350 રૂપીસ પાછા આપો." },
  pa: { said: "₹18,450 ਅਤੇ ₹1,250 ਵਾਪਸ ਕਰੋ।", heard: "18,450 ਰੁਪੀਸ ਅਤੇ 1,250 ਰੁਪੀਸ ਵਾਪਸ ਕਰੋ।" },
  od: { said: "₹45,000 ଏବଂ ₹2,200 ଫେରାଇ ଦିଅନ୍ତୁ।", heard: "45,000 ରୁପିଜ୍ ଏବଂ 2,200 ରୁପିଜ୍ ଫେରାଇ ଦିଅନ୍ତୁ।" },
  hi: { said: "₹1,50,000 और ₹7,350 वापस कर दीजिए।", heard: "₹1,50,000 और ₹7,350 वापस कर दीजिए।" },
};

/** Two whole notes that went through the app on that day, and what Saaras heard. The third one was said from Latin letters, so it came out as "abhi take nahi mile". */
export const NOTES_HEARD: ReadonlyArray<{ language: SupportedLanguage; note: string; heard: string; right: boolean }> = [
  {
    language: "kn",
    note: "ನಮಸ್ತೆ ಗೌಡ ಜೀ, ಫ್ಲ್ಯಾಟ್ ಖಾಲಿ ಮಾಡಿ ಎರಡು ತಿಂಗಳು ಆಯ್ತು. ದಯವಿಟ್ಟು ನನ್ನ 45,000 ರೂಪಾಯಿ ಡಿಪಾಸಿಟ್ ಈ ಶುಕ್ರವಾರದ ಒಳಗೆ ವಾಪಸ್ ಕೊಡಿ.",
    heard: "ಇದು ನನ್ನ ಧ್ವನಿ, ಕಲ್ ನಹಿ ಆ್ಯಪ್ ಇದನ್ನು ಎಐ ಮೂಲಕ ಮಾಡಿದೆ. ನಮಸ್ತೆ ಗೌಡಾಜಿ, ಫ್ಲ್ಯಾಟ್ ಖಾಲಿ ಮಾಡಿ ಎರಡು ತಿಂಗಳು ಆಯಿತು. ದಯವಿಟ್ಟು ನನ್ನ 45,000 ರೂಪಾಯಿ ಡಿಪಾಸಿಟ್ ಈ ಶುಕ್ರವಾರದ ಒಳಗೆ ವಾಪಸ್ ಕೊಡಿ.",
    right: true,
  },
  {
    language: "hi",
    note: "हाय रोहन, डिनर के 1,480 रुपीस अभी तक नहीं मिले. प्लीज संडे तक भेज़ दो.",
    heard: "ये मेरी आवाज़ है जो कल नहीं, ऐप ने एआई से बनाई है। हाय रोहन, डिनर के 1480 ₹ अभी तक नहीं मिले। प्लीज़ संडे तक भेज दो।",
    right: true,
  },
  {
    language: "hi",
    note: "हाय रोहन, ट्रिप के 3,250 रुपीज़ और डिनर के 1,480 रुपीज़ अभी तक नहीं मिले हैं. प्लीज़ संडे तक भेज दो.",
    heard: "ये मेरी आवाज़ है जो कल नहीं ऐप ने एआई से बनाई है। हाय रोहन, ट्रिप की ₹3250 और डिनर की ₹1480 अभी टेक नाहीं माइल है। आर्डन, प्लीज़ संडे टेक भेज दो।",
    right: false,
  },
];

/** Hinglish notes, and how 105B wrote them in Hindi letters on 27 December 2026. */
export const IN_HINDI_LETTERS: ReadonlyArray<readonly [hinglish: string, hindi: string]> = [
  [
    "Hi Rohan, trip ke 3,250 rupees aur dinner ke 1,480 rupees abhi tak nahi mile hain. Please Sunday tak bhej do.",
    "हाय रोहन, ट्रिप के 3,250 रुपीज़ और डिनर के 1,480 रुपीज़ अभी तक नहीं मिले हैं. प्लीज़ संडे तक भेज दो.",
  ],
  [
    "Sir, AC ki service ke 1,200 diye the, par AC abhi bhi thanda nahi karta. Kal 5 PM tak kisi ko bhej do.",
    "सर, एसी की सर्विस के 1,200 दिए थे, पर एसी अभी भी ठंडा नहीं करता। कल 5 PM तक किसी को भेज दो।",
  ],
  [
    "Hello IndiGo, mera PNR wala ticket cancel ho gaya tha. 6,480 ka refund 7 din mein aana tha, abhi tak nahi aaya.",
    "हेलो इंडिगो, मेरा पीएनआर वाला टिकट कैंसल हो गया था। 6,480 का रिफंड 7 दिन में आना था, अभी तक नहीं आया।",
  ],
  [
    "Bhaiya, kal subah do packet doodh extra de dena, paise mahine ke hisaab mein jod dena.",
    "भैया, कल सुबह 2 पैकेट दूध एक्स्ट्रा दे देना, पैसे महीने के हिसाब में जोड़ देना।",
  ],
];
