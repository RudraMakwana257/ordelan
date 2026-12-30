import {
  ambient,
  color,
  glass,
  motion,
  primaryControl,
  primaryText,
  radius,
  secondaryControl,
  space,
  type,
} from "@ordelan/ui-mobile/design-tokens";
import { useEffect, useRef, useState } from "react";
import { SafetyHelp } from "@ordelan/ui-mobile";
import AsyncStorage from "@react-native-async-storage/async-storage";
import {
  getCatalogueTranslation,
  languages,
} from "@ordelan/ui-mobile/catalogue-copy";
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { offerCopy } from "./offer-copy";
import type { OfferLocale } from "./offer-copy";
import { ExecutionPartnerPanel } from "./execution-panel";
import type { PartnerExecutionClient } from "./offer-client";
import type { OfferClient } from "./offer-client";
import { createOfferFlow } from "./offer-flow";
import type { OfferState } from "./offer-flow";
import { createOfferLocalePreference } from "./offer-locale-preference";
import { formatTestVisitTime, getOfferTiming } from "./offer-timing";

const localePreference = createOfferLocalePreference(
  AsyncStorage,
  (operation) => {
    console.warn(`Could not ${operation} the test offer language preference.`);
  },
);

const supportCopy = {
  en: [
    "Checking test offers…",
    "Checking acceptance…",
    "Couldn’t check test offers",
    "Check your connection and refresh. Nothing was sent.",
    "Refresh test offers",
    "Test session unavailable",
    "This offer is no longer open",
    "Refresh before accepting another test offer.",
  ],
  hi: [
    "टेस्ट ऑफ़र देख रहे हैं…",
    "स्वीकृति की पुष्टि हो रही है…",
    "टेस्ट ऑफ़र नहीं देख पाए",
    "कनेक्शन जाँचकर फिर देखें। कुछ भेजा नहीं गया।",
    "टेस्ट ऑफ़र फिर देखें",
    "टेस्ट सेशन उपलब्ध नहीं है",
    "यह ऑफ़र अब खुला नहीं है",
    "दूसरा टेस्ट ऑफ़र लेने से पहले फिर देखें।",
  ],
  gu: [
    "ટેસ્ટ ઑફર જોઈ રહ્યા છીએ…",
    "સ્વીકારની પુષ્ટિ થઈ રહી છે…",
    "ટેસ્ટ ઑફર જોઈ શકાઈ નહીં",
    "કનેક્શન તપાસીને ફરી જુઓ. કંઈ મોકલાયું નથી.",
    "ટેસ્ટ ઑફર ફરી જુઓ",
    "ટેસ્ટ સેશન ઉપલબ્ધ નથી",
    "આ ઑફર હવે ખુલ્લી નથી",
    "બીજી ટેસ્ટ ઑફર સ્વીકારતાં પહેલાં ફરી જુઓ.",
  ],
  "hi-Latn": [
    "Test offers check ho rahe hain…",
    "Acceptance confirm ho raha hai…",
    "Test offers check nahi hue",
    "Connection check karke refresh karein. Kuch bheja nahi gaya.",
    "Test offers refresh karein",
    "Test session available nahi hai",
    "Yeh offer ab open nahi hai",
    "Doosra test offer accept karne se pehle refresh karein.",
  ],
  "gu-Latn": [
    "Test offers check thai rahi chhe…",
    "Acceptance confirm thai rahyu chhe…",
    "Test offers check nathi thai",
    "Connection check kari fari juo. Kai moklayu nathi.",
    "Test offers fari juo",
    "Test session available nathi",
    "Aa offer have khulli nathi",
    "Biji test offer accept karta pehla fari juo.",
  ],
} as const;

export type FixtureSession = {
  client: OfferClient;
  key: string;
  execution?: PartnerExecutionClient;
};

