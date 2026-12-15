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
  readonly service: string;
  readonly view: string;
  readonly back: string;
  readonly included: string;
  readonly scope: string;
  readonly parts: string;
  readonly duration: string;
  readonly estimate: string;
  readonly unavailable: string;
}

// Offline design fixtures, not an approved catalogue, quote, or availability source.
export const sampleService = { priceINR: 600 } as const;

export const catalogueCopy: Record<CatalogueLocale, CatalogueCopy> = {
  en: {
    language: "Preview language",
    preview: "DEVELOPMENT PREVIEW",
    heading: "Carpentry, made simple.",
    service: "Cabinet hinge repair",
    view: "View service",
    back: "Back to catalogue",
    included: "What’s included",
    scope: "Adjust one existing cabinet hinge.",
    parts: "Parts are not included.",
    duration: "30 min",
    estimate: "Example price",
    unavailable: "This is a preview. You can’t book a visit here.",
  },
  hi: {
    language: "प्रीव्यू की भाषा",
    preview: "ऐप का प्रीव्यू",
    heading: "बढ़ई का काम, आसान तरीके से।",
    service: "कैबिनेट के कब्ज़े की मरम्मत",
    view: "सेवा देखें",
    back: "सेवाओं पर लौटें",
    included: "क्या शामिल है",
    scope: "कैबिनेट के एक मौजूदा कब्ज़े को ठीक करना।",
    parts: "पुर्ज़े शामिल नहीं हैं।",
    duration: "30 मिनट",
    estimate: "उदाहरण की कीमत",
    unavailable: "यह प्रीव्यू है। यहाँ से विज़िट बुक नहीं कर सकते।",
  },
  gu: {
    language: "પૂર્વદર્શનની ભાષા",
    preview: "ઍપનું પૂર્વદર્શન",
    heading: "સુથારનું કામ, સરળ રીતે.",
    service: "કબાટના મિજાગરાની મરામત",
    view: "સેવા જુઓ",
    back: "સેવાઓ પર પાછા જાઓ",
    included: "શું સામેલ છે",
    scope: "કબાટનું એક હાલનું મિજાગરું ગોઠવવું.",
    parts: "પાર્ટ્સ સામેલ નથી.",
    duration: "30 મિનિટ",
    estimate: "ઉદાહરણની કિંમત",
    unavailable: "આ પૂર્વદર્શન છે. અહીંથી મુલાકાત બુક કરી શકાતી નથી.",
  },
  "hi-Latn": {
    language: "Preview ki bhasha",
    preview: "APP PREVIEW",
    heading: "Carpentry ka kaam, ab aasaan.",
    service: "Cabinet ka hinge theek karna",
    view: "Service dekhein",
    back: "Services par wapas jaayein",
    included: "Kya shaamil hai",
    scope: "Cabinet ka ek maujooda hinge adjust karna.",
    parts: "Parts shaamil nahi hain.",
    duration: "30 min",
    estimate: "Example price",
    unavailable: "Yeh preview hai. Yahan se visit book nahi kar sakte.",
  },
  "gu-Latn": {
    language: "Preview ni bhasha",
    preview: "APP PREVIEW",
    heading: "Suthaar nu kaam, saral rite.",
    service: "Cabinet nu hinge repair",
    view: "Service juo",
    back: "Services par pachha jao",
    included: "Shu saamel chhe",
    scope: "Cabinet nu ek haal nu hinge adjust karvu.",
    parts: "Parts saamel nathi.",
    duration: "30 min",
    estimate: "Example price",
    unavailable: "Aa preview chhe. Ahithi visit book nathi kari shakati.",
  },
};
