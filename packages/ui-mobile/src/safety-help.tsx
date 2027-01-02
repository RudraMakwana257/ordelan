import { color, radius, space, touchTarget, type } from "./design-tokens";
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
    if (Platform.OS === "web") view.focus();
    else AccessibilityInfo.sendAccessibilityEvent(view, "focus");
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
        style={[styles.button, styles.trigger]}
      >
        <Text style={[styles.buttonText, styles.triggerText]}>
          {t("title")}
        </Text>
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
        {...(Platform.OS === "web" ? { tabIndex: -1 } : {})}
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
    // Safety guidance is a distinct, opaque alert surface. Preserve the
    // established compact geometry and avoid elevated touch targets here.
    width: "100%",
    maxWidth: 480,
    padding: space.sm,
    gap: space.xs + space.micro,
    backgroundColor: color.warningSurface,
    borderRadius: space.xs + space.micro,
  },
  heading: { color: color.ink, fontSize: type.section, fontWeight: "700" },
  body: { color: color.ink, fontSize: type.body },
  button: {
    alignSelf: "flex-start",
    justifyContent: "center",
    minHeight: touchTarget,
    paddingHorizontal: space.xs + space.micro,
    paddingVertical: space.xs,
    backgroundColor: color.glassStrong,
    borderColor: color.muted,
    borderWidth: 1,
    borderRadius: radius.small,
  },
  // Give the closed trigger a stable full-row hit area independent of the
  // restored locale and text scale, matching the panel width.
  trigger: { alignSelf: "center", width: "100%", maxWidth: 480 },
  triggerText: { textAlign: "center" },
  buttonText: { color: color.accent, fontSize: type.body, fontWeight: "600" },
  emergencyButton: { backgroundColor: color.accent, borderColor: color.accent },
  pendingEmergencyButton: { opacity: 0.7 },
  emergencyButtonText: {
    color: color.onAccent,
    fontSize: type.body,
    fontWeight: "700",
  },
  languages: { flexDirection: "row", flexWrap: "wrap", gap: space.xs },
  selectedLanguage: {
    backgroundColor: color.tint,
    borderColor: color.accent,
    borderWidth: 2,
  },
});