export function OfferScreen({
  readFixture,
}: {
  readFixture: () => Promise<FixtureSession>;
}) {
  const [execution, setExecution] = useState<PartnerExecutionClient>();
  const [state, setState] = useState<OfferState>({ kind: "loading" });
  const [locale, setLocale] = useState<OfferLocale>("en");
  const flow = useRef<ReturnType<typeof createOfferFlow> | null>(null);
  useEffect(() => localePreference.restore(setLocale).cancel, []);
  useEffect(() => {
    let active = true;
    async function initialize() {
      try {
        const session = await readFixture();
        if (!active) return;
        setExecution(session.execution);
        flow.current = createOfferFlow(session.client, session.key, setState);
        await flow.current.refresh();
      } catch {
        if (active) setState({ kind: "denied" });
      }
    }
    void initialize();
    return () => {
      active = false;
      flow.current?.dispose();
      flow.current = null;
    };
  }, [readFixture]);

  const [labels, open, uncertain, accepted, empty] = offerCopy[locale];
  const [
    loading,
    sending,
    unavailable,
    unavailableBody,
    refresh,
    denied,
    closed,
    closedBody,
  ] = supportCopy[locale];
  const details =
    "offer" in state
      ? { offer: state.offer, timing: getOfferTiming(state, locale) }
      : undefined;
  const [title, intro, notice] =
    state.kind === "open"
      ? open
      : state.kind === "uncertain"
        ? uncertain
        : state.kind === "accepted"
          ? accepted
          : state.kind === "empty"
            ? empty
            : state.kind === "closed"
              ? [closed, closedBody, ""]
              : state.kind === "unavailable"
                ? [unavailable, unavailableBody, ""]
                : [
                    state.kind === "sending"
                      ? sending
                      : state.kind === "denied"
                        ? denied
                        : loading,
                    "",
                    "",
                  ];
  const canAccept = state.kind === "open" || state.kind === "uncertain";
  const canRefresh =
    state.kind === "empty" ||
    state.kind === "closed" ||
    state.kind === "unavailable";
  const working = state.kind === "loading" || state.kind === "sending";

  const executionPanel =
    execution && (state.kind === "accepted" || state.kind === "empty") ? (
      <ExecutionPartnerPanel
        client={execution}
        locale={locale}
        expectedBookingId={
          state.kind === "accepted" ? state.receipt.bookingId : undefined
        }
      />
    ) : null;

  return (
    <ScrollView style={styles.surface} contentContainerStyle={styles.screen}>
      <View style={styles.header}>
        <Text style={styles.brand}>Ordelan Partner</Text>
        <Text accessibilityLanguage={locale} style={styles.badge}>
          {labels[0]}
        </Text>
      </View>
      <SafetyHelp storage={AsyncStorage} guidanceOnly />
      {state.kind === "empty" && executionPanel}
      <View>
        <Text accessibilityLanguage={locale} style={styles.label}>
          {labels[1]}
        </Text>
        <Text
          accessibilityRole="header"
          accessibilityLanguage={locale}
          accessibilityLiveRegion="polite"
          testID="partner-test-offer-state"
          style={styles.title}
        >
          {title}
        </Text>
        {intro ? (
          <Text accessibilityLanguage={locale} style={styles.subtle}>
            {intro}
          </Text>
        ) : null}
      </View>
      {details ? (
        <View style={styles.card}>
          <View style={styles.cardHero}>
            <Text accessibilityLanguage={locale} style={styles.cardLabel}>
              {labels[2]}
            </Text>
            <Text
              accessibilityRole="header"
              accessibilityLanguage={locale}
              style={styles.cardTitle}
            >
              {labels[3]}
            </Text>
          </View>
          <View style={styles.details}>
            <Text accessibilityLanguage={locale} style={styles.subtle}>
              {labels[4]}
            </Text>
            <Text accessibilityLanguage={locale} style={styles.detail}>
              {formatTestVisitTime(details.offer.startAt, locale)}
              {"\n"}
              {formatTestVisitTime(details.offer.endAt, locale)}
            </Text>
            <View style={styles.divider} />
            <Text
              accessibilityLanguage={locale}
              style={styles.subtle}
              testID="partner-test-offer-timing-label"
            >
              {details.timing.label}
            </Text>
            <Text
              accessibilityLanguage={locale}
              style={styles.detail}
              testID="partner-test-offer-timing-value"
            >
              {formatTestVisitTime(details.timing.timestamp, locale)}
            </Text>
            {state.kind === "accepted" ? (
              <>
                <View style={styles.divider} />
                <Text accessibilityLanguage={locale} style={styles.subtle}>
                  {getCatalogueTranslation(locale)("bookingId")}
                </Text>
                <Text
                  accessibilityLanguage={locale}
                  selectable
                  style={styles.detail}
                  testID="partner-test-accepted-booking-id"
                >
                  {state.receipt.bookingId}
                </Text>
              </>
            ) : null}
            <View style={styles.divider} />
            <Text accessibilityLanguage={locale} style={styles.subtle}>
              {labels[6]}
            </Text>
            <Text accessibilityLanguage={locale} style={styles.detail}>
              {labels[7]}
            </Text>
          </View>
        </View>
      ) : null}
      {notice ? (
        <Text
          accessibilityLanguage={locale}
          style={[styles.notice, state.kind === "accepted" && styles.success]}
        >
          {notice}
        </Text>
      ) : null}
      {working ? <ActivityIndicator color="#184132" /> : null}
      {canAccept || canRefresh ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLanguage={locale}
          testID={canAccept ? "partner-test-accept" : "partner-test-refresh"}
          style={({ pressed }) => [styles.primary, pressed && styles.pressed]}
          onPress={() => {
            if (canAccept) void flow.current?.submit(state);
            else void flow.current?.refresh();
          }}
        >
          <Text style={styles.primaryText}>
            {canAccept
              ? state.kind === "open"
                ? open[3]
                : uncertain[3]
              : refresh}
          </Text>
        </Pressable>
      ) : null}
      {state.kind === "accepted" && executionPanel}
      <Text accessibilityLanguage={locale} style={styles.subtle}>
        {testNotice[locale]}
      </Text>
      <View style={styles.languages}>
        {languages.map(({ id, label }) => (
          <Pressable
            key={id}
            style={({ pressed }) => [
              styles.language,
              locale === id && styles.selectedLanguage,
              pressed && styles.pressed,
            ]}
            accessibilityRole="button"
            accessibilityState={{ selected: locale === id }}
            accessibilityLanguage={id}
            onPress={() => {
              setLocale(id);
              void localePreference.save(id);
            }}
          >
            <Text style={styles.detail}>{label}</Text>
          </Pressable>
        ))}
      </View>
    </ScrollView>
  );
}
const testNotice = {
  en: "Test only. No real visit, payment, or customer address. Closing this preview does not recover a previous acceptance.",
  hi: "सिर्फ़ टेस्ट। कोई असली विज़िट, भुगतान या पता नहीं है। स्क्रीन बंद करके पुरानी स्वीकृति वापस नहीं देख सकते।",
  gu: "માત્ર ટેસ્ટ. કોઈ સાચી મુલાકાત, ચુકવણી કે સરનામું નથી. આ સ્ક્રીન બંધ કર્યા પછી અગાઉનો સ્વીકાર પાછો જોઈ શકાતો નથી.",
  "hi-Latn":
    "Sirf test. Koi asli visit, payment ya address nahi hai. Screen band karke purana acceptance wapas nahi dekh sakte.",
  "gu-Latn":
    "Matra test. Koi sachi visit, payment ke sarnamu nathi. Screen bandh karya pachi pahelanu acceptance pachu joi shakata nathi.",
} as const;
const styles = StyleSheet.create({
  surface: {
    flex: 1,
    backgroundColor: color.canvas,
    experimental_backgroundImage: ambient,
  },
  screen: {
    width: "100%",
    maxWidth: 560,
    alignSelf: "center",
    gap: space.sm,
    padding: space.sm,
    paddingTop: space.xxl,
    paddingBottom: space.xxl,
  },
  header: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    justifyContent: "space-between",
    gap: space.xs,
    paddingBottom: space.xs,
    borderBottomWidth: 1,
    borderColor: color.border,
  },
  brand: { color: color.ink, fontWeight: "800", fontSize: type.section },
  badge: {
    color: color.accentDark,
    backgroundColor: color.tint,
    borderRadius: radius.small,
    overflow: "hidden",
    paddingHorizontal: space.xs,
    paddingVertical: space.micro,
    fontWeight: "700",
    fontSize: type.caption,
  },
  label: { color: color.accentDark, fontWeight: "700", fontSize: type.caption },
  title: {
    color: color.ink,
    fontSize: type.heading,
    fontWeight: "800",
    marginVertical: space.micro,
  },
  subtle: { color: color.muted, fontSize: type.body, flexShrink: 1 },
  card: glass,
  cardHero: {
    backgroundColor: color.accentDark,
    padding: space.sm,
    gap: space.micro,
    borderTopLeftRadius: radius.card,
    borderTopRightRadius: radius.card,
  },
  cardLabel: {
    color: color.heroLabel,
    fontWeight: "700",
    fontSize: type.caption,
  },
  cardTitle: {
    color: color.onAccent,
    fontWeight: "700",
    fontSize: type.section,
  },
  details: { padding: space.sm, gap: space.xs },
  detail: { color: color.ink, fontWeight: "600", fontSize: type.body },
  divider: {
    borderBottomWidth: 1,
    borderColor: color.border,
    marginVertical: space.micro,
  },
  notice: {
    padding: space.sm,
    borderRadius: radius.control,
    color: color.warning,
    backgroundColor: color.warningSurface,
    fontSize: type.body,
    overflow: "hidden",
  },
  success: { color: color.success, backgroundColor: color.successSurface },
  primary: primaryControl,
  primaryText,
  pressed: { opacity: motion.pressedOpacity },
  languages: { flexDirection: "row", flexWrap: "wrap", gap: space.xs },
  language: { ...secondaryControl, borderRadius: radius.small },
  selectedLanguage: { backgroundColor: color.tint, borderColor: color.accent },
});
