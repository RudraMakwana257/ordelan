import type { CatalogueLocale } from "./catalogue-copy.ts";

// Only isolated test clients use these fixed versions. The server owns state.
export const executionVersions = {
  ASSIGNED: 2,
  EN_ROUTE: 3,
  ARRIVED: 4,
  IN_PROGRESS: 5,
  AWAITING_CONFIRMATION: 6,
  COMPLETED: 7,
} as const;
export type ExecutionStatus = keyof typeof executionVersions;
export function isExecutionStatus(value: unknown): value is ExecutionStatus {
  return (
    typeof value === "string" &&
    Object.prototype.hasOwnProperty.call(executionVersions, value)
  );
}
// This is an ordinal step of the verified synthetic lifecycle, not elapsed
// time, work percentage, or an estimate of any real appointment.
export const executionOrder = [
  "ASSIGNED",
  "EN_ROUTE",
  "ARRIVED",
  "IN_PROGRESS",
  "AWAITING_CONFIRMATION",
  "COMPLETED",
] as const satisfies readonly ExecutionStatus[];

export function executionStage(
  status: ExecutionStatus,
  locale: CatalogueLocale,
) {
  const total = executionOrder.length;
  const step = executionOrder.indexOf(status) + 1;
  const labels: Record<CatalogueLocale, string> = {
    en: `Step ${step} of ${total}`,
    hi: `चरण ${step} / ${total}`,
    gu: `પગલું ${step} / ${total}`,
    "hi-Latn": `Step ${step} / ${total}`,
    "gu-Latn": `Paglu ${step} / ${total}`,
  };
  return { step, total, label: labels[locale] };
}

export function executionKey(id: string, version: number) {
  // Exact same command/booking/version gets the same scoped key after a retry.
  return `execution-${id}-${version}`;
}
export const partnerActions = {
  ASSIGNED: "en-route",
  EN_ROUTE: "arrive",
  ARRIVED: "start",
  IN_PROGRESS: "submit-completion",
} as const;
export type PartnerAction =
  (typeof partnerActions)[keyof typeof partnerActions];
export function partnerAction(
  status: ExecutionStatus,
): PartnerAction | undefined {
  return status === "AWAITING_CONFIRMATION" || status === "COMPLETED"
    ? undefined
    : partnerActions[status];
}

