// Utility helpers for Gemini Bulk Delete Extension
(function () {
  "use strict";

  window.debugLog = (...args) => {
    // console.log("[GBD Injector]", ...args);
  };

  window.debugWarn = (...args) => {
    // console.warn("[GBD Injector Warning]", ...args);
  };

  window.safeGetMessage = (messageName, substitutions = null, fallback = "") => {
    try {
      if (typeof chrome !== "undefined" && chrome.i18n && typeof chrome.i18n.getMessage === "function") {
        const msg = chrome.i18n.getMessage(messageName, substitutions);
        if (msg) return msg;
      }
    } catch (e) {
      // Extension context might be invalidated
    }
    return fallback;
  };

  window.isElementDisabled = (el) => {
    if (!el) return true;
    return Boolean(
      el.disabled ||
      el.getAttribute("aria-disabled") === "true" ||
      el.hasAttribute("data-disabled")
    );
  };

  window.isElementVisible = (el) => {
    if (!el || !el.isConnected || el.hidden || el.getAttribute("data-state") === "closed") {
      return false;
    }
    const style = window.getComputedStyle(el);
    if (!style || style.display === "none" || style.visibility === "hidden") {
      return false;
    }
    if (style.display === "contents") {
      return Array.from(el.children || []).some((child) => window.isElementVisible(child));
    }
    return el.getClientRects().length > 0;
  };

  // Collect unique visible elements matching any selector under parent
  window.queryVisibleElements = (selectors, parent = document) => {
    if (!parent) return [];
    const seen = new Set();
    const results = [];
    for (const sel of selectors) {
      try {
        const nodes = parent.querySelectorAll(sel);
        for (const el of nodes) {
          if (!seen.has(el) && window.isElementVisible(el)) {
            seen.add(el);
            results.push(el);
          }
        }
      } catch (e) {}
    }
    return results;
  };

  // Helper to query element from selectors list (preferring visible matches)
  window.querySelectors = (selectors, parent = document) => {
    if (!parent) return null;
    const visible = window.queryVisibleElements(selectors, parent);
    if (visible.length > 0) {
      return visible[0];
    }
    for (const sel of selectors) {
      try {
        const el = parent.querySelector(sel);
        if (el) return el;
      } catch (e) {}
    }
    return null;
  };

  // Selectors for the chats section header (toggle) button, newest Gemini markup first.
  // Gemini dropped data-test-id="expandable-section-toggle" in a recent update, so we
  // rely primarily on the stable aria-controls link to the chats content container.
  window.CHATS_HEADER_SELECTORS = [
    '[data-test-id="chats-expandable-section"] button.expandable-section-header',
    'button.expandable-section-header[aria-controls="sidenav-section-content-chats"]',
    'button[data-test-id="expandable-section-toggle"][aria-controls="sidenav-section-content-chats"]',
    'button[aria-controls="sidenav-section-content-chats"]'
  ];

  // Retrieve the chats section header button (where our controls are injected)
  window.getChatsHeaderButton = () => window.querySelectors(window.CHATS_HEADER_SELECTORS);

  // Find button or menuitem by text or aria-label fallback
  window.findButtonByText = (terms, parent = document) => {
    if (!parent) return null;
    const buttons = parent.querySelectorAll('button, [role="menuitem"]');
    for (const btn of buttons) {
      if (btn.classList && btn.classList.contains("gbd-select-menu-item")) {
        continue;
      }
      if (!window.isElementVisible(btn)) {
        continue;
      }
      const text = (btn.textContent || "").trim().toLowerCase();
      const label = (btn.getAttribute("aria-label") || "").toLowerCase();
      for (const term of terms) {
        const termLower = term.toLowerCase();
        if (text.includes(termLower) || label.includes(termLower)) {
          return btn;
        }
      }
    }
    return null;
  };

  // Locate the native Delete item inside a menu (excluding injected Select item)
  window.findDeleteMenuItem = (menuRoot = document) => {
    if (!menuRoot) return null;

    const explicitSelectors = [
      '[data-test-id="delete-button"]',
      'button[aria-label*="delete" i]',
      '[role="menuitem"][aria-label*="delete" i]',
      'button.delete-btn'
    ];
    for (const sel of explicitSelectors) {
      try {
        const candidates = menuRoot.querySelectorAll(sel);
        for (const el of candidates) {
          if ((!el.classList || !el.classList.contains("gbd-select-menu-item")) && window.isElementVisible(el)) {
            return el;
          }
        }
      } catch (e) {}
    }

    // Language-independent Material delete icon match across all locales
    const deleteIconNames = new Set(["delete", "delete_outline", "delete_forever"]);
    const items = menuRoot.querySelectorAll('button, [role="menuitem"]');
    for (const item of items) {
      if ((item.classList && item.classList.contains("gbd-select-menu-item")) || !window.isElementVisible(item)) {
        continue;
      }
      const icons = item.querySelectorAll("mat-icon, .google-symbols, .material-icons");
      for (const icon of icons) {
        const fontIcon = (icon.getAttribute("fonticon") || "").trim().toLowerCase();
        const matName = (icon.getAttribute("data-mat-icon-name") || "").trim().toLowerCase();
        const iconText = (icon.textContent || "").trim().toLowerCase();
        if (deleteIconNames.has(fontIcon) || deleteIconNames.has(matName) || deleteIconNames.has(iconText)) {
          return item;
        }
      }
    }

    return window.findButtonByText(["delete", "remove"], menuRoot);
  };

  // Locate the destructive Confirm button inside a confirmation dialog
  window.findConfirmDeleteButton = (dialogRoot = document) => {
    if (!dialogRoot) return null;

    const localizedCancel = window.safeGetMessage("deleteConversations_cancel", null, "cancel").trim().toLowerCase();
    const isCancelLabel = (el) => {
      const text = (el.textContent || "").trim().toLowerCase();
      return text === "cancel" || (localizedCancel && text === localizedCancel);
    };

    const explicitConfirmSelectors = [
      'button[data-test-id="confirm-button"]',
      '[data-test-id="confirm-button"] button',
      '[data-test-id="confirm-button"]',
      'gem-button[cdkfocusinitial] button',
      '[cdkfocusinitial] button',
      'button[cdkfocusinitial]',
      'button[aria-label*="confirm" i]',
      'button.confirm-btn'
    ];

    for (const sel of explicitConfirmSelectors) {
      try {
        const candidates = dialogRoot.querySelectorAll(sel);
        for (const el of candidates) {
          const btn = el.tagName === "BUTTON" ? el : (el.querySelector("button") || el);
          if (!window.isElementVisible(btn)) continue;
          if (sel.includes("cdkfocusinitial") && isCancelLabel(btn)) continue;
          return btn;
        }
      } catch (e) {}
    }

    const byText = window.findButtonByText(["delete", "confirm", "yes", "remove"], dialogRoot);
    if (byText) return byText;

    // Language-independent Material dialog action bar fallback (Cancel left, Confirm right)
    const actionsBar = dialogRoot.querySelector("mat-dialog-actions, .mat-mdc-dialog-actions, [mat-dialog-actions]") || dialogRoot;
    const actionButtons = Array.from(actionsBar.querySelectorAll("button")).filter((btn) => {
      if (!window.isElementVisible(btn)) return false;
      if (btn.hasAttribute("mat-dialog-close") || btn.classList.contains("close-button")) return false;
      const aria = (btn.getAttribute("aria-label") || "").toLowerCase();
      return !aria.includes("close");
    });
    if (actionButtons.length >= 2) {
      return actionButtons[actionButtons.length - 1];
    }
    return null;
  };

  // Wait for element to become visible and actionable
  window.waitForElement = (selectors, parent = document, timeout = 5000, type = "") => {
    return new Promise((resolve) => {
      const getElement = () => {
        let foundEl = null;
        if (type === "delete") {
          foundEl = window.findDeleteMenuItem(parent);
        } else if (type === "confirm") {
          foundEl = window.findConfirmDeleteButton(parent);
        }
        if (!foundEl && Array.isArray(selectors) && selectors.length > 0) {
          const matches = window.queryVisibleElements(selectors, parent);
          if (matches.length > 0) {
            foundEl = matches[matches.length - 1];
          }
        }
        return foundEl;
      };

      const el = getElement();
      if (el && window.isElementVisible(el) && !window.isElementDisabled(el)) {
        return resolve(el);
      }

      let elapsed = 0;
      const interval = setInterval(() => {
        elapsed += 100;
        const foundEl = getElement();
        if (foundEl && window.isElementVisible(foundEl) && !window.isElementDisabled(foundEl)) {
          clearInterval(interval);
          resolve(foundEl);
        } else if (elapsed >= timeout) {
          clearInterval(interval);
          resolve(null);
        }
      }, 100);
    });
  };

  window.delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

  // Dispatch hover pointer/mouse events to reveal lazy row action buttons
  window.hoverElement = (el) => {
    if (!el) return;
    const init = { bubbles: true, cancelable: true, composed: true, view: window };
    try {
      if (typeof PointerEvent === "function") {
        el.dispatchEvent(new PointerEvent("pointerenter", { ...init, pointerId: 1, pointerType: "mouse", isPrimary: true }));
        el.dispatchEvent(new PointerEvent("pointerover", { ...init, pointerId: 1, pointerType: "mouse", isPrimary: true }));
      }
      el.dispatchEvent(new MouseEvent("mouseenter", init));
      el.dispatchEvent(new MouseEvent("mouseover", init));
    } catch (e) {}
  };

  // Simulate full pointer + mouse click flow
  window.simulateClick = (el) => {
    if (!el) return;
    try {
      if (typeof el.focus === "function") {
        el.focus({ preventScroll: true });
      }
      const baseInit = { bubbles: true, cancelable: true, composed: true, button: 0, view: window };
      const pointerInit = { ...baseInit, pointerId: 1, pointerType: "mouse", isPrimary: true };
      const HasPointer = typeof PointerEvent === "function";

      if (HasPointer) {
        el.dispatchEvent(new PointerEvent("pointerover", pointerInit));
      }
      el.dispatchEvent(new MouseEvent("mouseover", baseInit));

      if (HasPointer) {
        el.dispatchEvent(new PointerEvent("pointerdown", { ...pointerInit, buttons: 1 }));
      }
      el.dispatchEvent(new MouseEvent("mousedown", { ...baseInit, buttons: 1 }));

      if (HasPointer) {
        el.dispatchEvent(new PointerEvent("pointerup", { ...pointerInit, buttons: 0 }));
      }
      el.dispatchEvent(new MouseEvent("mouseup", { ...baseInit, buttons: 0 }));

      el.click();
    } catch (e) {
      el.click();
    }
  };
})();
