import {
  ambient,
  color,
  glass,
  motion,
  radius,
  secondaryControl,
  space,
  touchTarget,
  type,
} from "@ordelan/ui-mobile/design-tokens";
import { SafetyHelp } from "@ordelan/ui-mobile";
import { VisualIcon } from "@ordelan/ui-mobile/visual-icon";
import carpentryIllustration from "../assets/carpentry-illustration.jpg";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { useCallback, useEffect, useRef, useState } from "react";
import type { ComponentRef } from "react";
import {
  AccessibilityInfo,
  BackHandler,
  Image,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import type { HostInstance, KeyDownEvent } from "react-native";
import {
  SafeAreaListener,
  SafeAreaProvider,
  SafeAreaView,
  initialWindowMetrics,
} from "react-native-safe-area-context";
import hingePhoto from "../assets/hinge-preview.jpg";
import {
  getCatalogueTranslation,
  languages,
  sampleService,
} from "@ordelan/ui-mobile/catalogue-copy";
import type { CatalogueLocale } from "@ordelan/ui-mobile/catalogue-copy";

import { createCatalogueLocalePreference } from "./catalogue-locale-preference";
import {
  catalogueLanguageRadioState,
  catalogueLanguageToggleState,
  catalogueNavigationState,
  nextCatalogueRadioLocale,
  shouldDismissCatalogueLanguages,
} from "./catalogue-navigation";
import { IsolatedBookingPreview } from "./isolated-booking-preview";
import type { IsolatedBookingConnection } from "./isolated-booking-preview";

const numberLocale: Record<CatalogueLocale, string> = {
  en: "en-IN",
  hi: "hi-IN",
  gu: "gu-IN",
  "hi-Latn": "en-IN",
  "gu-Latn": "en-IN",
};

type CataloguePreviewProps = {
  bookingConnection?: IsolatedBookingConnection;
};

// Native SafeAreaView applies its insets directly from its nearest native
// provider. This screen does not consume the JS safe-area context. Mount the
// native provider without gating the catalogue on the first asynchronous inset
// event (initialWindowMetrics can be null during a cold start). The web view,
// by contrast, reads the JS context, so retain the web SafeAreaProvider.
const ignoreInsets = () => undefined;

export function CataloguePreview(props: CataloguePreviewProps) {
  const content = <CataloguePreviewContent {...props} />;
  return Platform.OS === "web" ? (
    <SafeAreaProvider initialMetrics={initialWindowMetrics}>
      {content}
    </SafeAreaProvider>
  ) : (
    <SafeAreaListener onChange={ignoreInsets}>{content}</SafeAreaListener>
  );
}

function CataloguePreviewContent({ bookingConnection }: CataloguePreviewProps) {
  const [locale, setLocale] = useState<CatalogueLocale>("en");
  const [localePreference] = useState(() =>
    createCatalogueLocalePreference(AsyncStorage, (operation) =>
      console.warn(
        `Catalogue preview language storage: ${operation} unavailable`,
      ),
    ),
  );
  const [showLanguages, setShowLanguages] = useState(false);
  const languageToggle = useRef<HostInstance>(null);
  const languageOptions = useRef<
    Partial<Record<CatalogueLocale, HostInstance>>
  >({});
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

  function selectLanguage(id: CatalogueLocale) {
    setLocale(id);
    void localePreference.save(id);
  }

  function handleLanguageKey(event: KeyDownEvent, id?: CatalogueLocale) {
    const { key, altKey, ctrlKey, metaKey, shiftKey } = event.nativeEvent;
    if (
      shouldDismissCatalogueLanguages(
        showLanguages,
        key,
        Boolean(altKey || ctrlKey || metaKey || shiftKey),
      )
    ) {
      event.preventDefault();
      setShowLanguages(false);
      languageToggle.current?.focus();
      return;
    }
    if (!id || altKey || ctrlKey || metaKey) return;
    const next = nextCatalogueRadioLocale(id, key);
    if (!next) return;
    event.preventDefault();
    selectLanguage(next);
    languageOptions.current[next]?.focus();
  }

  const pageHeading = (
    <Text
      key={detail ? "detail" : "catalogue"}
      ref={heading}
      testID={detail ? "catalogue-service-heading" : "catalogue-heading"}
      accessible
      accessibilityRole="header"
      accessibilityLanguage={locale}
      {...(Platform.OS === "web" ? { tabIndex: -1 as const } : {})}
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
  );

  const showDock = __DEV__ && !!bookingConnection;
  return (
    <SafeAreaView
      style={styles.shell}
      edges={
        showDock ? ["top", "left", "right"] : ["top", "left", "right", "bottom"]
      }
    >
      <ScrollView
        ref={scroll}
        contentInsetAdjustmentBehavior="never"
        contentContainerStyle={[
          styles.content,
          bookingDetail && styles.bookingDetailContent,
        ]}
        style={styles.screen}
      >
        <View style={styles.header}>
          <View style={styles.brandLockup}>
            <VisualIcon name="brand" size={32} />
            <Text style={styles.brand}>Ordelan</Text>
          </View>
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
              style={({ pressed }) => [
                styles.resume,
                pressed && styles.pressed,
              ]}
            >
              <VisualIcon name="receipt" />
              <Text style={styles.link}>{t("resumeTestRequest")}</Text>
              <VisualIcon name="arrow" />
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
            <VisualIcon name="back" />
            <Text style={styles.link}>{t("back")}</Text>
          </Pressable>
        ) : (
          <View style={styles.localePanel}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`${t("language")}: ${currentLanguage}`}
              accessibilityLanguage={locale}
              {...catalogueLanguageToggleState(
                showLanguages,
                Platform.OS === "web",
              )}
              ref={languageToggle}
              {...(Platform.OS === "web"
                ? { onKeyDown: handleLanguageKey }
                : {})}
              onPress={() => setShowLanguages((expanded) => !expanded)}
              style={({ pressed }) => [
                styles.languageToggle,
                pressed && styles.pressed,
              ]}
            >
              <View style={styles.languageValue}>
                <VisualIcon name="globe" size={24} />
                <Text style={[styles.caption, styles.languageLabel]}>
                  {t("language")}
                </Text>
              </View>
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
                    {...catalogueLanguageRadioState(
                      id === locale,
                      Platform.OS === "web",
                    )}
                    accessibilityLanguage={id}
                    ref={(node) => {
                      if (node) languageOptions.current[id] = node;
                      else delete languageOptions.current[id];
                    }}
                    {...(Platform.OS === "web"
                      ? ({
                          tabIndex: id === locale ? 0 : -1,
                          onKeyDown: (event: KeyDownEvent) =>
                            handleLanguageKey(event, id),
                        } as const)
                      : {})}
                    onPress={() => selectLanguage(id)}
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
        {detail ? (
          <View>{pageHeading}</View>
        ) : (
          <View style={styles.discoveryHero}>
            <View style={styles.heroCopy}>
              {pageHeading}
              <Text accessibilityLanguage={locale} style={styles.description}>
                {t("browsePrompt")}
              </Text>
            </View>
            <Image
              accessible={false}
              source={carpentryIllustration}
              style={styles.heroArt}
              resizeMode="cover"
            />
          </View>
        )}
        {detail ? (
          <View style={styles.detailSurface}>
            <View style={styles.summaryRow}>
              {!bookingDetail ? (
                <Image
                  accessible={false}
                  source={hingePhoto}
                  style={styles.detailPhoto}
                />
              ) : (
                <VisualIcon name="tools" size={32} />
              )}
              <View style={styles.summaryCopy}>
                <View style={styles.inlineFacts}>
                  <VisualIcon name="clock" />
                  <Text accessibilityLanguage={locale} style={styles.duration}>
                    {t("duration")}
                  </Text>
                </View>
                {!bookingDetail && (
                  <View style={styles.inlineFacts}>
                    <Text style={styles.caption}>{t("estimate")}</Text>
                    <Text style={styles.price}>{price}</Text>
                  </View>
                )}
              </View>
            </View>
            <View style={styles.scopeSection}>
              <Text
                accessibilityRole="header"
                accessibilityLanguage={locale}
                style={styles.sectionHeading}
              >
                {t("included")}
              </Text>
              <View style={styles.scopeRow}>
                <VisualIcon name="status" />
                <Text accessibilityLanguage={locale} style={styles.scopeText}>
                  {t("scope")}
                </Text>
              </View>
              <View style={styles.scopeRow}>
                <VisualIcon name="info" />
                <Text accessibilityLanguage={locale} style={styles.scopeText}>
                  {t("parts")}
                </Text>
              </View>
            </View>
          </View>
        ) : (
          <View style={styles.listSection}>
            <Text
              accessibilityRole="header"
              accessibilityLanguage={locale}
              style={styles.sectionHeading}
            >
              {t("servicesLabel")}
            </Text>
            <View style={styles.card}>
              <View style={styles.serviceRow}>
                <Image
                  accessible={false}
                  source={hingePhoto}
                  style={styles.photo}
                  resizeMode="cover"
                />
                <View style={styles.serviceCopy}>
                  <Text accessibilityLanguage={locale} style={styles.service}>
                    {t("service")}
                  </Text>
                  <View style={styles.inlineFacts}>
                    <VisualIcon name="clock" size={16} />
                    <Text accessibilityLanguage={locale} style={styles.caption}>
                      {t("duration")}
                    </Text>
                  </View>
                  <Text accessibilityLanguage={locale} style={styles.caption}>
                    {t("estimate")}
                  </Text>
                  <Text accessibilityLanguage={locale} style={styles.price}>
                    {price}
                  </Text>
                </View>
              </View>
              <Pressable
                testID="catalogue-view-service"
                accessibilityRole="button"
                accessibilityLabel={t("view")}
                accessibilityLanguage={locale}
                onPress={() => navigate(true)}
                style={({ pressed }) => [
                  styles.serviceAction,
                  pressed && styles.pressed,
                ]}
              >
                <Text style={styles.link}>{t("view")}</Text>
                <VisualIcon name="arrow" />
              </Pressable>
            </View>
          </View>
        )}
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
      {__DEV__ && bookingConnection ? (
        <SafeAreaView style={styles.dock} edges={["bottom"]}>
          <View style={styles.dockRow}>
            <Pressable
              accessibilityRole="button"
              {...catalogueNavigationState(!detail, Platform.OS === "web")}
              accessibilityLabel={t("servicesTab")}
              accessibilityLanguage={locale}
              testID="catalogue-nav-services"
              onPress={() => {
                if (detail) navigate(false);
              }}
              style={({ pressed }) => [
                styles.dockTab,
                !detail && styles.dockSelected,
                pressed && styles.pressed,
              ]}
            >
              <VisualIcon name="tools" />
              <Text
                style={[styles.dockLabel, !detail && styles.dockActiveLabel]}
              >
                {t("servicesTab")}
              </Text>
            </Pressable>
            <Pressable
              accessibilityRole="button"
              {...catalogueNavigationState(detail, Platform.OS === "web")}
              accessibilityLabel={t("serviceDetailsTab")}
              accessibilityLanguage={locale}
              testID="catalogue-nav-details"
              onPress={() => {
                if (!detail) navigate(true);
              }}
              style={({ pressed }) => [
                styles.dockTab,
                detail && styles.dockSelected,
                pressed && styles.pressed,
              ]}
            >
              <VisualIcon name="info" />
              <Text
                style={[styles.dockLabel, detail && styles.dockActiveLabel]}
              >
                {t("serviceDetailsTab")}
              </Text>
            </Pressable>
          </View>
        </SafeAreaView>
      ) : null}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  shell: { flex: 1, backgroundColor: color.canvas },
  dock: {
    backgroundColor: color.glassStrong,
    borderTopColor: color.border,
    borderTopWidth: 1,
  },
  dockRow: {
    flexDirection: "row",
    alignSelf: "center",
    width: "100%",
    maxWidth: 560,
    gap: space.sm,
    paddingHorizontal: space.sm,
    paddingVertical: space.xs,
  },
  dockTab: {
    flex: 1,
    minHeight: touchTarget,
    alignItems: "center",
    justifyContent: "center",
    gap: space.micro,
    padding: space.micro,
    borderTopWidth: 2,
    borderTopColor: "transparent",
  },
  dockSelected: { borderTopColor: color.accent },
  dockLabel: {
    color: color.muted,
    fontSize: type.caption,
    fontWeight: "600",
    textAlign: "center",
  },
  dockActiveLabel: { color: color.accentDark, fontWeight: "700" },

  screen: {
    flex: 1,
    backgroundColor: color.canvas,
  },
  content: {
    alignSelf: "center",
    width: "100%",
    maxWidth: 560,
    paddingHorizontal: space.sm,
    paddingTop: space.sm,
    paddingBottom: space.xl,
    gap: space.sm,
  },
  bookingDetailContent: { gap: space.xs, paddingTop: space.sm },
  bookingDetailHeading: { fontSize: type.heading },
  header: {
    flexDirection: "row",
    alignItems: "center",
    flexWrap: "wrap",
    justifyContent: "space-between",
    gap: space.xs,
    paddingBottom: space.xs,
    borderBottomColor: color.border,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  brandLockup: {
    flexDirection: "row",
    alignItems: "center",
    gap: space.xs,
    flexShrink: 1,
  },
  brand: {
    color: color.ink,
    fontSize: type.section,
    fontWeight: "700",
    flexShrink: 1,
  },
  badge: {
    color: color.muted,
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
    backgroundColor: "transparent",
    borderWidth: 0,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderRadius: 0,
    paddingHorizontal: space.micro,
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
  back: {
    minHeight: touchTarget,
    flexDirection: "row",
    alignItems: "center",
    gap: space.xs,
  },
  link: {
    color: color.accent,
    fontWeight: "700",
    fontSize: type.body,
    flexShrink: 1,
  },
  heading: { color: color.ink, fontSize: type.heading, fontWeight: "700" },
  discoveryHero: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    gap: space.sm,
    padding: space.sm,
    borderRadius: radius.card,
    backgroundColor: color.tint,
    experimental_backgroundImage: ambient,
  },
  heroCopy: { flexBasis: 144, flexGrow: 1, gap: space.xs },
  heroArt: {
    width: 120,
    height: 128,
    borderRadius: radius.small,
    flexShrink: 0,
  },
  listSection: { gap: space.xs },
  sectionHeading: {
    color: color.ink,
    fontWeight: "700",
    fontSize: type.section,
  },
  card: { ...glass },
  serviceRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    padding: space.sm,
    gap: space.sm,
  },
  photo: { width: 96, height: 104, borderRadius: radius.small, flexShrink: 0 },
  serviceCopy: { flexBasis: 144, flexGrow: 1, gap: space.micro },
  service: { color: color.ink, fontWeight: "700", fontSize: type.body },
  caption: { color: color.muted, fontSize: type.caption, fontWeight: "600" },
  inlineFacts: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    gap: space.xs,
  },
  duration: { color: color.ink, fontSize: type.body, fontWeight: "600" },
  price: { color: color.ink, fontSize: type.section, fontWeight: "700" },
  description: { color: color.muted, fontSize: type.body },
  serviceAction: {
    minHeight: touchTarget,
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    justifyContent: "space-between",
    borderTopColor: color.border,
    borderTopWidth: StyleSheet.hairlineWidth,
    gap: space.xs,
    paddingHorizontal: space.sm,
    paddingVertical: space.xs,
  },
  detailSurface: {
    backgroundColor: color.glassStrong,
    borderColor: color.border,
    borderWidth: 1,
    borderRadius: radius.card,
  },
  summaryRow: {
    paddingHorizontal: space.sm,
    paddingVertical: space.xs,
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    gap: space.sm,
    borderBottomColor: color.border,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  summaryCopy: { flexGrow: 1, flexBasis: 120, gap: space.micro },
  detailPhoto: { width: 64, height: 64, borderRadius: radius.small },
  scopeSection: { padding: space.sm, gap: space.xs },
  scopeRow: { flexDirection: "row", alignItems: "flex-start", gap: space.xs },
  scopeText: { flex: 1, color: color.muted, fontSize: type.body },
  resume: {
    ...secondaryControl,
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    gap: space.xs,
    backgroundColor: color.tint,
  },
  pressed: { opacity: motion.pressedOpacity },
  notice: {
    color: color.warning,
    backgroundColor: color.warningSurface,
    borderRadius: radius.control,
    padding: space.sm,
    fontSize: type.body,
  },
});