type Copy = {
  title: string;
  refresh: string;
  lastVerifiedStatus: string;
  confirm: string;
  loading: string;
  unavailable: string;
  empty: string;
  testOnly: string;
  states: Record<ExecutionStatus, string>;
  actions: Record<PartnerAction, string>;
};
export const executionCopy: Record<CatalogueLocale, Copy> = {
  en: {
    title: "Test visit progress",
    refresh: "Check latest status",
    lastVerifiedStatus: "Last verified test status",
    confirm: "Confirm test completion",
    loading: "Checking test visit…",
    unavailable:
      "Could not verify the latest status. Check again before taking another action.",
    empty: "No assigned test visit",
    testOnly: "Test only. No real visit or payment.",
    states: {
      ASSIGNED: "Test visit confirmed",
      EN_ROUTE: "Partner on the way (test)",
      ARRIVED: "Partner arrived (test)",
      IN_PROGRESS: "Work in progress (test)",
      AWAITING_CONFIRMATION: "Waiting for customer confirmation (test)",
      COMPLETED: "Test visit completed",
    },
    actions: {
      "en-route": "Mark en route (test)",
      arrive: "Mark arrived (test)",
      start: "Start test work",
      "submit-completion": "Request test completion",
    },
  },
  hi: {
    title: "टेस्ट विज़िट की प्रगति",
    refresh: "नई स्थिति देखें",
    lastVerifiedStatus: "टेस्ट की पिछली सत्यापित स्थिति",
    confirm: "टेस्ट काम पूरा होने की पुष्टि करें",
    loading: "टेस्ट विज़िट जाँच रहे हैं…",
    unavailable:
      "नई स्थिति की पुष्टि नहीं हुई। अगला कदम लेने से पहले फिर जाँचें।",
    empty: "कोई टेस्ट विज़िट नहीं मिली",
    testOnly: "सिर्फ़ टेस्ट। कोई असली विज़िट या भुगतान नहीं।",
    states: {
      ASSIGNED: "टेस्ट विज़िट कन्फ़र्म",
      EN_ROUTE: "पार्टनर रास्ते में (टेस्ट)",
      ARRIVED: "पार्टनर पहुँच गया (टेस्ट)",
      IN_PROGRESS: "काम चल रहा है (टेस्ट)",
      AWAITING_CONFIRMATION: "ग्राहक की पुष्टि का इंतज़ार (टेस्ट)",
      COMPLETED: "टेस्ट विज़िट पूरी हुई",
    },
    actions: {
      "en-route": "रास्ते में होने की सूचना दें (टेस्ट)",
      arrive: "पहुँचने की सूचना दें (टेस्ट)",
      start: "टेस्ट काम शुरू करें",
      "submit-completion": "टेस्ट काम पूरा होने की पुष्टि माँगें",
    },
  },
  gu: {
    title: "ટેસ્ટ મુલાકાતની પ્રગતિ",
    refresh: "નવી સ્થિતિ જુઓ",
    lastVerifiedStatus: "ટેસ્ટની છેલ્લી ચકાસેલી સ્થિતિ",
    confirm: "ટેસ્ટ કામ પૂર્ણ થયાની પુષ્ટિ કરો",
    loading: "ટેસ્ટ મુલાકાત તપાસી રહ્યા છીએ…",
    unavailable:
      "નવી સ્થિતિની પુષ્ટિ થઈ નથી. આગળનું પગલું લેતાં પહેલાં ફરી તપાસો.",
    empty: "કોઈ સોંપેલી ટેસ્ટ મુલાકાત નથી",
    testOnly: "માત્ર ટેસ્ટ. કોઈ સાચી મુલાકાત કે ચુકવણી નથી.",
    states: {
      ASSIGNED: "ટેસ્ટ મુલાકાત કન્ફર્મ",
      EN_ROUTE: "પાર્ટનર રસ્તામાં છે (ટેસ્ટ)",
      ARRIVED: "પાર્ટનર પહોંચી ગયા (ટેસ્ટ)",
      IN_PROGRESS: "કામ ચાલુ છે (ટેસ્ટ)",
      AWAITING_CONFIRMATION: "ગ્રાહકની પુષ્ટિની રાહ (ટેસ્ટ)",
      COMPLETED: "ટેસ્ટ મુલાકાત પૂર્ણ થઈ",
    },
    actions: {
      "en-route": "રસ્તામાં હોવાની જાણ કરો (ટેસ્ટ)",
      arrive: "પહોંચ્યાની જાણ કરો (ટેસ્ટ)",
      start: "ટેસ્ટ કામ શરૂ કરો",
      "submit-completion": "ટેસ્ટ કામ પૂર્ણ થયાની પુષ્ટિ માગો",
    },
  },
  "hi-Latn": {
    title: "Test visit ki progress",
    refresh: "Latest status dekhein",
    lastVerifiedStatus: "Test ka pichhla verified status",
    confirm: "Test kaam complete hone ki pushti karein",
    loading: "Test visit check ho rahi hai…",
    unavailable:
      "Latest status confirm nahi hua. Agla action lene se pehle phir check karein.",
    empty: "Koi assigned test visit nahi",
    testOnly: "Sirf test. Koi asli visit ya payment nahi.",
    states: {
      ASSIGNED: "Test visit confirmed",
      EN_ROUTE: "Partner raste mein (test)",
      ARRIVED: "Partner pahunch gaya (test)",
      IN_PROGRESS: "Kaam chal raha hai (test)",
      AWAITING_CONFIRMATION: "Customer confirmation ka intezar (test)",
      COMPLETED: "Test visit complete",
    },
    actions: {
      "en-route": "Raste mein hone ki soochna dein (test)",
      arrive: "Pahunchne ki soochna dein (test)",
      start: "Test kaam shuru karein",
      "submit-completion": "Test completion ki pushti maangein",
    },
  },
  "gu-Latn": {
    title: "Test visit ni progress",
    refresh: "Latest status juo",
    lastVerifiedStatus: "Test no chhello verified status",
    confirm: "Test kaam puru thayani pushti karo",
    loading: "Test visit check thai rahi chhe…",
    unavailable:
      "Latest status confirm nathi. Aagal nu paglu leta pehla fari tapaso.",
    empty: "Koi assigned test visit nathi",
    testOnly: "Matra test. Koi sachi visit ke payment nathi.",
    states: {
      ASSIGNED: "Test visit confirmed",
      EN_ROUTE: "Partner rastama chhe (test)",
      ARRIVED: "Partner pahonchi gaya (test)",
      IN_PROGRESS: "Kaam chalu chhe (test)",
      AWAITING_CONFIRMATION: "Customer ni pushti ni rah (test)",
      COMPLETED: "Test visit puri thai",
    },
    actions: {
      "en-route": "Rastama hovaani jaan karo (test)",
      arrive: "Pahochyani jaan karo (test)",
      start: "Test kaam sharu karo",
      "submit-completion": "Test completion ni pushti maango",
    },
  },
};
