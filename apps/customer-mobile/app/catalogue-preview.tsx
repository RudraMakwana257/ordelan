import { SafetyHelp } from "@ordelan/ui-mobile";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { useCallback, useEffect, useRef, useState } from "react";
import type { ComponentRef } from "react";
import {
  AccessibilityInfo,
  BackHandler,
  Image,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import type { HostInstance } from "react-native";
import hingePhoto from "../assets/hinge-preview.jpg";
import {
  getCatalogueTranslation,
  languages,
  sampleService,
} from "@ordelan/ui-mobile/catalogue-copy";
import type { CatalogueLocale } from "@ordelan/ui-mobile/catalogue-copy";

import { createCatalogueLocalePreference } from "./catalogue-locale-preference";
import { IsolatedBookingPreview } from "./isolated-booking-preview";
import type { IsolatedBookingConnection } from "./isolated-booking-preview";

const colors = {
  canvas: "#faf6ee",
  white: "#fffdf7",
  ink: "#152d22",
  soft: "#46594c",
  action: "#174631",
  border: "#cad5c8",
  tint: "#e8eee2",
  label: "#644313",
  notice: "#f7e8c6",
} as const;

const numberLocale: Record<CatalogueLocale, string> = {
  en: "en-IN",
  hi: "hi-IN",
  gu: "gu-IN",
  "hi-Latn": "en-IN",
  "gu-Latn": "en-IN",
};

export function CataloguePreview({
  bookingConnection,
}: {
  bookingConnection?: IsolatedBookingConnection;
}) {
  const [locale, setLocale] = useState<CatalogueLocale>("en");
  const [localePreference] = useState(() =>
    createCatalogueLocalePreference(AsyncStorage, (operation) =>
      console.warn(
        `Catalogue preview language storage: ${operation} unavailable`,
      ),
    ),
  );
  const [showLanguages, setShowLanguages] = useState(false);
  const [detail, setDetail] = useState(false);
  const [resumeScope, setResumeScope] = useState<string>();
  const setResumeAvailable = useCallback(
    (scope: string, available: boolean) => {
      setResumeScope((current) =>
        available ? scope : current === scope ? undefined : current,
      );
    },
    [],
  );
  const scroll = useRef<ComponentRef<typeof ScrollView>>(null);
  const heading = useRef<HostInstance>(null);
  const moveFocus = useRef(false);
  const t = getCatalogueTranslation(locale);
  const currentLanguage =
    languages.find(({ id }) => id === locale)?.label ?? languages[0].label;
  const bookingDetail = detail && __DEV__ && !!bookingConnection;
  const price = new Intl.NumberFormat(numberLocale[locale], {
    style: "currency",
    currency: "INR",
    maximumFractionDigits: 0,
  }).format(sampleService.priceINR);

  useEffect(() => {
    const restore = localePreference.restore((saved) => {
      const match = languages.find(({ id }) => id === saved);
      setLocale(match?.id ?? "en");
    });
    return restore.cancel;
  }, [localePreference]);

  useEffect(() => {
    if (!detail) return;
    const sub = BackHandler.addEventListener("hardwareBackPress", () => {
      moveFocus.current = true;
      setDetail(false);
      return true;
    });
    return () => sub.remove();
  }, [detail]);

  function navigate(next: boolean) {
    moveFocus.current = true;
    setDetail(next);
  }

  return (
    <ScrollView
      ref={scroll}
      contentInsetAdjustmentBehavior="automatic"
      contentContainerStyle={[
        styles.content,
        bookingDetail && styles.bookingDetailContent,
      ]}
      style={styles.screen}
    >
      <View style={styles.header}>
        <Text style={styles.brand}>Ordelan</Text>
        <Text accessibilityLanguage={locale} style={styles.badge}>
          {t("preview")}
        </Text>
      </View>
      {!detail &&
        __DEV__ &&
        bookingConnection &&
        resumeScope === bookingConnection.scope && (
          <Pressable
            testID="catalogue-resume-request"
            accessibilityRole="button"
            accessibilityLabel={t("resumeTestRequest")}
            accessibilityLanguage={locale}
            onPress={() => navigate(true)}
            style={({ pressed }) => [styles.resume, pressed && styles.pressed]}
          >
            <Text style={styles.link}>{t("resumeTestRequest")}</Text>
          </Pressable>
        )}
      {detail ? (
        <Pressable
          testID="catalogue-back"
          accessibilityRole="button"
          accessibilityLanguage={locale}
          onPress={() => navigate(false)}
          style={styles.back}
        >
          <Text style={styles.link}>{t("back")}</Text>
        </Pressable>
      ) : (
        <View style={styles.localePanel}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`${t("language")}: ${currentLanguage}`}
            accessibilityLanguage={locale}
            accessibilityState={{ expanded: showLanguages }}
            onPress={() => setShowLanguages((expanded) => !expanded)}
            style={({ pressed }) => [
              styles.languageToggle,
              pressed && styles.pressed,
            ]}
          >
            <Text style={[styles.caption, styles.languageLabel]}>
              {t("language")}
            </Text>
            <View style={styles.languageValue}>
              <Text style={[styles.link, styles.languageLabel]}>
                {currentLanguage}
              </Text>
              <Text style={styles.languageIndicator}>
                {showLanguages ? "−" : "+"}
              </Text>
            </View>
          </Pressable>
          {showLanguages && (
            <View
              style={styles.options}
              accessibilityRole="radiogroup"
              accessibilityLabel={t("language")}
              accessibilityLanguage={locale}
            >
              {languages.map(({ id, label }) => (
                <Pressable
                  key={id}
                  accessibilityRole="radio"
                  accessibilityLabel={`${getCatalogueTranslation(id)("language")}: ${label}`}
                  accessibilityState={{ checked: id === locale }}
                  accessibilityLanguage={id}
                  onPress={() => {
                    setLocale(id);
                    void localePreference.save(id);
                  }}
                  style={[
                    styles.localeButton,
                    id === locale && styles.selected,
                  ]}
                >
                  <Text style={styles.link}>{label}</Text>
                </Pressable>
              ))}
            </View>
          )}
        </View>
      )}
      <Text
        key={detail ? "detail" : "catalogue"}
        ref={heading}
        testID={detail ? "catalogue-service-heading" : "catalogue-heading"}
        accessible
        accessibilityRole="header"
        accessibilityLanguage={locale}
        onLayout={() => {
          if (!moveFocus.current || !heading.current) return;
          moveFocus.current = false;
          scroll.current?.scrollTo({ y: 0, animated: false });
          AccessibilityInfo.sendAccessibilityEvent(heading.current, "focus");
        }}
        style={[styles.heading, bookingDetail && styles.bookingDetailHeading]}
      >
        {detail ? t("service") : t("heading")}
      </Text>
      <View style={styles.card}>
        {!bookingDetail && (
          <Image accessible={false} source={hingePhoto} style={styles.photo} />
        )}
        <View style={styles.cardContent}>
          {!detail && (
            <Text accessibilityLanguage={locale} style={styles.service}>
              {t("service")}
            </Text>
          )}
          {!bookingDetail && (
            <Text accessibilityLanguage={locale} style={styles.caption}>
              {t("estimate")}
            </Text>
          )}
          <View style={styles.priceLine}>
            {!bookingDetail && (
              <Text accessibilityLanguage={locale} style={styles.price}>
                {price}
              </Text>
            )}
            <Text accessibilityLanguage={locale} style={styles.description}>
              {t("duration")}
            </Text>
          </View>
          {detail ? (
            <>
              <Text
                accessibilityRole="header"
                accessibilityLanguage={locale}
                style={styles.service}
              >
                {t("included")}
              </Text>
              <Text accessibilityLanguage={locale} style={styles.description}>
                {t("scope")}
              </Text>
              <Text accessibilityLanguage={locale} style={styles.description}>
                {t("parts")}
              </Text>
            </>
          ) : (
            <Pressable
              testID="catalogue-view-service"
              accessibilityRole="button"
              accessibilityLanguage={locale}
              onPress={() => navigate(true)}
              style={({ pressed }) => [
                styles.primary,
                pressed && styles.pressed,
              ]}
            >
              <Text style={styles.primaryLabel}>{t("view")}</Text>
            </Pressable>
          )}
        </View>
      </View>
      {__DEV__ && bookingConnection ? (
        <IsolatedBookingPreview
          key={bookingConnection.scope}
          connection={bookingConnection}
          locale={locale}
          visible={detail}
          onResumeAvailable={setResumeAvailable}
        />
      ) : (
        <Text accessibilityLanguage={locale} style={styles.notice}>
          {t("unavailable")}
        </Text>
      )}
      <SafetyHelp storage={AsyncStorage} />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.canvas },
  content: {
    alignSelf: "center",
    width: "100%",
    maxWidth: 520,
    paddingHorizontal: 20,
    paddingTop: 28,
    paddingBottom: 36,
    gap: 18,
  },
  bookingDetailContent: { gap: 10, paddingTop: 12 },
  bookingDetailHeading: { fontSize: 28 },
  header: {
    flexDirection: "row",
    alignItems: "center",
    flexWrap: "wrap",
    gap: 10,
  },
  brand: { color: colors.ink, fontSize: 26, fontWeight: "800", flexGrow: 1 },
  badge: {
    color: colors.ink,
    backgroundColor: colors.tint,
    fontWeight: "700",
    fontSize: 12,
    paddingVertical: 6,
    paddingHorizontal: 10,
    borderRadius: 8,
    flexShrink: 1,
  },
  localePanel: { gap: 8 },
  languageToggle: {
    minHeight: 48,
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
    paddingVertical: 8,
    paddingHorizontal: 12,
    backgroundColor: colors.white,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: colors.border,
  },
  languageLabel: { flexShrink: 1 },
  languageValue: {
    maxWidth: "100%",
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    gap: 8,
  },
  languageIndicator: { color: colors.action, fontSize: 18, fontWeight: "700" },
  options: { flexDirection: "row", flexWrap: "wrap", gap: 6 },
  localeButton: {
    minHeight: 48,
    justifyContent: "center",
    paddingVertical: 8,
    paddingHorizontal: 10,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: colors.border,
  },
  selected: { backgroundColor: colors.tint, borderColor: colors.action },
  back: { minHeight: 48, justifyContent: "center" },
  link: { color: colors.action, fontWeight: "700", fontSize: 14 },
  heading: { color: colors.ink, fontSize: 34, fontWeight: "800" },
  card: {
    backgroundColor: colors.white,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 18,
    overflow: "hidden",
  },
  photo: { width: "100%", height: undefined, aspectRatio: 1.62 },
  cardContent: { padding: 16, gap: 9 },
  service: { color: colors.ink, fontWeight: "700", fontSize: 20 },
  caption: { color: colors.soft, fontSize: 14, fontWeight: "600" },
  priceLine: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "baseline",
    gap: 10,
  },
  price: { color: colors.ink, fontSize: 29, fontWeight: "800" },
  description: { color: colors.soft, fontSize: 16 },
  primary: {
    backgroundColor: colors.action,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 12,
    minHeight: 48,
    marginTop: 6,
    paddingHorizontal: 16,
    paddingVertical: 12,
  },
  resume: {
    backgroundColor: colors.tint,
    borderColor: colors.border,
    borderWidth: 1,
    borderRadius: 12,
    justifyContent: "center",
    minHeight: 48,
    paddingHorizontal: 16,
    paddingVertical: 10,
  },
  pressed: { opacity: 0.85 },
  primaryLabel: { color: colors.white, fontWeight: "700", fontSize: 16 },
  notice: {
    color: colors.label,
    backgroundColor: colors.notice,
    borderRadius: 10,
    padding: 12,
    fontSize: 15,
  },
});
