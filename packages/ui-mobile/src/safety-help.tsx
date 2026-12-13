import { useEffect, useRef, useState } from "react";
import { Linking, Pressable, StyleSheet, Text, View } from "react-native";
import {
  emergencyNumber,
  getSafetyTranslation,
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
  const [locale, setLocale] = useState<SafetyLocale>("en");
  const selectedByUser = useRef(false);
  const pendingWrite = useRef(Promise.resolve());
  const writeRequest = useRef(0);
  const [dialerUnavailable, setDialerUnavailable] = useState(false);
  const [localeSaveUnavailable, setLocaleSaveUnavailable] = useState(false);
  const t = getSafetyTranslation(locale);

  useEffect(() => {
    let mounted = true;
    void Promise.resolve()
      .then(() => storage.getItem(localeStorageKey))
      .then((saved) => {
        if (!mounted || selectedByUser.current) return;
        const supported = safetyLocales.find(({ id }) => id === saved);
        setLocale(supported?.id ?? "en");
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

  async function openDialer() {
    setDialerUnavailable(false);
    try {
      await Linking.openURL(`tel:${emergencyNumber}`);
    } catch {
      setDialerUnavailable(true);
    }
  }

  if (!isOpen) {
    return (
      <Pressable
        accessibilityRole="button"
        onPress={() => setIsOpen(true)}
        style={styles.button}
      >
        <Text style={styles.buttonText}>{t("title")}</Text>
      </Pressable>
    );
  }

  return (
    <View style={styles.panel}>
      <Text accessibilityRole="header" style={styles.heading}>
        {t("title")}
      </Text>
      <Text style={styles.body}>{t("guidance", { emergencyNumber })}</Text>
      <Pressable
        accessibilityRole="button"
        onPress={() => void openDialer()}
        style={[styles.button, styles.emergencyButton]}
      >
        <Text style={styles.emergencyButtonText}>
          {t("dial", { emergencyNumber })}
        </Text>
      </Pressable>
      {dialerUnavailable && (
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
        onPress={() => {
          setDialerUnavailable(false);
          setIsOpen(false);
        }}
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
  emergencyButtonText: { color: "#fffefa", fontSize: 16, fontWeight: "700" },
  languages: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  selectedLanguage: {
    backgroundColor: "#e5f0e8",
    borderColor: "#184d3d",
    borderWidth: 2,
  },
});
