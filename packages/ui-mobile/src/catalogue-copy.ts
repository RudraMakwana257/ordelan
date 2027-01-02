import { createInstance } from "i18next";
import ICU from "i18next-icu";

export const languages = [
  { id: "en", label: "English" },
  { id: "hi", label: "हिन्दी" },
  { id: "gu", label: "ગુજરાતી" },
  { id: "hi-Latn", label: "Hinglish" },
  { id: "gu-Latn", label: "Gujlish" },
] as const;

export type CatalogueLocale = (typeof languages)[number]["id"];

interface CatalogueCopy {
  readonly language: string;
  readonly preview: string;
  readonly heading: string;
  readonly browsePrompt: string;
  readonly servicesLabel: string;
  readonly servicesTab: string;
  readonly serviceDetailsTab: string;
  readonly service: string;
  readonly view: string;
  readonly back: string;
  readonly included: string;
  readonly scope: string;
  readonly parts: string;
  readonly duration: string;
  readonly estimate: string;
  readonly unavailable: string;
  readonly bookingHeading: string;
  readonly testOnly: string;
  readonly getQuote: string;
  readonly loadingQuote: string;
  readonly reviewQuote: string;
  readonly visitTime: string;
  readonly indiaTimeNote: string;
  readonly totalPrice: string;
  readonly validUntil: string;
  readonly sendRequest: string;
  readonly sendingRequest: string;
  readonly unknownSend: string;
  readonly retryRequest: string;
  readonly requestRejected: string;
  readonly requestNeedsCheck: string;
  readonly quoteUnavailable: string;
  readonly quoteStale: string;
  readonly requested: string;
  readonly notConfirmed: string;
  readonly testVisitConfirmed: string;
  readonly testConfirmationOnly: string;
  readonly bookingId: string;
  readonly confirmBy: string;
  readonly reopenRequest: string;
  readonly resumeTestRequest: string;
  readonly reopeningRequest: string;
  readonly readUnavailable: string;
  readonly lastKnownRequest: string;
}

// Offline design fixtures, not an approved catalogue, quote, or availability source.
export const sampleService = { priceINR: 600, durationMinutes: 30 } as const;

