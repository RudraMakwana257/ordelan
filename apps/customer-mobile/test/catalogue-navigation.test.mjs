import assert from "node:assert/strict";
import test from "node:test";
import {
  catalogueLanguageRadioState,
  catalogueLanguageToggleState,
  catalogueNavigationState,
  nextCatalogueRadioLocale,
  shouldDismissCatalogueLanguages,
} from "../app/catalogue-navigation.ts";

const order = ["en", "hi", "gu", "hi-Latn", "gu-Latn"];

test("radio navigation selects the next language and wraps", () => {
  for (let i = 0; i < order.length; i++) {
    for (const key of ["ArrowRight", "ArrowDown"])
      assert.equal(nextCatalogueRadioLocale(order[i], key), order[(i + 1) % 5]);
    for (const key of ["ArrowLeft", "ArrowUp"])
      assert.equal(nextCatalogueRadioLocale(order[i], key), order[(i + 4) % 5]);
    assert.equal(nextCatalogueRadioLocale(order[i], "Home"), "en");
    assert.equal(nextCatalogueRadioLocale(order[i], "End"), "gu-Latn");
    for (const key of ["Enter", " ", "Tab", "Escape"])
      assert.equal(nextCatalogueRadioLocale(order[i], key), undefined);
  }
});

test("Escape dismisses only an open language picker with no modifiers", () => {
  assert.equal(shouldDismissCatalogueLanguages(true, "Escape", false), true);
  assert.equal(shouldDismissCatalogueLanguages(false, "Escape", false), false);
  assert.equal(shouldDismissCatalogueLanguages(true, "Escape", true), false);
  for (const key of ["ArrowDown", "Tab", "Enter"])
    assert.equal(shouldDismissCatalogueLanguages(true, key, false), false);
});

test("screen navigation indicates current page without tab selection semantics on web", () => {
  assert.deepEqual(catalogueNavigationState(true, true), {
    "aria-current": "page",
  });
  assert.deepEqual(catalogueNavigationState(false, true), {
    "aria-current": undefined,
  });
  assert.deepEqual(catalogueNavigationState(true, false), {
    accessibilityState: { selected: true },
  });
  assert.deepEqual(catalogueNavigationState(false, false), {
    accessibilityState: { selected: false },
  });
});

test("language controls expose explicit web state and preserve native state", () => {
  for (const value of [true, false]) {
    assert.deepEqual(catalogueLanguageRadioState(value, true), {
      accessibilityState: { checked: value },
      "aria-checked": value,
    });
    assert.deepEqual(catalogueLanguageRadioState(value, false), {
      accessibilityState: { checked: value },
    });
    assert.deepEqual(catalogueLanguageToggleState(value, true), {
      accessibilityState: { expanded: value },
      "aria-expanded": value,
    });
    assert.deepEqual(catalogueLanguageToggleState(value, false), {
      accessibilityState: { expanded: value },
    });
  }
});
