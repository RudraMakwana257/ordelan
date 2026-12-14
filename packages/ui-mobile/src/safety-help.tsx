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
import {
  emergencyNumber,
  getSafetyTranslation,
  isSafetyLocale,
  safetyLocales,
} from "./safety-text";
import type { SafetyLocale } from "./safety-text";

const localeStorageKey = "ordelan.safety.locale";

type LocaleStorage = {
  getItem(key: string): Promise<string | null>;
  setItem(key: string, value: string): Promise<void>;
};

export function SafetyHelp({ storage }: { storage: LocaleStorage }) {
  const [isOpen, setIsOpen] = useState(false);
  const pendingFocus = useRef<"heading" | "trigger" | null>(null);
  const headingRef = useRef<HostInstance>(null);
  const triggerRef = useRef<HostInstance>(null);
  const [locale, setLocale] = useState<SafetyLocale>("en");
  const selectedByUser = useRef(false);
  const pendingWrite = useRef(Promise.resolve());
  const writeRequest = useRef(0);
  const [dialerState, setDialerState] = useState<SafetyDialerState>("idle");
  const [dialer] = useState(() =>
    createSafetyDialer(
      () => Linking.openURL(`tel:${emergencyNumber}`),
      setDialerState,
    ),
  );
  const [localeSaveUnavailable, setLocaleSaveUnavailable] = useState(false);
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

  useEffect(() => {
    let mounted = true;
    void Promise.resolve()
      .then(() => storage.getItem(localeStorageKey))
      .then((saved) => {
        if (!mounted || selectedByUser.current) return;
        setLocale(isSafetyLocale(saved) ? saved : "en");
      })
      .catch(() => {
        console.warn(
          "Unable to restore the safety guidance language preference.",
        );
      });
    return () => {
      mounted = false;
    };
  }, [storage]);

  function selectLocale(next: SafetyLocale) {
    selectedByUser.current = true;
    setLocale(next);
    setLocaleSaveUnavailable(false);
    const request = ++writeRequest.current;
    // Keep rapid selections ordered even if a previous write is slow or fails.
    pendingWrite.current = pendingWrite.current
      .catch(() => undefined)
      .then(async () => {
        try {
          await storage.setItem(localeStorageKey, next);
          if (request === writeRequest.current) setLocaleSaveUnavailable(false);
        } catch {
          console.warn(
            "Unable to save the safety guidance language preference.",
          );
          if (request === writeRequest.current) setLocaleSaveUnavailable(true);
        }
      });
  }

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
        accessible
        accessibilityRole="header"
        onLayout={() => focusWhenLaidOut("heading", headingRef.current)}
        style={styles.heading}
      >
        {t("title")}
      </Text>
      <Text style={styles.body}>{t("guidance", { emergencyNumber })}</Text>
      <Pressable
        accessibilityRole="button"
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
      {dialerState === "unavailable" && (
        <Text
          accessibilityRole="alert"
          accessibilityLiveRegion="polite"
          style={styles.body}
        >
          {t("dialerUnavailable", { emergencyNumber })}
        </Text>
      )}
      <Text style={styles.body}>{t("language")}</Text>
      <View
        accessibilityRole="radiogroup"
        accessibilityLabel={t("language")}
        style={styles.languages}
      >
        {safetyLocales.map(({ id, label }) => (
          <Pressable
            key={id}
            accessibilityRole="radio"
            accessibilityState={{ checked: id === locale }}
            onPress={() => selectLocale(id)}
            style={[styles.button, id === locale && styles.selectedLanguage]}
          >
            <Text style={styles.buttonText}>{label}</Text>
          </Pressable>
        ))}
      </View>
      {localeSaveUnavailable && (
        <Text
          accessibilityRole="alert"
          accessibilityLiveRegion="polite"
          style={styles.body}
        >
          {t("languageSaveUnavailable")}
        </Text>
      )}
      <Pressable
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
