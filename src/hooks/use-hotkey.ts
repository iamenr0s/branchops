"use client";

import { useEffect } from "react";

function isTyping(target: EventTarget | null) {
  const el = target as HTMLElement | null;
  if (!el) return false;
  if (el.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(el.tagName)) return true;
  // Menus, listboxes and dialogs use letter keys for type-ahead; don't also act on the page behind them.
  return !!el.closest?.('[role="menu"],[role="listbox"],[role="dialog"],[role="alertdialog"],[role="combobox"]');
}

/**
 * Registers a single-key shortcut (ignored while typing) or a mod+key shortcut (works everywhere).
 * `key` examples: "/", "r", "?", "mod+k".
 */
export function useHotkey(key: string, handler: (e: KeyboardEvent) => void) {
  useEffect(() => {
    const mod = key.startsWith("mod+");
    const k = mod ? key.slice(4) : key;
    const onKey = (e: KeyboardEvent) => {
      if (mod) {
        if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === k) {
          e.preventDefault();
          handler(e);
        }
        return;
      }
      if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey || isTyping(e.target)) return;
      if (e.key === k) {
        e.preventDefault();
        handler(e);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [key, handler]);
}
