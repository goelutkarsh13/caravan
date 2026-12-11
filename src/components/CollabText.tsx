"use client";

import { useEffect, useRef } from "react";
import type * as Y from "yjs";
import { applyTextDiff } from "@/lib/itinerary/model";

/**
 * A text input bound to a Y.Text.
 *
 * Local typing is applied to the Y.Text as a minimal splice. When the text
 * changes underneath us (someone else typing, or undo), the input is updated
 * and the caret is shifted by the remote insertions/deletions before it, so
 * your cursor stays where you were typing instead of jumping to the end.
 */
export function CollabText({
  text,
  multiline,
  className,
  placeholder,
  onFocus,
  onBlur,
  ariaLabel,
}: {
  text: Y.Text;
  multiline?: boolean;
  className?: string;
  placeholder?: string;
  onFocus?: () => void;
  onBlur?: () => void;
  ariaLabel?: string;
}) {
  const ref = useRef<HTMLInputElement & HTMLTextAreaElement>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.value = text.toString();
    const observer = (event: Y.YTextEvent) => {
      const next = text.toString();
      if (el.value === next) return; // our own keystroke
      let start = el.selectionStart ?? 0;
      let end = el.selectionEnd ?? 0;
      let index = 0;
      for (const op of event.delta) {
        if (op.retain) {
          index += op.retain;
        } else if (typeof op.insert === "string") {
          const len = op.insert.length;
          if (index <= start) start += len;
          if (index <= end) end += len;
          index += len;
        } else if (op.delete) {
          const del = op.delete;
          start -= Math.max(0, Math.min(del, start - index));
          end -= Math.max(0, Math.min(del, end - index));
        }
      }
      el.value = next;
      if (document.activeElement === el) el.setSelectionRange(start, end);
      if (multiline) autoGrow(el);
    };
    text.observe(observer);
    if (multiline) autoGrow(el);
    return () => text.unobserve(observer);
  }, [text, multiline]);

  const props = {
    ref,
    className,
    placeholder,
    "aria-label": ariaLabel,
    onFocus,
    onBlur,
    onInput: (e: React.FormEvent<HTMLInputElement | HTMLTextAreaElement>) => {
      applyTextDiff(text, e.currentTarget.value);
      if (multiline) autoGrow(e.currentTarget as HTMLTextAreaElement);
    },
  };
  return multiline ? <textarea rows={1} {...props} /> : <input {...props} />;
}

function autoGrow(el: HTMLTextAreaElement | HTMLInputElement) {
  if (el instanceof HTMLTextAreaElement) {
    el.style.height = "auto";
    el.style.height = `${el.scrollHeight}px`;
  }
}
