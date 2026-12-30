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
  touchTarget,
  type,
} from "@ordelan/ui-mobile/design-tokens";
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
          style={({ pressed }) => [styles.back, pressed && styles.pressed]}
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
            <View style={styles.options}>
              {languages.map(({ id, label }) => (
                <Pressable
                  key={id}
                  accessibilityRole="button"
                  accessibilityState={{ selected: id === locale }}
                  accessibilityLanguage={id}
                  onPress={() => {
                    setLocale(id);
                    void localePreference.save(id);
                  }}
                  style={({ pressed }) => [
                    styles.localeButton,
                    id === locale && styles.selected,
                    pressed && styles.pressed,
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
  screen: {
    flex: 1,
    backgroundColor: color.canvas,
    experimental_backgroundImage: ambient,
  },
  content: {
    alignSelf: "center",
    width: "100%",
    maxWidth: 560,
    paddingHorizontal: space.sm,
    paddingTop: space.md,
    paddingBottom: space.xl,
    gap: space.sm,
  },
  bookingDetailContent: { gap: space.xs, paddingTop: space.sm },
  bookingDetailHeading: { fontSize: type.heading },
  header: {
    flexDirection: "row",
    alignItems: "center",
    flexWrap: "wrap",
    gap: space.xs,
  },
  brand: {
    color: color.ink,
    fontSize: type.section,
    fontWeight: "800",
    flexGrow: 1,
  },
  badge: {
    color: color.accentDark,
    backgroundColor: color.tint,
    fontWeight: "700",
    fontSize: type.caption,
    paddingVertical: space.micro,
    paddingHorizontal: space.xs,
    borderRadius: radius.small,
    flexShrink: 1,
  },
  localePanel: { gap: space.xs },
  languageToggle: {
    ...secondaryControl,
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    justifyContent: "space-between",
    gap: space.xs,
  },
  languageLabel: { flexShrink: 1 },
  languageValue: {
    maxWidth: "100%",
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    gap: space.xs,
  },
  languageIndicator: {
    color: color.accent,
    fontSize: type.body,
    fontWeight: "700",
  },
  options: { flexDirection: "row", flexWrap: "wrap", gap: space.xs },
  localeButton: { ...secondaryControl, borderRadius: radius.small },
  selected: { backgroundColor: color.tint, borderColor: color.accent },
  back: { minHeight: touchTarget, justifyContent: "center" },
  link: { color: color.accent, fontWeight: "700", fontSize: type.body },
  heading: { color: color.ink, fontSize: type.heading, fontWeight: "800" },
  card: { ...glass },
  photo: {
    width: "100%",
    height: undefined,
    aspectRatio: 1.62,
    borderTopLeftRadius: radius.card,
    borderTopRightRadius: radius.card,
  },
  cardContent: { padding: space.sm, gap: space.xs },
  service: { color: color.ink, fontWeight: "700", fontSize: type.section },
  caption: { color: color.muted, fontSize: type.caption, fontWeight: "600" },
  priceLine: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "baseline",
    gap: space.xs,
  },
  price: { color: color.ink, fontSize: type.heading, fontWeight: "800" },
  description: { color: color.muted, fontSize: type.body },
  primary: { ...primaryControl, marginTop: space.xs },
  resume: { ...secondaryControl, backgroundColor: color.tint },
  pressed: { opacity: motion.pressedOpacity },
  primaryLabel: primaryText,
  notice: {
    color: color.warning,
    backgroundColor: color.warningSurface,
    borderRadius: radius.control,
    padding: space.sm,
    fontSize: type.body,
  },
});