export const catalogueMessages: Record<CatalogueLocale, CatalogueCopy> = {
  en: {
    bookingHeading: "Request a test visit",
    testOnly: "Test only. No carpenter will be sent.",
    getQuote: "Get a test quote",
    loadingQuote: "Getting your test quote…",
    reviewQuote: "Review your test quote",
    visitTime: "Visit time",
    indiaTimeNote: "All times are in India Standard Time (IST).",
    totalPrice: "Total price",
    validUntil: "Quote valid until",
    sendRequest: "Send test request",
    sendingRequest: "Sending request…",
    unknownSend:
      "We couldn’t tell if your request went through. Retry the same request.",
    retryRequest: "Retry same request",
    requestRejected: "This request couldn’t be saved. Get a fresh quote.",
    requestNeedsCheck:
      "This test request needs a status check. It won’t be sent again from this screen.",
    quoteUnavailable: "No quote is available right now. Try again.",
    quoteStale: "This quote is no longer valid. Get a fresh quote.",
    requested: "Test request received",
    notConfirmed: "Your visit is not confirmed.",
    testVisitConfirmed: "Test visit confirmed",
    testConfirmationOnly:
      "Confirmed for this test only. No real visit is scheduled.",
    bookingId: "Booking ID",
    confirmBy: "Confirmation deadline",
    reopenRequest: "Check request status",
    resumeTestRequest: "Resume test request",
    reopeningRequest: "Checking request…",
    readUnavailable: "We couldn’t check the request. Try again.",
    lastKnownRequest: "Last known test request details",
    language: "Preview language",
    preview: "Development preview",
    heading: "Carpentry services",
    browsePrompt: "Choose a repair to see what is included.",
    servicesLabel: "Service options",
    servicesTab: "Services",
    serviceDetailsTab: "Service details",
    service: "Cabinet hinge repair",
    view: "View service",
    back: "Back to catalogue",
    included: "What’s included",
    scope: "Adjust one existing cabinet hinge.",
    parts: "Parts are not included.",
    duration: "{minutes, number} min",
    estimate: "Example price",
    unavailable: "This is a preview. You can’t book a visit here.",
  },
  hi: {
    bookingHeading: "टेस्ट विज़िट का अनुरोध",
    testOnly: "सिर्फ़ टेस्ट के लिए। कोई बढ़ई नहीं भेजा जाएगा।",
    getQuote: "टेस्ट कोटेशन लें",
    loadingQuote: "टेस्ट कोटेशन मिल रहा है…",
    reviewQuote: "अपना टेस्ट कोटेशन देखें",
    visitTime: "विज़िट का समय",
    indiaTimeNote: "सभी समय भारतीय मानक समय (IST) में हैं।",
    totalPrice: "कुल कीमत",
    validUntil: "कोटेशन इस समय तक मान्य है",
    sendRequest: "टेस्ट अनुरोध भेजें",
    sendingRequest: "अनुरोध भेजा जा रहा है…",
    unknownSend:
      "पता नहीं चला कि अनुरोध पहुँचा या नहीं। उसी अनुरोध को फिर भेजें।",
    retryRequest: "उसी अनुरोध को फिर भेजें",
    requestRejected: "अनुरोध सेव नहीं हुआ। नया कोटेशन लें।",
    requestNeedsCheck:
      "इस टेस्ट अनुरोध की स्थिति जाँचनी होगी। इसे इस स्क्रीन से दोबारा नहीं भेजा जाएगा।",
    quoteUnavailable: "अभी कोटेशन नहीं मिला। फिर कोशिश करें।",
    quoteStale: "यह कोटेशन अब मान्य नहीं है। नया कोटेशन लें।",
    requested: "टेस्ट अनुरोध मिला",
    notConfirmed: "आपकी विज़िट पक्की नहीं है।",
    testVisitConfirmed: "टेस्ट विज़िट की पुष्टि हुई",
    testConfirmationOnly:
      "यह पुष्टि सिर्फ़ टेस्ट के लिए है। कोई असली विज़िट तय नहीं हुई है।",
    bookingId: "बुकिंग आईडी",
    confirmBy: "पुष्टि की समय सीमा",
    reopenRequest: "अनुरोध की स्थिति देखें",
    resumeTestRequest: "टेस्ट अनुरोध फिर खोलें",
    reopeningRequest: "अनुरोध की स्थिति देख रहे हैं…",
    readUnavailable: "अनुरोध की स्थिति नहीं मिल सकी। फिर कोशिश करें।",
    lastKnownRequest: "टेस्ट अनुरोध की पिछली जानकारी",
    language: "प्रीव्यू की भाषा",
    preview: "ऐप का प्रीव्यू",
    heading: "बढ़ई की सेवाएँ",
    browsePrompt: "क्या शामिल है, देखने के लिए मरम्मत चुनें।",
    servicesLabel: "सेवा विकल्प",
    servicesTab: "सेवाएँ",
    serviceDetailsTab: "सेवा का विवरण",
    service: "कैबिनेट के कब्ज़े की मरम्मत",
    view: "सेवा देखें",
    back: "सेवाओं पर लौटें",
    included: "क्या शामिल है",
    scope: "कैबिनेट के एक मौजूदा कब्ज़े को ठीक करना।",
    parts: "पुर्ज़े शामिल नहीं हैं।",
    duration: "{minutes, number} मिनट",
    estimate: "उदाहरण की कीमत",
    unavailable: "यह प्रीव्यू है। यहाँ से विज़िट बुक नहीं कर सकते।",
  },
  gu: {
    bookingHeading: "ટેસ્ટ મુલાકાતની વિનંતી",
    testOnly: "માત્ર ટેસ્ટ માટે. કોઈ સુથાર મોકલવામાં નહીં આવે.",
    getQuote: "ટેસ્ટ ભાવપત્રક મેળવો",
    loadingQuote: "ટેસ્ટ ભાવપત્રક મેળવી રહ્યા છીએ…",
    reviewQuote: "તમારું ટેસ્ટ ભાવપત્રક તપાસો",
    visitTime: "મુલાકાતનો સમય",
    indiaTimeNote: "બધા સમય ભારતીય માનક સમય (IST) પ્રમાણે છે.",
    totalPrice: "કુલ કિંમત",
    validUntil: "ભાવપત્રક આ સમય સુધી માન્ય છે",
    sendRequest: "ટેસ્ટ વિનંતી મોકલો",
    sendingRequest: "વિનંતી મોકલી રહ્યા છીએ…",
    unknownSend:
      "વિનંતી પહોંચી કે નહીં તે જાણી શકાયું નથી. એ જ વિનંતી ફરી મોકલો.",
    retryRequest: "એ જ વિનંતી ફરી મોકલો",
    requestRejected: "વિનંતી સાચવી શકાઈ નહીં. નવું ભાવપત્રક મેળવો.",
    requestNeedsCheck:
      "આ ટેસ્ટ વિનંતીની સ્થિતિ તપાસવી પડશે. આ સ્ક્રીન પરથી તે ફરી મોકલાશે નહીં.",
    quoteUnavailable: "અત્યારે ભાવપત્રક મળ્યું નથી. ફરી પ્રયાસ કરો.",
    quoteStale: "આ ભાવપત્રક હવે માન્ય નથી. નવું ભાવપત્રક મેળવો.",
    requested: "ટેસ્ટ વિનંતી મળી",
    notConfirmed: "તમારી મુલાકાત નક્કી થઈ નથી.",
    testVisitConfirmed: "ટેસ્ટ મુલાકાતની પુષ્ટિ થઈ",
    testConfirmationOnly:
      "આ પુષ્ટિ માત્ર ટેસ્ટ માટે છે. કોઈ સાચી મુલાકાત નક્કી થઈ નથી.",
    bookingId: "બુકિંગ આઈડી",
    confirmBy: "પુષ્ટિ કરવાની સમયમર્યાદા",
    reopenRequest: "વિનંતીની સ્થિતિ જુઓ",
    resumeTestRequest: "ટેસ્ટ વિનંતી ફરી ખોલો",
    reopeningRequest: "વિનંતીની સ્થિતિ તપાસી રહ્યા છીએ…",
    readUnavailable: "વિનંતીની સ્થિતિ જાણી શકાઈ નહીં. ફરી પ્રયાસ કરો.",
    lastKnownRequest: "ટેસ્ટ વિનંતીની છેલ્લી જાણીતી વિગતો",
    language: "પૂર્વદર્શનની ભાષા",
    preview: "ઍપનું પૂર્વદર્શન",
    heading: "સુથારની સેવાઓ",
    browsePrompt: "શું સામેલ છે તે જોવા માટે સમારકામ પસંદ કરો.",
    servicesLabel: "સેવાના વિકલ્પો",
    servicesTab: "સેવાઓ",
    serviceDetailsTab: "સેવાની વિગતો",
    service: "કબાટના મિજાગરાની મરામત",
    view: "સેવા જુઓ",
    back: "સેવાઓ પર પાછા જાઓ",
    included: "શું સામેલ છે",
    scope: "કબાટનું એક હાલનું મિજાગરું ગોઠવવું.",
    parts: "પાર્ટ્સ સામેલ નથી.",
    duration: "{minutes, number} મિનિટ",
    estimate: "ઉદાહરણની કિંમત",
    unavailable: "આ પૂર્વદર્શન છે. અહીંથી મુલાકાત બુક કરી શકાતી નથી.",
  },
  "hi-Latn": {
    bookingHeading: "Test visit request karein",
    testOnly: "Sirf test ke liye. Koi carpenter nahi bheja jayega.",
    getQuote: "Test quote lein",
    loadingQuote: "Test quote le rahe hain…",
    reviewQuote: "Apna test quote dekhein",
    visitTime: "Visit ka time",
    indiaTimeNote: "Saare times India Standard Time (IST) mein hain.",
    totalPrice: "Kul price",
    validUntil: "Quote is time tak valid hai",
    sendRequest: "Test request bhejein",
    sendingRequest: "Request bhej rahe hain…",
    unknownSend:
      "Pata nahi chala ki request pahunchi ya nahi. Wahi request dobara bhejein.",
    retryRequest: "Wahi request dobara bhejein",
    requestRejected: "Request save nahi hui. Naya quote lein.",
    requestNeedsCheck:
      "Is test request ka status check karna hoga. Is screen se yeh dobara nahi bheji jayegi.",
    quoteUnavailable: "Abhi quote nahi mila. Phir try karein.",
    quoteStale: "Yeh quote ab valid nahi hai. Naya quote lein.",
    requested: "Test request mil gayi",
    notConfirmed: "Aapki visit confirm nahi hai.",
    testVisitConfirmed: "Test visit confirm ho gayi",
    testConfirmationOnly:
      "Yeh sirf test ke liye confirm hai. Koi real visit schedule nahi hui.",
    bookingId: "Booking ID",
    confirmBy: "Confirmation ki deadline",
    reopenRequest: "Request ka status dekhein",
    resumeTestRequest: "Test request phir se kholein",
    reopeningRequest: "Request check kar rahe hain…",
    readUnavailable: "Request ka status nahi mila. Phir try karein.",
    lastKnownRequest: "Test request ki pichhli details",
    language: "Preview ki bhasha",
    preview: "App preview",
    heading: "Carpentry services",
    browsePrompt: "Kya shamil hai, dekhne ke liye repair chunein.",
    servicesLabel: "Service options",
    servicesTab: "Services",
    serviceDetailsTab: "Service details",
    service: "Cabinet ka hinge theek karna",
    view: "Service dekhein",
    back: "Services par wapas jaayein",
    included: "Kya shaamil hai",
    scope: "Cabinet ka ek maujooda hinge adjust karna.",
    parts: "Parts shaamil nahi hain.",
    duration: "{minutes, number} min",
    estimate: "Example price",
    unavailable: "Yeh preview hai. Yahan se visit book nahi kar sakte.",
  },
  "gu-Latn": {
    bookingHeading: "Test visit ni vinanti",
    testOnly: "Fakt test mate. Koi suthaar mokalvama nahi aave.",
    getQuote: "Test quote melavo",
    loadingQuote: "Test quote melavi rahya chhiye…",
    reviewQuote: "Tamaro test quote juo",
    visitTime: "Visit no samay",
    indiaTimeNote: "Badha samay India Standard Time (IST) pramane chhe.",
    totalPrice: "Kul kimat",
    validUntil: "Quote aa samay sudhi valid chhe",
    sendRequest: "Test vinanti moklo",
    sendingRequest: "Vinanti mokli rahya chhiye…",
    unknownSend:
      "Vinanti pahochi ke nahi te khabar nathi. Ej vinanti fari moklo.",
    retryRequest: "Ej vinanti fari moklo",
    requestRejected: "Vinanti save nathi thai. Navo quote melavo.",
    requestNeedsCheck:
      "Aa test vinanti no status tapasvo padshe. Aa screen parthi te fari moklashe nahi.",
    quoteUnavailable: "Atyare quote malyo nathi. Fari try karo.",
    quoteStale: "Aa quote have maanya nathi. Navo quote melavo.",
    requested: "Test vinanti mali",
    notConfirmed: "Tamari visit confirm nathi.",
    testVisitConfirmed: "Test visit confirm thai",
    testConfirmationOnly:
      "Aa confirmation fakt test mate chhe. Koi asli visit nakki nathi thai.",
    bookingId: "Booking ID",
    confirmBy: "Confirmation ni deadline",
    reopenRequest: "Vinanti no status juo",
    resumeTestRequest: "Test vinanti fari kholo",
    reopeningRequest: "Vinanti no status tapasi rahya chhiye…",
    readUnavailable: "Vinanti no status malyo nathi. Fari try karo.",
    lastKnownRequest: "Test vinanti ni chhelli jaaneli vigato",
    language: "Preview ni bhasha",
    preview: "App preview",
    heading: "Suthaar ni sevao",
    browsePrompt: "Shu samel chhe te jova mate repair pasand karo.",
    servicesLabel: "Sevana vikalpo",
    servicesTab: "Sevao",
    serviceDetailsTab: "Service ni vigato",
    service: "Cabinet nu hinge repair",
    view: "Service juo",
    back: "Services par pachha jao",
    included: "Shu saamel chhe",
    scope: "Cabinet nu ek haal nu hinge adjust karvu.",
    parts: "Parts saamel nathi.",
    duration: "{minutes, number} min",
    estimate: "Example price",
    unavailable: "Aa preview chhe. Ahithi visit book nathi kari shakati.",
  },
};

const catalogueI18n = createInstance();
// Bundled messages resolve synchronously; the development preview works offline.
void catalogueI18n.use(ICU).init({
  resources: Object.fromEntries(
    Object.entries(catalogueMessages).map(([locale, preview]) => [
      locale,
      { catalogue: { preview } },
    ]),
  ),
  lng: "en",
  fallbackLng: "en",
  load: "currentOnly",
  ns: ["catalogue"],
  defaultNS: "catalogue",
  initAsync: false,
});

export function getCatalogueTranslation(locale: CatalogueLocale) {
  const translate = catalogueI18n.getFixedT(locale, "catalogue", "preview");
  return (key: keyof CatalogueCopy) =>
    translate(key, { minutes: sampleService.durationMinutes });
}
