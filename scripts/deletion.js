// Deletion process loop for Gemini Bulk Delete Extension
(function () {
  "use strict";

  const ACTIVE_OVERLAY_SELECTOR = [
    '.cdk-overlay-container [role="menu"]',
    '.cdk-overlay-container .mat-mdc-menu-panel',
    '.cdk-overlay-container mat-dialog-container',
    '.cdk-overlay-container .mat-mdc-dialog-container',
    '.cdk-overlay-container [role="dialog"]'
  ].join(", ");

  const MENU_SELECTORS = [
    '.cdk-overlay-container .mat-mdc-menu-panel',
    '.cdk-overlay-container [role="menu"]',
    '.cdk-overlay-pane .mat-mdc-menu-content',
    '.mat-mdc-menu-panel',
    '[role="menu"]'
  ];

  const DIALOG_SELECTORS = [
    '.cdk-overlay-container .mat-mdc-dialog-container',
    '.cdk-overlay-container mat-dialog-container',
    '.cdk-overlay-container [role="dialog"]',
    '.mat-mdc-dialog-surface',
    '.mat-mdc-dialog-container',
    'mat-dialog-container',
    '[role="dialog"]:not(mat-sidenav):not(nav)',
    '.modal-container'
  ];

  const resolveConversationItem = (cb) => {
    return cb.closest('gem-nav-list-item[data-test-id="conversation"], [data-test-id="conversation"]') || cb.parentElement;
  };

  const findLiveTargetItem = (target) => {
    if (target.item && document.body.contains(target.item)) {
      return target.item;
    }
    const scope = document.getElementById("sidenav-section-content-chats") || document;
    if (target.conversationId) {
      const byId = scope.querySelector(`[data-test-id="conversation"][data-conversation-id="${target.conversationId}"]`);
      if (byId) return byId;
    }
    if (target.href) {
      const links = scope.querySelectorAll("a[href]");
      for (const link of links) {
        if (link.getAttribute("href") === target.href) {
          return link.closest('gem-nav-list-item[data-test-id="conversation"], [data-test-id="conversation"]') || link.parentElement;
        }
      }
    }
    return null;
  };

  const isHrefStillVisible = (href) => {
    if (!href) return false;
    const scope = document.getElementById("sidenav-section-content-chats") || document;
    const links = scope.querySelectorAll("a[href]");
    for (const link of links) {
      if (link.getAttribute("href") === href && window.isElementVisible(link)) {
        return true;
      }
    }
    return false;
  };

  const hasVisibleOverlay = () => {
    const overlays = document.querySelectorAll(ACTIVE_OVERLAY_SELECTOR);
    for (const overlay of overlays) {
      if (window.isElementVisible(overlay)) {
        return true;
      }
    }
    return false;
  };

  const dismissOpenOverlays = async () => {
    const dispatchEscape = (target) => {
      if (!target || typeof target.dispatchEvent !== "function") return;
      const init = { key: "Escape", code: "Escape", keyCode: 27, bubbles: true, cancelable: true, composed: true };
      target.dispatchEvent(new KeyboardEvent("keydown", init));
      target.dispatchEvent(new KeyboardEvent("keyup", init));
    };

    if (document.activeElement && document.activeElement !== document.body) {
      dispatchEscape(document.activeElement);
    }
    dispatchEscape(document.body);

    const backdrops = document.querySelectorAll(".cdk-overlay-backdrop");
    for (const backdrop of backdrops) {
      if (window.isElementVisible(backdrop)) {
        backdrop.click();
      }
    }

    for (let elapsed = 0; elapsed < 400; elapsed += 50) {
      if (!hasVisibleOverlay()) return;
      await window.delay(50);
    }
  };

  const unwrapNativeButton = (el) => {
    if (!el) return null;
    if (el.tagName === "BUTTON") return el;
    return el.querySelector("button") || el;
  };

  const queryActionsButtonInScope = (scope) => {
    if (!scope) return null;
    // Note: in Gemini's lr26 UI, data-test-id="actions-menu-button" is on the
    // <gem-icon-button> custom element host while mat-mdc-menu-trigger lives on
    // its child <button>. Always resolve down to the native <button>.
    const directSelectors = [
      '[data-test-id="actions-menu-button"] button',
      'button[data-test-id="actions-menu-button"]',
      'button.mat-mdc-menu-trigger',
      'button[aria-haspopup="menu"]',
      '.gem-conversation-actions-menu-button button',
      '.gem-conversation-actions-menu-button',
      'button[aria-label*="options" i]',
      'button[aria-label*="actions" i]',
      'button[aria-label*="menu" i]',
      'button[aria-label*="more" i]',
      'button.menu-button',
      'button.actions-button',
      '[data-test-id="actions-menu-button"]'
    ];
    for (const sel of directSelectors) {
      const match = scope.querySelector(sel);
      if (match) {
        return unwrapNativeButton(match);
      }
    }

    const iconNames = new Set(["more_vert", "more_horiz"]);
    const buttons = scope.querySelectorAll("button");
    for (const btn of buttons) {
      const icons = btn.querySelectorAll("mat-icon, .google-symbols, .material-icons");
      for (const icon of icons) {
        const fontIcon = (icon.getAttribute("fonticon") || "").trim().toLowerCase();
        const matName = (icon.getAttribute("data-mat-icon-name") || "").trim().toLowerCase();
        const text = (icon.textContent || "").trim().toLowerCase();
        if (iconNames.has(fontIcon) || iconNames.has(matName) || iconNames.has(text)) {
          return btn;
        }
      }
    }
    return null;
  };

  const isTriggerInteractive = (btn) => {
    if (!btn || window.isElementDisabled(btn)) return false;
    const style = window.getComputedStyle(btn);
    if (style && style.pointerEvents === "none") return false;
    return true;
  };

  const findActionsButton = async (row) => {
    const parentScope =
      row.parentElement && row.parentElement.querySelectorAll('[data-test-id="conversation"]').length === 1
        ? row.parentElement
        : null;

    const findOnce = () => queryActionsButtonInScope(row) || queryActionsButtonInScope(parentScope);

    // Wait briefly if row is virtualized or .hovered-trailing-content still has pointer-events: none
    let btn = findOnce();
    if (btn && isTriggerInteractive(btn) && window.isElementVisible(btn)) {
      return btn;
    }

    for (let elapsed = 0; elapsed < 600; elapsed += 50) {
      await window.delay(50);
      btn = findOnce();
      if (btn && isTriggerInteractive(btn) && window.isElementVisible(btn)) {
        return btn;
      }
    }
    return btn;
  };

  const waitForActiveMenuAndDeleteButton = async (row, actionsBtn) => {
    let retriedTrigger = false;
    for (let elapsed = 0; elapsed <= 3000; elapsed += 50) {
      if (window.GbdState.deletionAborted) return null;

      const panels = window.queryVisibleElements(MENU_SELECTORS, document);
      for (let i = panels.length - 1; i >= 0; i--) {
        const deleteBtn = window.findDeleteMenuItem(panels[i]);
        if (deleteBtn && !window.isElementDisabled(deleteBtn)) {
          return { panel: panels[i], deleteBtn };
        }
      }

      if (!retriedTrigger && elapsed >= 1000 && panels.length === 0) {
        retriedTrigger = true;
        window.hoverElement(row);
        const rowLink = row.querySelector("a");
        if (rowLink) window.hoverElement(rowLink);
        window.simulateClick(actionsBtn);
      }

      if (elapsed >= 3000) break;
      await window.delay(50);
    }
    return null;
  };

  const waitForActiveDialogAndConfirmButton = async () => {
    for (let elapsed = 0; elapsed <= 3000; elapsed += 50) {
      if (window.GbdState.deletionAborted) return null;

      const dialogs = window.queryVisibleElements(DIALOG_SELECTORS, document);
      for (let i = dialogs.length - 1; i >= 0; i--) {
        const confirmBtn = window.findConfirmDeleteButton(dialogs[i]);
        if (confirmBtn && !window.isElementDisabled(confirmBtn)) {
          return { dialog: dialogs[i], confirmBtn };
        }
      }

      if (elapsed >= 3000) break;
      await window.delay(50);
    }
    return null;
  };

  window.startDeletionProcess = async () => {
    if (window.GbdState.isDeleting) return; // A deletion run is already in progress
    const checkedBoxes = Array.from(document.querySelectorAll(".gbd-chat-checkbox:checked")).reverse();
    if (checkedBoxes.length === 0) return;

    const targets = checkedBoxes.map((cb) => {
      const item = resolveConversationItem(cb);
      const link = item ? item.querySelector('a[href*="/app/"], a[href]') : null;
      return {
        cb,
        item,
        conversationId: item ? item.getAttribute("data-conversation-id") : null,
        href: link ? link.getAttribute("href") : null
      };
    });

    const trashBtn = document.getElementById("gbd-trash-btn");
    const closeBtn = document.getElementById("gbd-close-btn");
    const container = document.querySelector(".gbd-controls-container");

    window.GbdState.isDeleting = true;
    window.GbdState.deletionAborted = false;

    if (trashBtn) {
      trashBtn.style.display = "none"; // Hide trash button during deletion
    }

    // Hide overlay container to prevent user from seeing dynamic menus/dialogs
    document.body.classList.add("gbd-deleting-active");

    // Disable all list checkboxes and the header checkbox to make them gray and unclickable
    const allCbs = document.querySelectorAll(".gbd-chat-checkbox, #gbd-select-all-cb");
    allCbs.forEach((cb) => {
      cb.disabled = true;
    });

    // Add progress class to container to make it a progress bar
    if (container) {
      container.classList.add("gbd-progress-active");

      const progressLabel = document.createElement("span");
      progressLabel.id = "gbd-progress-label";
      progressLabel.textContent = `Delete 0/${targets.length}`;
      if (closeBtn) {
        container.insertBefore(progressLabel, closeBtn);
      } else {
        container.appendChild(progressLabel);
      }
    }

    const total = targets.length;
    let current = 0;

    try {
      // Clear any lingering tooltips or open menus before automating rows
      await dismissOpenOverlays();

      for (const target of targets) {
        if (window.GbdState.deletionAborted) {
          window.debugLog("Exiting deletion loop early because user aborted.");
          break;
        }

        // Update progress bar styling and label
        if (container) {
          const progressLabel = document.getElementById("gbd-progress-label");
          if (progressLabel) {
            progressLabel.textContent = `Delete ${current}/${total}`;
          }
          const percent = (current / total) * 100;
          container.style.background = `linear-gradient(to right, rgba(var(--gbd-progress-rgb), 0.2) ${percent}%, rgba(var(--gbd-progress-rgb), 0.05) ${percent}%)`;
        }

        const item = findLiveTargetItem(target);
        if (!item) continue;

        try {
          if (typeof item.scrollIntoView === "function") {
            item.scrollIntoView({ block: "nearest" });
          }

          window.hoverElement(item);
          const rowLink = item.querySelector("a");
          if (rowLink) window.hoverElement(rowLink);

          const actionsBtn = await findActionsButton(item);
          if (!actionsBtn) {
            await dismissOpenOverlays();
            continue;
          }

          // 1. Open actions menu
          window.hoverElement(actionsBtn);
          window.simulateClick(actionsBtn);

          // 2. Wait for an active menu panel containing the native Delete item
          const menuResult = await waitForActiveMenuAndDeleteButton(item, actionsBtn);
          if (!menuResult) {
            await dismissOpenOverlays();
            continue;
          }
          if (window.GbdState.deletionAborted) break;

          // 3. Click the Delete menu item
          window.simulateClick(menuResult.deleteBtn);

          // 4. Wait for the confirmation dialog and its Confirm button
          const dialogResult = await waitForActiveDialogAndConfirmButton();
          if (!dialogResult) {
            await dismissOpenOverlays();
            continue;
          }
          if (window.GbdState.deletionAborted) break;

          // 5. Click the confirmation Delete button
          window.simulateClick(dialogResult.confirmBtn);

          // 6. Wait for the list item to be removed and the dialog overlay to close
          let removed = false;
          for (let i = 0; i < 50; i++) {
            if (window.GbdState.deletionAborted) break;
            const rowGone = !document.body.contains(item) || !window.isElementVisible(item);
            if (rowGone && !isHrefStillVisible(target.href)) {
              removed = true;
              break;
            }
            await window.delay(100);
          }

          for (let i = 0; i < 10; i++) {
            if (window.GbdState.deletionAborted || !window.isElementVisible(dialogResult.dialog)) break;
            await window.delay(100);
          }

          if (!removed) {
            await dismissOpenOverlays();
          } else {
            current++;
            if (target.cb && document.body.contains(target.cb)) {
              target.cb.checked = false;
            }
          }
        } catch (err) {
          await dismissOpenOverlays();
        }

        // Wait 300ms before doing the next deletion
        await window.delay(300);
      }

      // Set final progress bar state
      if (container && !window.GbdState.deletionAborted) {
        const progressLabel = document.getElementById("gbd-progress-label");
        if (progressLabel) {
          progressLabel.textContent = `Delete ${current}/${total}`;
        }
        const percent = (current / total) * 100;
        container.style.background = `linear-gradient(to right, rgba(var(--gbd-progress-rgb), 0.2) ${percent}%, rgba(var(--gbd-progress-rgb), 0.05) ${percent}%)`;
        await window.delay(150); // Small display delay for final state
      }
    } finally {
      const wasAborted = window.GbdState.deletionAborted;
      if (wasAborted || hasVisibleOverlay()) {
        await dismissOpenOverlays();
      }

      // Re-enable all checkboxes
      const allCheckboxes = document.querySelectorAll(".gbd-chat-checkbox, #gbd-select-all-cb");
      allCheckboxes.forEach((cb) => {
        cb.disabled = false;
      });

      // Cleanup UI changes from progress bar
      if (container) {
        container.classList.remove("gbd-progress-active");
        container.style.background = "";
        const progressLabel = document.getElementById("gbd-progress-label");
        if (progressLabel) {
          progressLabel.remove();
        }
      }

      if (trashBtn) {
        trashBtn.style.display = ""; // Show trash button again
      }

      // Restore overlays visibility
      document.body.classList.remove("gbd-deleting-active");

      window.GbdState.isDeleting = false;
      window.GbdState.deletionAborted = false;

      if (closeBtn) {
        closeBtn.disabled = false;
        closeBtn.style.opacity = "";
      }

      const remainingCheckedCount = Array.from(document.querySelectorAll(".gbd-chat-checkbox:checked")).filter((cb) => {
        const row = resolveConversationItem(cb);
        return row && document.body.contains(row) && window.isElementVisible(row);
      }).length;

      if (!wasAborted && remainingCheckedCount === 0) {
        window.exitMultiSelectMode();
      } else {
        window.handleCheckboxChange();
      }
    }
  };
})();
