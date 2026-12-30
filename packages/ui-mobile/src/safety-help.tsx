import { useCallback, useEffect, useRef, useState } from "react";
import {
  AccessibilityInfo,
  BackHandler,
  Linking,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
} from "react-native";
import type { HostInstance } from "react-native";
import { createSafetyDialer } from "./safety-dialer";
import type { SafetyDialerState } from "./safety-dialer";
import { createSafetyLocaleStorage } from "./safety-locale-storage";
import type { LocaleStorage } from "./safety-locale-storage";
import {
  emergencyNumber,
  getSafetyTranslation,
  isSafetyLocale,
  safetyLocales,
} from "./safety-text";
import type { SafetyLocale } from "./safety-text";

export function SafetyHelp({
  storage,
  guidanceOnly = false,
}: {
  storage: LocaleStorage;
  // Disposable fixture screens must not launch a real phone dialer.
  guidanceOnly?: boolean;
}) {
  const [isOpen, setIsOpen] = useState(false);
  const pendingFocus = useRef<"heading" | "trigger" | null>(null);
  const headingRef = useRef<HostInstance>(null);
  const triggerRef = useRef<HostInstance>(null);
  const [locale, setLocale] = useState<SafetyLocale>("en");
  const [dialerState, setDialerState] = useState<SafetyDialerState>("idle");
  const [dialer] = useState(() =>
    createSafetyDialer(
      () => Linking.openURL(`tel:${emergencyNumber}`),
      setDialerState,
    ),
  );
  const [localeSaveUnavailable, setLocaleSaveUnavailable] = useState(false);
  const [localePreference] = useState(() =>
    createSafetyLocaleStorage({
      restoreLocale: (value) => setLocale(isSafetyLocale(value) ? value : "en"),
      selectLocale: setLocale,
      reportSaveUnavailable: setLocaleSaveUnavailable,
      warn: (operation) => {
        console.warn(
          `Unable to ${operation} the safety guidance language preference.`,
        );
      },
    }),
  );
  const t = getSafetyTranslation(locale);

  useEffect(() => dialer.reset, [dialer]);

  const closePanel = useCallback(() => {
    dialer.reset();
    setDialerState("idle");
    pendingFocus.current = "trigger";
    setIsOpen(false);
  }, [dialer]);

  useEffect(() => {
    if (Platform.OS !== "android" || !isOpen) return;

    const subscription = BackHandler.addEventListener(
      "hardwareBackPress",
      () => {
        closePanel();
        return true;
      },
    );
    return () => subscription.remove();
  }, [closePanel, isOpen]);

  useEffect(
    () => localePreference.restore(storage).cancel,
    [localePreference, storage],
  );

  function focusWhenLaidOut(
    target: "heading" | "trigger",
    view: HostInstance | null,
  ) {
    if (pendingFocus.current !== target || !view) return;
    // Consume the request so subsequent layouts leave the user's focus alone.
    pendingFocus.current = null;
    AccessibilityInfo.sendAccessibilityEvent(view, "focus");
  }

  if (!isOpen) {
    return (
      <Pressable
        ref={triggerRef}
        testID="safety-help-trigger"
        accessibilityLanguage={locale}
        accessibilityRole="button"
        onLayout={() => focusWhenLaidOut("trigger", triggerRef.current)}
        onPress={() => {
          pendingFocus.current = "heading";
          setIsOpen(true);
        }}
        style={styles.button}
      >
        <Text style={styles.buttonText}>{t("title")}</Text>
      </Pressable>
    );
  }

  const openingDialer = dialerState === "opening";
  return (
    <View style={styles.panel}>
      <Text
        ref={headingRef}
        testID="safety-help-panel-heading"
        accessible
        accessibilityLanguage={locale}
        accessibilityRole="header"
        onLayout={() => focusWhenLaidOut("heading", headingRef.current)}
        style={styles.heading}
      >
        {t("title")}
      </Text>
      <Text accessibilityLanguage={locale} style={styles.body}>
        {t("guidance", { emergencyNumber })}
      </Text>
      {!guidanceOnly && (
        <Pressable
          accessibilityLanguage={locale}
          accessibilityRole="button"
          testID="safety-help-dialer"
          accessibilityState={{ busy: openingDialer, disabled: openingDialer }}
          disabled={openingDialer}
          onPress={() => void dialer.open()}
          style={[
            styles.button,
            styles.emergencyButton,
            openingDialer && styles.pendingEmergencyButton,
          ]}
        >
          <Text style={styles.emergencyButtonText}>
            {t("dial", { emergencyNumber })}
          </Text>
        </Pressable>
      )}
      {!guidanceOnly && dialerState === "unavailable" && (
        <Text
          accessibilityLanguage={locale}
          accessibilityRole="alert"
          accessibilityLiveRegion="polite"
          style={styles.body}
        >
          {t("dialerUnavailable", { emergencyNumber })}
        </Text>
      )}
      <Text
        testID="safety-help-language-heading"
        accessibilityLanguage={locale}
        style={styles.body}
      >
        {t("language")}
      </Text>
      <View
        accessibilityLanguage={locale}
        accessibilityRole="radiogroup"
        accessibilityLabel={t("language")}
        style={styles.languages}
      >
        {safetyLocales.map(({ id, label }) => (
          <Pressable
            key={id}
            testID={`safety-help-language-${id}`}
            accessibilityLanguage={id}
            accessibilityLabel={
              Platform.OS === "ios"
                ? getSafetyTranslation(id)("languageOption", {
                    languageName: label,
                  })
                : undefined
            }
            accessibilityRole="radio"
            accessibilityState={{ checked: id === locale }}
            onPress={() => void localePreference.select(storage, id)}
            style={[styles.button, id === locale && styles.selectedLanguage]}
          >
            <Text style={styles.buttonText}>{label}</Text>
          </Pressable>
        ))}
      </View>
      {localeSaveUnavailable && (
        <Text
          accessibilityLanguage={locale}
          accessibilityRole="alert"
          accessibilityLiveRegion="polite"
          style={styles.body}
        >
          {t("languageSaveUnavailable")}
        </Text>
      )}
      <Pressable
        testID="safety-help-back"
        accessibilityLanguage={locale}
        accessibilityRole="button"
        onPress={closePanel}
        style={styles.button}
      >
        <Text style={styles.buttonText}>{t("back")}</Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  panel: {
    width: "100%",
    maxWidth: 480,
    padding: 16,
    gap: 12,
    backgroundColor: "#fff2d7",
    borderRadius: 12,
  },
  heading: { color: "#202923", fontSize: 24, fontWeight: "700" },
  body: { color: "#202923", fontSize: 16 },
  button: {
    alignSelf: "flex-start",
    justifyContent: "center",
    minHeight: 48,
    paddingHorizontal: 12,
    paddingVertical: 8,
    backgroundColor: "#fffefa",
    borderColor: "#52655a",
    borderWidth: 1,
    borderRadius: 8,
  },
  buttonText: { color: "#184d3d", fontSize: 16, fontWeight: "600" },
  emergencyButton: { backgroundColor: "#184d3d", borderColor: "#184d3d" },
  pendingEmergencyButton: { opacity: 0.7 },
  emergencyButtonText: { color: "#fffefa", fontSize: 16, fontWeight: "700" },
  languages: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  selectedLanguage: {
    backgroundColor: "#e5f0e8",
    borderColor: "#184d3d",
    borderWidth: 2,
  },
});
