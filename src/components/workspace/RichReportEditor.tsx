import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Bold,
  BookmarkPlus,
  CheckCircle2,
  ChevronDown,
  Italic,
  List,
  ListOrdered,
  Redo2,
  Undo2,
  X,
} from 'lucide-react';
import {
  FieldOriginStatus,
  SmartPreset,
  SmartPresetCategory,
} from '../../types/octray';
import {
  escapeHtml,
  isRichHtml,
  normalizeToRichHtml,
  richHtmlToPlainText,
} from '../../utils/richText';

interface RichReportEditorProps {
  id: string;
  label: string;
  value: string;
  placeholder: string;
  readOnly: boolean;
  origin?: FieldOriginStatus;
  showAiBanner: boolean;
  presets: SmartPreset[];
  allowedPresetCategories: SmartPresetCategory[];
  defaultSaveCategory: SmartPresetCategory;
  minRows?: number;
  onChange: (nextHtml: string) => void;
  onMarkReviewed: () => void;
  onSaveNewPreset: (preset: Omit<SmartPreset, 'id' | 'createdAt'>) => void;
}

export const RichReportEditor: React.FC<RichReportEditorProps> = ({
  id,
  label,
  value,
  placeholder,
  readOnly,
  origin,
  showAiBanner,
  presets,
  allowedPresetCategories,
  defaultSaveCategory,
  minRows = 5,
  onChange,
  onMarkReviewed,
  onSaveNewPreset,
}) => {
  const editorRef = useRef<HTMLDivElement>(null);
  const presetsMenuRef = useRef<HTMLDivElement>(null);
  const savedRangeRef = useRef<Range | null>(null);
  const lastSyncedValueRef = useRef<string>('');
  const hasMountedRef = useRef(false);

  const [undoStack, setUndoStack] = useState<string[]>([]);
  const [redoStack, setRedoStack] = useState<string[]>([]);
  const [presetsOpen, setPresetsOpen] = useState(false);
  const [selectedText, setSelectedText] = useState('');
  const [hasSelection, setHasSelection] = useState(false);
  const [activeFormats, setActiveFormats] = useState({
    bold: false,
    italic: false,
    ul: false,
    ol: false,
  });

  // Save as Preset modal state
  const [saveModalOpen, setSaveModalOpen] = useState(false);
  const [presetName, setPresetName] = useState('');
  const [presetCategory, setPresetCategory] =
    useState<SmartPresetCategory>(defaultSaveCategory);
  const [presetContent, setPresetContent] = useState('');
  const [presetError, setPresetError] = useState('');

  // Sync incoming value; after mount, external updates (e.g., Generate/Standardize) remain undoable
  const normalizedIncoming = useMemo(() => normalizeToRichHtml(value), [value]);

  useEffect(() => {
    const el = editorRef.current;
    if (!el) return;
    if (!hasMountedRef.current) {
      el.innerHTML = normalizedIncoming;
      lastSyncedValueRef.current = normalizedIncoming;
      hasMountedRef.current = true;
      return;
    }
    if (normalizedIncoming !== lastSyncedValueRef.current) {
      const currentDom = normalizeToRichHtml(el.innerHTML);
      if (currentDom !== normalizedIncoming) {
        setUndoStack((prev) => [...prev.slice(-29), lastSyncedValueRef.current]);
        setRedoStack([]);
        el.innerHTML = normalizedIncoming;
      }
      lastSyncedValueRef.current = normalizedIncoming;
    }
  }, [normalizedIncoming]);

  const relevantPresets = useMemo(
    () =>
      presets.filter((p) => allowedPresetCategories.includes(p.category)),
    [presets, allowedPresetCategories]
  );

  const groupedPresets = useMemo(() => {
    const groups: Array<{ category: SmartPresetCategory; items: SmartPreset[] }> = [];
    for (const cat of allowedPresetCategories) {
      const items = relevantPresets.filter((p) => p.category === cat);
      if (items.length > 0) {
        groups.push({ category: cat, items });
      }
    }
    return groups;
  }, [relevantPresets, allowedPresetCategories]);

  const captureSelection = useCallback(() => {
    const el = editorRef.current;
    if (!el) return;
    const sel = window.getSelection();
    if (!sel || sel.rangeCount === 0) return;
    const range = sel.getRangeAt(0);
    if (!el.contains(range.commonAncestorContainer)) return;

    savedRangeRef.current = range.cloneRange();
    const text = range.toString();
    setSelectedText(text);
    setHasSelection(!range.collapsed && text.length > 0);

    try {
      setActiveFormats({
        bold: document.queryCommandState('bold'),
        italic: document.queryCommandState('italic'),
        ul: document.queryCommandState('insertUnorderedList'),
        ol: document.queryCommandState('insertOrderedList'),
      });
    } catch {
      // Ignore queryCommandState errors in detached nodes
    }
  }, []);

  useEffect(() => {
    const onSelChange = () => captureSelection();
    document.addEventListener('selectionchange', onSelChange);
    return () => document.removeEventListener('selectionchange', onSelChange);
  }, [captureSelection]);

  useEffect(() => {
    const onDocMouseDown = (e: MouseEvent) => {
      if (
        presetsMenuRef.current &&
        !presetsMenuRef.current.contains(e.target as Node)
      ) {
        setPresetsOpen(false);
      }
    };
    document.addEventListener('mousedown', onDocMouseDown);
    return () => document.removeEventListener('mousedown', onDocMouseDown);
  }, []);

  const commitEditorHtml = useCallback(
    (pushUndo: boolean, prevHtml?: string) => {
      const el = editorRef.current;
      if (!el) return;
      const nextHtml = normalizeToRichHtml(el.innerHTML);
      if (pushUndo && prevHtml !== undefined && prevHtml !== nextHtml) {
        setUndoStack((prev) => [...prev.slice(-29), prevHtml]);
        setRedoStack([]);
      }
      lastSyncedValueRef.current = nextHtml;
      onChange(nextHtml);
      captureSelection();
    },
    [onChange, captureSelection]
  );

  const restoreRange = () => {
    const el = editorRef.current;
    if (!el) return null;
    el.focus();
    const sel = window.getSelection();
    if (!sel) return null;

    if (savedRangeRef.current && el.contains(savedRangeRef.current.commonAncestorContainer)) {
      sel.removeAllRanges();
      sel.addRange(savedRangeRef.current);
      return sel.getRangeAt(0);
    }

    const fallback = document.createRange();
    fallback.selectNodeContents(el);
    fallback.collapse(false);
    sel.removeAllRanges();
    sel.addRange(fallback);
    return fallback;
  };

  const applyFormatCommand = (
    command: 'bold' | 'italic' | 'insertUnorderedList' | 'insertOrderedList'
  ) => {
    if (readOnly) return;
    const el = editorRef.current;
    if (!el) return;
    const prevHtml = normalizeToRichHtml(el.innerHTML);
    restoreRange();
    document.execCommand(command, false);
    commitEditorHtml(true, prevHtml);
  };

  const handleUndo = () => {
    if (readOnly || undoStack.length === 0) return;
    const el = editorRef.current;
    if (!el) return;
    const currentHtml = normalizeToRichHtml(el.innerHTML);
    const prev = undoStack[undoStack.length - 1];
    setUndoStack((s) => s.slice(0, -1));
    setRedoStack((s) => [...s, currentHtml]);
    el.innerHTML = prev;
    lastSyncedValueRef.current = prev;
    onChange(prev);
    el.focus();
  };

  const handleRedo = () => {
    if (readOnly || redoStack.length === 0) return;
    const el = editorRef.current;
    if (!el) return;
    const currentHtml = normalizeToRichHtml(el.innerHTML);
    const next = redoStack[redoStack.length - 1];
    setRedoStack((s) => s.slice(0, -1));
    setUndoStack((s) => [...s, currentHtml]);
    el.innerHTML = next;
    lastSyncedValueRef.current = next;
    onChange(next);
    el.focus();
  };

  const applyPreset = (preset: SmartPreset, mode: 'insert' | 'replace') => {
    if (readOnly) return;
    if (mode === 'replace' && !hasSelection) return;

    const el = editorRef.current;
    if (!el) return;
    const prevHtml = normalizeToRichHtml(el.innerHTML);

    const range = restoreRange();
    if (!range) return;

    const fullCompact = (el.textContent || '').replace(/\s+/g, '');
    const selectedCompact = range.toString().replace(/\s+/g, '');
    const isAllSelected =
      mode === 'replace' &&
      fullCompact.length > 0 &&
      selectedCompact.length >= fullCompact.length;

    const sel = window.getSelection();

    if (isAllSelected) {
      el.innerHTML = normalizeToRichHtml(preset.content);
      const afterRange = document.createRange();
      afterRange.selectNodeContents(el);
      afterRange.collapse(false);
      if (sel) {
        sel.removeAllRanges();
        sel.addRange(afterRange);
      }
      savedRangeRef.current = afterRange.cloneRange();
    } else {
      if (mode === 'insert') {
        range.collapse(false);
      } else {
        range.deleteContents();
      }

      const textNode = document.createTextNode(preset.content);
      range.insertNode(textNode);

      // Move caret immediately after inserted preset text
      const afterRange = document.createRange();
      afterRange.setStartAfter(textNode);
      afterRange.collapse(true);
      if (sel) {
        sel.removeAllRanges();
        sel.addRange(afterRange);
      }
      savedRangeRef.current = afterRange.cloneRange();
    }

    setSelectedText('');
    setHasSelection(false);
    setPresetsOpen(false);

    commitEditorHtml(true, prevHtml);
  };

  const handleOpenSavePreset = () => {
    setPresetName('');
    setPresetCategory(defaultSaveCategory);
    setPresetContent(selectedText.trim());
    setPresetError('');
    setSaveModalOpen(true);
  };

  const handleSavePresetSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!presetName.trim() || !presetContent.trim()) {
      setPresetError('Please enter both a preset name and preset content.');
      return;
    }
    onSaveNewPreset({
      name: presetName.trim(),
      category: presetCategory,
      content: presetContent.trim(),
    });
    setSaveModalOpen(false);
  };

  const isEmpty = !richHtmlToPlainText(value).trim();
  const isAiUnreviewed = origin === 'ai-unreviewed';

  const handleInput = () => {
    const el = editorRef.current;
    if (!el) return;
    const nextHtml = normalizeToRichHtml(el.innerHTML);
    if (nextHtml !== lastSyncedValueRef.current) {
      setUndoStack((prev) => [...prev.slice(-29), lastSyncedValueRef.current]);
      setRedoStack([]);
      lastSyncedValueRef.current = nextHtml;
      onChange(nextHtml);
    }
    captureSelection();
  };

  const handlePaste = (e: React.ClipboardEvent<HTMLDivElement>) => {
    if (readOnly) return;
    e.preventDefault();
    const plain = e.clipboardData.getData('text/plain');
    const el = editorRef.current;
    if (!el) return;
    const prevHtml = normalizeToRichHtml(el.innerHTML);
    const safeHtml = isRichHtml(plain)
      ? normalizeToRichHtml(plain)
      : escapeHtml(plain).replace(/\n/g, '<br>');
    document.execCommand('insertHTML', false, safeHtml);
    commitEditorHtml(true, prevHtml);
  };

  const minHeightPx = minRows * 22 + 16;

  return (
    <div className="space-y-1.5">
      {/* Section Header */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <label htmlFor={id} className="text-xs font-semibold text-[#17212D]">
          {label}
          <span className="ml-1 text-[#B91C1C]" aria-label="required">
            *
          </span>
        </label>

        <div className="flex items-center gap-2">
          {isAiUnreviewed && showAiBanner && (
            <div className="flex items-center gap-2">
              <span className="text-[11px] font-medium text-[#2563EB]">
                AI-generated draft — Requires radiologist review
              </span>
              {!readOnly && (
                <button
                  type="button"
                  onClick={onMarkReviewed}
                  className="rounded border border-[#2563EB]/40 bg-[#EFF6FF] px-2 py-0.5 text-[11px] font-medium text-[#2563EB] hover:bg-[#DBEAFE] transition-colors"
                >
                  Mark reviewed
                </button>
              )}
            </div>
          )}

          {origin === 'physician-reviewed' && (
            <span className="inline-flex items-center gap-1 text-[11px] font-medium text-[#15803D]">
              <CheckCircle2 className="w-3 h-3" aria-hidden="true" />
              <span>Reviewed</span>
            </span>
          )}
        </div>
      </div>

      {/* Editor Container with Compact Formatting + Smart Presets Toolbar */}
      <div
        className={`rounded-lg border transition-colors ${
          readOnly
            ? 'border-[#DCE2EA] bg-[#F8FAFC]'
            : isAiUnreviewed
            ? 'border-[#93C5FD] bg-[#F8FBFF] focus-within:border-[#2563EB]'
            : 'border-[#DCE2EA] bg-white focus-within:border-[#0F766E]'
        }`}
      >
        {!readOnly && (
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#DCE2EA] bg-[#F8FAFC] px-2.5 py-1.5 rounded-t-lg">
            {/* Compact Formatting Toolbar (Bold, Italic, Bulleted List, Numbered List, Undo, Redo) */}
            <div className="flex items-center gap-0.5">
              <button
                type="button"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => applyFormatCommand('bold')}
                className={`rounded p-1.5 transition-colors ${
                  activeFormats.bold
                    ? 'bg-[#0F766E] text-white'
                    : 'text-[#475569] hover:bg-white hover:text-[#17212D]'
                }`}
                title="Bold"
                aria-label="Bold"
              >
                <Bold className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => applyFormatCommand('italic')}
                className={`rounded p-1.5 transition-colors ${
                  activeFormats.italic
                    ? 'bg-[#0F766E] text-white'
                    : 'text-[#475569] hover:bg-white hover:text-[#17212D]'
                }`}
                title="Italic"
                aria-label="Italic"
              >
                <Italic className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => applyFormatCommand('insertUnorderedList')}
                className={`rounded p-1.5 transition-colors ${
                  activeFormats.ul
                    ? 'bg-[#0F766E] text-white'
                    : 'text-[#475569] hover:bg-white hover:text-[#17212D]'
                }`}
                title="Bulleted list"
                aria-label="Bulleted list"
              >
                <List className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => applyFormatCommand('insertOrderedList')}
                className={`rounded p-1.5 transition-colors ${
                  activeFormats.ol
                    ? 'bg-[#0F766E] text-white'
                    : 'text-[#475569] hover:bg-white hover:text-[#17212D]'
                }`}
                title="Numbered list"
                aria-label="Numbered list"
              >
                <ListOrdered className="w-3.5 h-3.5" />
              </button>

              <div className="h-4 w-px bg-[#DCE2EA] mx-1" aria-hidden="true" />

              <button
                type="button"
                onMouseDown={(e) => e.preventDefault()}
                onClick={handleUndo}
                disabled={undoStack.length === 0}
                className="rounded p-1.5 text-[#475569] hover:bg-white hover:text-[#17212D] disabled:opacity-35"
                title="Undo"
                aria-label={`Undo ${label}`}
              >
                <Undo2 className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onMouseDown={(e) => e.preventDefault()}
                onClick={handleRedo}
                disabled={redoStack.length === 0}
                className="rounded p-1.5 text-[#475569] hover:bg-white hover:text-[#17212D] disabled:opacity-35"
                title="Redo"
                aria-label={`Redo ${label}`}
              >
                <Redo2 className="w-3.5 h-3.5" />
              </button>
            </div>

            {/* Smart Presets Controls */}
            <div className="flex items-center gap-1.5" ref={presetsMenuRef}>
              <div className="relative">
                <button
                  type="button"
                  onMouseDown={(e) => {
                    e.preventDefault();
                    captureSelection();
                  }}
                  onClick={() => setPresetsOpen((o) => !o)}
                  className="inline-flex items-center gap-1 rounded border border-[#DCE2EA] bg-white px-2.5 py-1 text-[11px] font-medium text-[#17212D] hover:border-[#0F766E] transition-colors whitespace-nowrap"
                >
                  <span>Presets</span>
                  <ChevronDown className="w-3 h-3 text-[#64748B]" aria-hidden="true" />
                </button>

                {presetsOpen && (
                  <div className="absolute right-0 mt-1.5 w-80 rounded-lg border border-[#DCE2EA] bg-white shadow-xl z-40 overflow-hidden">
                    <div className="flex items-center justify-between border-b border-[#DCE2EA] bg-[#F8FAFC] px-3 py-2">
                      <span className="text-[11px] font-semibold text-[#17212D]">
                        Smart Presets ({label})
                      </span>
                      <span className="text-[10px] text-[#64748B]">
                        {hasSelection ? 'Selection active' : 'No text selected'}
                      </span>
                    </div>

                    <div className="max-h-72 overflow-y-auto clinical-scroll divide-y divide-[#DCE2EA]">
                      {groupedPresets.length === 0 ? (
                        <p className="px-3 py-4 text-xs text-[#64748B] text-center">
                          No presets available for this section.
                        </p>
                      ) : (
                        groupedPresets.map((group) => (
                          <div key={group.category} className="py-1.5">
                            <p className="px-3 py-1 text-[10px] font-bold uppercase tracking-wide text-[#64748B]">
                              {group.category}
                            </p>
                            {group.items.map((preset) => (
                              <div
                                key={preset.id}
                                className="px-3 py-2 hover:bg-[#F8FAFC] space-y-1.5"
                              >
                                <div className="flex items-start justify-between gap-2">
                                  <p className="text-xs font-semibold text-[#17212D]">
                                    {preset.name}
                                  </p>
                                  <div className="flex items-center gap-1 shrink-0">
                                    <button
                                      type="button"
                                      onMouseDown={(e) => e.preventDefault()}
                                      onClick={() => applyPreset(preset, 'insert')}
                                      className="rounded border border-[#DCE2EA] bg-white px-2 py-0.5 text-[10px] font-medium text-[#0F766E] hover:border-[#0F766E] hover:bg-[#F0FDFA]"
                                      title="Insert at cursor position"
                                    >
                                      Insert
                                    </button>
                                    <button
                                      type="button"
                                      onMouseDown={(e) => e.preventDefault()}
                                      onClick={() => applyPreset(preset, 'replace')}
                                      disabled={!hasSelection}
                                      title={
                                        hasSelection
                                          ? 'Replace selected text'
                                          : 'Select text in the editor to enable Replace'
                                      }
                                      className={`rounded border px-2 py-0.5 text-[10px] font-medium transition-colors ${
                                        hasSelection
                                          ? 'border-[#0F766E] bg-[#0F766E] text-white hover:bg-[#115E59]'
                                          : 'border-[#DCE2EA] bg-[#F8FAFC] text-[#94A3B8] cursor-not-allowed'
                                      }`}
                                    >
                                      Replace
                                    </button>
                                  </div>
                                </div>
                                <p className="text-[11px] text-[#64748B] line-clamp-2 leading-snug">
                                  {preset.content}
                                </p>
                              </div>
                            ))}
                          </div>
                        ))
                      )}
                    </div>
                  </div>
                )}
              </div>

              <button
                type="button"
                onMouseDown={(e) => {
                  e.preventDefault();
                  captureSelection();
                }}
                onClick={handleOpenSavePreset}
                className="inline-flex items-center gap-1 rounded border border-[#DCE2EA] bg-white px-2 py-1 text-[11px] font-medium text-[#17212D] hover:border-[#0F766E] transition-colors whitespace-nowrap"
                title="Save selected text as a reusable preset"
              >
                <BookmarkPlus className="w-3 h-3 text-[#0F766E]" aria-hidden="true" />
                <span>Save as Preset</span>
              </button>
            </div>
          </div>
        )}

        {/* ContentEditable Clinical Surface */}
        <div className="relative">
          {isEmpty && (
            <div className="pointer-events-none absolute left-3 top-2.5 text-[13.5px] text-[#94A3B8]">
              {placeholder}
            </div>
          )}
          <div
            ref={editorRef}
            id={id}
            role="textbox"
            aria-multiline="true"
            aria-label={label}
            contentEditable={!readOnly}
            suppressContentEditableWarning
            onInput={handleInput}
            onKeyUp={captureSelection}
            onMouseUp={captureSelection}
            onFocus={captureSelection}
            onPaste={handlePaste}
            style={{ minHeight: `${minHeightPx}px` }}
            className={`px-3 py-2.5 text-[13.5px] leading-relaxed focus:outline-none [&_ul]:list-disc [&_ul]:pl-5 [&_ul]:my-1 [&_ol]:list-decimal [&_ol]:pl-5 [&_ol]:my-1 [&_p]:mb-1 last:[&_p]:mb-0 ${
              readOnly ? 'text-[#475569]' : 'text-[#17212D]'
            }`}
          />
        </div>
      </div>

      {/* Save as Preset Modal */}
      {saveModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#0F1722]/60 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby={`save-preset-title-${id}`}
        >
          <div className="w-full max-w-md rounded-lg border border-[#DCE2EA] bg-white shadow-xl overflow-hidden">
            <div className="flex items-center justify-between border-b border-[#DCE2EA] px-5 py-3.5">
              <h3
                id={`save-preset-title-${id}`}
                className="text-sm font-semibold text-[#17212D]"
              >
                Save as Smart Preset
              </h3>
              <button
                type="button"
                onClick={() => setSaveModalOpen(false)}
                className="rounded p-1 text-[#64748B] hover:bg-[#F4F6F9] hover:text-[#17212D]"
                aria-label="Close modal"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSavePresetSubmit} className="p-5 space-y-4">
              {presetError && (
                <div className="rounded-md border border-[#FECACA] bg-[#FEF2F2] px-3 py-2 text-xs text-[#B91C1C]">
                  {presetError}
                </div>
              )}

              <div>
                <label className="block text-xs font-medium text-[#17212D] mb-1">
                  Preset Name
                </label>
                <input
                  type="text"
                  value={presetName}
                  onChange={(e) => setPresetName(e.target.value)}
                  placeholder="e.g. Clear Lung Fields"
                  className="w-full rounded-lg border border-[#DCE2EA] px-3 py-2 text-sm text-[#17212D] focus:border-[#0F766E] focus:outline-none"
                  required
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-[#17212D] mb-1">
                  Category
                </label>
                <select
                  value={presetCategory}
                  onChange={(e) =>
                    setPresetCategory(e.target.value as SmartPresetCategory)
                  }
                  className="w-full rounded-lg border border-[#DCE2EA] px-3 py-2 text-sm text-[#17212D] focus:border-[#0F766E] focus:outline-none"
                >
                  {allowedPresetCategories.map((cat) => (
                    <option key={cat} value={cat}>
                      {cat}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium text-[#17212D] mb-1">
                  Preset Content
                </label>
                <textarea
                  rows={4}
                  value={presetContent}
                  onChange={(e) => setPresetContent(e.target.value)}
                  placeholder="Enter or select report text to save..."
                  className="w-full rounded-lg border border-[#DCE2EA] px-3 py-2 text-xs leading-relaxed text-[#17212D] focus:border-[#0F766E] focus:outline-none"
                  required
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-[#DCE2EA]">
                <button
                  type="button"
                  onClick={() => setSaveModalOpen(false)}
                  className="rounded-lg border border-[#DCE2EA] bg-white px-4 py-2 text-xs font-medium text-[#17212D] hover:bg-[#F4F6F9]"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="rounded-lg bg-[#0F766E] px-4 py-2 text-xs font-semibold text-white hover:bg-[#115E59]"
                >
                  Save Preset
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
