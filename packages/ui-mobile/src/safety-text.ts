export const emergencyNumber = "112";

export type SafetyLocale = "en" | "hi" | "gu" | "hi-Latn" | "gu-Latn";

export const safetyLocales: readonly { id: SafetyLocale; label: string }[] = [
  { id: "en", label: "English" },
  { id: "hi", label: "हिन्दी" },
  { id: "gu", label: "ગુજરાતી" },
  { id: "hi-Latn", label: "Hinglish" },
  { id: "gu-Latn", label: "Gujlish" },
];

type SafetyCopy = {
  title: string;
  guidance: string;
  dial: string;
  dialerUnavailable: string;
  language: string;
  back: string;
};

export const safetyText = {
  en: {
    title: "Urgent safety help",
    guidance: `Stop the work if it is unsafe. If anyone is in immediate danger, get to safety if you can and call ${emergencyNumber} in India.`,
    dial: `Open phone dialer for ${emergencyNumber}`,
    dialerUnavailable: `The dialer didn't open. Dial ${emergencyNumber} using a phone.`,
    language: "Guidance language",
    back: "Back",
  },
  hi: {
    title: "सुरक्षा के लिए तुरंत मदद",
    guidance: `अगर काम करना सुरक्षित नहीं है, तो काम रोक दें। अगर किसी को तुरंत खतरा है, तो अगर हो सके सुरक्षित जगह पर जाएँ और भारत में ${emergencyNumber} पर कॉल करें।`,
    dial: `${emergencyNumber} के लिए फ़ोन डायलर खोलें`,
    dialerUnavailable: `डायलर नहीं खुला। किसी फ़ोन से ${emergencyNumber} डायल करें।`,
    language: "जानकारी की भाषा",
    back: "वापस",
  },
  gu: {
    title: "સલામતી માટે તાત્કાલિક મદદ",
    guidance: `કામ કરવું સલામત ન હોય તો કામ રોકો. જો કોઈને તાત્કાલિક જોખમ હોય, તો શક્ય હોય તો સુરક્ષિત જગ્યાએ જાઓ અને ભારતમાં ${emergencyNumber} પર કૉલ કરો.`,
    dial: `${emergencyNumber} માટે ફોન ડાયલર ખોલો`,
    dialerUnavailable: `ડાયલર ખૂલ્યું નહીં. કોઈ ફોનથી ${emergencyNumber} ડાયલ કરો.`,
    language: "માહિતીની ભાષા",
    back: "પાછા જાઓ",
  },
  "hi-Latn": {
    title: "Safety ke liye turant madad",
    guidance: `Agar kaam karna safe nahi hai, to kaam rok dein. Agar kisi ko turant khatra hai, to mumkin ho to safe jagah par jaayein aur India mein ${emergencyNumber} par call karein.`,
    dial: `${emergencyNumber} ke liye phone dialer kholein`,
    dialerUnavailable: `Dialer nahi khula. Kisi phone se ${emergencyNumber} dial karein.`,
    language: "Jaankari ki language",
    back: "Wapas",
  },
  "gu-Latn": {
    title: "Safety mate tatkalik madad",
    guidance: `Kaam karvu safe na hoy to kaam roko. Jo koine tatkalik jokham hoy, to shakya hoy to safe jagyae jao ane India ma ${emergencyNumber} par call karo.`,
    dial: `${emergencyNumber} mate phone dialer kholo`,
    dialerUnavailable: `Dialer khulyu nahi. Koi phone thi ${emergencyNumber} dial karo.`,
    language: "Mahiti ni language",
    back: "Pachha jao",
  },
} satisfies Record<SafetyLocale, SafetyCopy>;
