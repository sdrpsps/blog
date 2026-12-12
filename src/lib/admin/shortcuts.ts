// Shift+Mod+S belongs to strikethrough in Tiptap. Leave other modifiers to the focused editor.
export function isSaveShortcut(event: KeyboardEvent) {
  return !event.defaultPrevented && !event.isComposing && !event.shiftKey && !event.altKey
    && event.metaKey !== event.ctrlKey && event.key.toLowerCase() === 's';
}
