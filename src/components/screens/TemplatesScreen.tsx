import React, { useEffect, useMemo, useState } from 'react';
import {
  Eye,
  GripVertical,
  Plus,
  Save,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import {
  ExaminationType,
  ModalityType,
  ReportTemplate,
} from '../../types/octray';
import { STANDARD_TEMPLATE_SECTIONS } from '../../data/seedData';
import { formatClinicalDateTime } from '../../services/pdfGenerator';
import { ConfirmDialog } from '../common/ConfirmDialog';

interface TemplatesScreenProps {
  templates: ReportTemplate[];
  onSaveTemplate: (template: ReportTemplate) => void;
  onDeleteTemplate: (templateId: string) => void;
  onNotify: (
    title: string,
    description?: string,
    tone?: 'success' | 'info' | 'warning' | 'error'
  ) => void;
}

const MODALITY_OPTIONS: Array<ModalityType | 'All'> = [
  'All',
  'XR',
  'CT',
  'MRI',
  'US',
];

const EXAM_TYPE_OPTIONS: Array<ExaminationType | 'All'> = [
  'All',
  'Chest Radiograph (PA & Lateral)',
  'CT Head without Contrast',
  'MRI Knee (Right)',
  'CT Abdomen & Pelvis with Contrast',
  'MRI Lumbar Spine',
];

export const TemplatesScreen: React.FC<TemplatesScreenProps> = ({
  templates,
  onSaveTemplate,
  onDeleteTemplate,
  onNotify,
}) => {
  const [selectedId, setSelectedId] = useState<string>(templates[0]?.id ?? '');
  const [isCreatingNew, setIsCreatingNew] = useState(false);
  const [draft, setDraft] = useState<ReportTemplate>(() =>
    structuredClone(templates[0])
  );
  const [deleteConfirmOpen, setDeleteConfirmOpen] = useState(false);
  const [previewModalOpen, setPreviewModalOpen] = useState(false);

  // Available Templates filters
  const [searchQuery, setSearchQuery] = useState('');
  const [modalityFilter, setModalityFilter] = useState<string>('ALL');
  const [examTypeFilter, setExamTypeFilter] = useState<string>('ALL');

  // Drag-and-drop state for report sections
  const [draggedIndex, setDraggedIndex] = useState<number | null>(null);
  const [dragOverIndex, setDragOverIndex] = useState<number | null>(null);

  const selectedTemplate =
    templates.find((t) => t.id === selectedId) ?? templates[0];

  useEffect(() => {
    if (isCreatingNew) return;
    if (selectedTemplate) {
      if (selectedTemplate.id !== selectedId) {
        setSelectedId(selectedTemplate.id);
      }
      setDraft(structuredClone(selectedTemplate));
    }
  }, [selectedId, selectedTemplate, isCreatingNew]);

  useEffect(() => {
    if (!previewModalOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setPreviewModalOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [previewModalOpen]);

  const filteredTemplates = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return templates.filter((tpl) => {
      if (
        q &&
        !tpl.name.toLowerCase().includes(q) &&
        !tpl.modality.toLowerCase().includes(q) &&
        !tpl.examinationType.toLowerCase().includes(q)
      ) {
        return false;
      }
      if (modalityFilter !== 'ALL' && tpl.modality !== modalityFilter) {
        return false;
      }
      if (examTypeFilter !== 'ALL' && tpl.examinationType !== examTypeFilter) {
        return false;
      }
      return true;
    });
  }, [templates, searchQuery, modalityFilter, examTypeFilter]);

  const isOnlyRemainingDefault =
    !isCreatingNew &&
    (templates.length <= 1 ||
      (selectedTemplate?.isDefault &&
        templates.filter((t) => t.isDefault).length <= 1));

  const handleCreateNewTemplate = () => {
    const created: ReportTemplate = {
      id: `tpl-${Date.now()}`,
      name: '',
      modality: 'All',
      examinationType: 'All',
      isDefault: false,
      normalPresetFields: {
        findings:
          'Anatomical structures within the imaged field demonstrate unremarkable morphology.',
        impression: 'No acute imaging abnormality identified.',
        comparison: 'None Available',
        technique: 'Standard departmental imaging protocol.',
      },
      // All five sections enabled by default for new templates
      sections: structuredClone(STANDARD_TEMPLATE_SECTIONS),
      updatedAt: new Date().toISOString(),
    };
    setIsCreatingNew(true);
    setSelectedId(created.id);
    setDraft(structuredClone(created));
    onNotify(
      'New template draft',
      'Enter template name, configure sections, and click Save template.',
      'info'
    );
  };

  const handleRequestDelete = () => {
    if (isCreatingNew) {
      setIsCreatingNew(false);
      if (templates[0]) {
        setSelectedId(templates[0].id);
        setDraft(structuredClone(templates[0]));
      }
      onNotify('Draft discarded', 'Returned to existing templates.', 'info');
      return;
    }
    if (isOnlyRemainingDefault) {
      onNotify(
        'Cannot delete default template',
        'At least one default template must remain available.',
        'warning'
      );
      return;
    }
    setDeleteConfirmOpen(true);
  };

  const handleConfirmDelete = () => {
    if (!selectedTemplate || isOnlyRemainingDefault) {
      setDeleteConfirmOpen(false);
      return;
    }
    const deletedId = selectedTemplate.id;
    const deletedName = selectedTemplate.name;
    const nextFallback = templates.find((t) => t.id !== deletedId);
    onDeleteTemplate(deletedId);
    if (nextFallback) {
      setSelectedId(nextFallback.id);
    }
    setDeleteConfirmOpen(false);
    onNotify('Template deleted', `${deletedName} removed.`, 'info');
  };

  const toggleSectionEnabled = (index: number) => {
    setDraft((prev) => {
      const nextSections = [...prev.sections];
      nextSections[index] = {
        ...nextSections[index],
        enabled: !nextSections[index].enabled,
      };
      return { ...prev, sections: nextSections };
    });
  };

  const reorderSections = (fromIdx: number, toIdx: number) => {
    if (fromIdx === toIdx || fromIdx < 0 || toIdx < 0) return;
    setDraft((prev) => {
      const nextSections = [...prev.sections];
      const [moved] = nextSections.splice(fromIdx, 1);
      nextSections.splice(toIdx, 0, moved);
      return { ...prev, sections: nextSections };
    });
  };

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    if (!draft.name.trim()) {
      onNotify(
        'Template name required',
        'Enter a template name before saving.',
        'warning'
      );
      return;
    }
    const updated: ReportTemplate = {
      ...draft,
      name: draft.name.trim(),
      updatedAt: new Date().toISOString(),
    };
    setIsCreatingNew(false);
    setSelectedId(updated.id);
    onSaveTemplate(updated);
    onNotify('Template saved', `${updated.name} updated.`, 'success');
  };

  return (
    <div className="p-6 space-y-6 max-w-[1440px] mx-auto">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-[#17212D]">Templates</h1>
          <p className="mt-1 text-sm text-[#64748B]">
            Filter templates, configure modality metadata, enable sections, and reorder report structure.
          </p>
        </div>

        <button
          type="button"
          onClick={handleCreateNewTemplate}
          className="inline-flex items-center gap-2 rounded-lg bg-[#0F766E] px-4 py-2.5 text-sm font-medium text-white hover:bg-[#115E59] transition-colors whitespace-nowrap"
        >
          <Plus className="w-4 h-4" aria-hidden="true" />
          <span>New template</span>
        </button>
      </div>

      {/* Two-Column Layout: Available Templates (Left) + Template Configuration (Right) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left Column: Available Templates with Search, Modality, and Examination Type filters */}
        <div className="lg:col-span-4 rounded-lg border border-[#DCE2EA] bg-white overflow-hidden">
          <div className="border-b border-[#DCE2EA] bg-[#F8FAFC] px-4 py-3">
            <h2 className="text-xs font-semibold text-[#17212D]">
              Available Templates ({filteredTemplates.length})
            </h2>
          </div>

          <div className="border-b border-[#DCE2EA] p-3 space-y-2.5 bg-white">
            <div className="relative">
              <Search
                className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-[#64748B]"
                aria-hidden="true"
              />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search templates..."
                className="w-full rounded-lg border border-[#DCE2EA] bg-[#F8FAFC] pl-8 pr-3 py-1.5 text-xs text-[#17212D] placeholder:text-[#94A3B8] focus:border-[#0F766E] focus:bg-white focus:outline-none"
              />
            </div>

            <div className="grid grid-cols-2 gap-2">
              <select
                value={modalityFilter}
                onChange={(e) => setModalityFilter(e.target.value)}
                aria-label="Filter templates by modality"
                className="rounded-lg border border-[#DCE2EA] bg-white px-2.5 py-1.5 text-xs text-[#17212D] focus:border-[#0F766E] focus:outline-none"
              >
                <option value="ALL">All Modalities</option>
                {MODALITY_OPTIONS.map((m) => (
                  <option key={m} value={m}>
                    {m === 'All' ? 'All (General)' : m}
                  </option>
                ))}
              </select>

              <select
                value={examTypeFilter}
                onChange={(e) => setExamTypeFilter(e.target.value)}
                aria-label="Filter templates by examination type"
                className="rounded-lg border border-[#DCE2EA] bg-white px-2.5 py-1.5 text-xs text-[#17212D] focus:border-[#0F766E] focus:outline-none"
              >
                <option value="ALL">All Exam Types</option>
                {EXAM_TYPE_OPTIONS.map((ex) => (
                  <option key={ex} value={ex}>
                    {ex === 'All' ? 'All Examinations' : ex}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="divide-y divide-[#DCE2EA] max-h-[540px] overflow-y-auto clinical-scroll">
            {filteredTemplates.length === 0 ? (
              <p className="px-4 py-8 text-center text-xs text-[#64748B]">
                No templates match the active filters.
              </p>
            ) : (
              filteredTemplates.map((tpl) => {
                const active = !isCreatingNew && tpl.id === selectedId;
                return (
                  <button
                    key={tpl.id}
                    type="button"
                    onClick={() => {
                      setIsCreatingNew(false);
                      setSelectedId(tpl.id);
                    }}
                    className={`w-full text-left px-4 py-3.5 transition-colors ${
                      active ? 'bg-[#F0FDFA]' : 'hover:bg-[#F8FAFC]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-sm font-semibold text-[#17212D] truncate">
                        {tpl.name}
                      </span>
                      {tpl.isDefault && (
                        <span className="text-[11px] font-semibold text-[#0F766E] shrink-0">
                          Default
                        </span>
                      )}
                    </div>
                    <p className="mt-1 text-xs text-[#64748B] truncate">
                      {tpl.modality === 'All' ? 'All Modalities' : tpl.modality} ·{' '}
                      {tpl.examinationType === 'All'
                        ? 'All Examination Types'
                        : tpl.examinationType}
                    </p>
                    <p className="mt-1 text-[11px] text-[#94A3B8] tabular-nums">
                      {tpl.sections.filter((s) => s.enabled).length} enabled sections ·
                      Updated {formatClinicalDateTime(tpl.updatedAt)}
                    </p>
                  </button>
                );
              })
            )}
          </div>
        </div>

        {/* Right Column: Template Configuration */}
        <form
          onSubmit={handleSave}
          className="lg:col-span-8 rounded-lg border border-[#DCE2EA] bg-white overflow-hidden"
        >
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#DCE2EA] bg-[#F8FAFC] px-5 py-3.5">
            <h2 className="text-sm font-semibold text-[#17212D]">
              Template Configuration
            </h2>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setPreviewModalOpen(true)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#DCE2EA] bg-white px-3 py-1.5 text-xs font-medium text-[#17212D] hover:bg-[#F4F6F9] transition-colors whitespace-nowrap"
              >
                <Eye className="w-3.5 h-3.5 text-[#64748B]" aria-hidden="true" />
                <span>Preview</span>
              </button>

              <button
                type="button"
                onClick={handleRequestDelete}
                disabled={isOnlyRemainingDefault}
                title={
                  isOnlyRemainingDefault
                    ? 'The last remaining default template cannot be deleted'
                    : 'Delete selected template'
                }
                className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                  isOnlyRemainingDefault
                    ? 'border-[#DCE2EA] bg-[#F8FAFC] text-[#94A3B8] cursor-not-allowed'
                    : 'border-[#FECACA] bg-white text-[#B91C1C] hover:bg-[#FEF2F2]'
                }`}
              >
                <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Delete</span>
              </button>

              <button
                type="submit"
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#0F766E] px-4 py-1.5 text-xs font-semibold text-white hover:bg-[#115E59]"
              >
                <Save className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Save template</span>
              </button>
            </div>
          </div>

          <div className="p-5 space-y-5">
            {/* Template Name, Modality, Examination Type */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div className="sm:col-span-1">
                <label
                  htmlFor="template-name-input"
                  className="block text-xs font-medium text-[#17212D] mb-1"
                >
                  Template Name
                </label>
                <input
                  id="template-name-input"
                  type="text"
                  value={draft.name}
                  onChange={(e) => setDraft({ ...draft, name: e.target.value })}
                  placeholder="Enter template name"
                  className="w-full rounded-lg border border-[#DCE2EA] px-3 py-2 text-sm text-[#17212D] placeholder:text-[#94A3B8] focus:border-[#0F766E] focus:outline-none"
                />
              </div>

              <div>
                <label
                  htmlFor="template-modality-select"
                  className="block text-xs font-medium text-[#17212D] mb-1"
                >
                  Modality
                </label>
                <select
                  id="template-modality-select"
                  value={draft.modality}
                  onChange={(e) =>
                    setDraft({
                      ...draft,
                      modality: e.target.value as ModalityType | 'All',
                    })
                  }
                  className="w-full rounded-lg border border-[#DCE2EA] bg-white px-3 py-2 text-sm text-[#17212D] focus:border-[#0F766E] focus:outline-none"
                >
                  {MODALITY_OPTIONS.map((m) => (
                    <option key={m} value={m}>
                      {m === 'All' ? 'All Modalities' : m}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label
                  htmlFor="template-exam-type-select"
                  className="block text-xs font-medium text-[#17212D] mb-1"
                >
                  Examination Type
                </label>
                <select
                  id="template-exam-type-select"
                  value={draft.examinationType}
                  onChange={(e) =>
                    setDraft({
                      ...draft,
                      examinationType: e.target.value as ExaminationType | 'All',
                    })
                  }
                  className="w-full rounded-lg border border-[#DCE2EA] bg-white px-3 py-2 text-sm text-[#17212D] focus:border-[#0F766E] focus:outline-none"
                >
                  {EXAM_TYPE_OPTIONS.map((ex) => (
                    <option key={ex} value={ex}>
                      {ex === 'All' ? 'All Examination Types' : ex}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {/* Drag-and-Drop Report Sections */}
            <div className="space-y-2 pt-1">
              <div className="flex items-center justify-between">
                <p className="text-xs font-semibold text-[#17212D]">
                  Report Sections (Drag to reorder)
                </p>
                <span className="text-[11px] text-[#64748B]">
                  Workspace order stays independent
                </span>
              </div>

              <div className="rounded-lg border border-[#DCE2EA] divide-y divide-[#DCE2EA] bg-white overflow-hidden">
                {draft.sections.map((section, idx) => {
                  const isDragged = draggedIndex === idx;
                  const isDropTarget =
                    dragOverIndex === idx && draggedIndex !== idx;

                  return (
                    <div
                      key={section.key}
                      draggable
                      onDragStart={(e) => {
                        setDraggedIndex(idx);
                        e.dataTransfer.effectAllowed = 'move';
                        e.dataTransfer.setData('text/plain', String(idx));
                      }}
                      onDragOver={(e) => {
                        e.preventDefault();
                        e.dataTransfer.dropEffect = 'move';
                        if (dragOverIndex !== idx) {
                          setDragOverIndex(idx);
                        }
                      }}
                      onDrop={(e) => {
                        e.preventDefault();
                        const fromStr = e.dataTransfer.getData('text/plain');
                        const fromIdx =
                          draggedIndex !== null ? draggedIndex : Number(fromStr);
                        if (!Number.isNaN(fromIdx)) {
                          reorderSections(fromIdx, idx);
                        }
                        setDraggedIndex(null);
                        setDragOverIndex(null);
                      }}
                      onDragEnd={() => {
                        setDraggedIndex(null);
                        setDragOverIndex(null);
                      }}
                      className={`flex items-center justify-between gap-3 px-3.5 py-2.5 transition-colors select-none cursor-grab active:cursor-grabbing ${
                        isDragged
                          ? 'bg-[#F0FDFA] opacity-60'
                          : isDropTarget
                          ? 'bg-[#EFF6FF] border-t-2 border-t-[#0F766E]'
                          : 'hover:bg-[#F8FAFC]'
                      }`}
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <GripVertical
                          className="w-4 h-4 text-[#94A3B8] shrink-0"
                          aria-hidden="true"
                        />
                        <span className="font-mono text-xs text-[#64748B] tabular-nums">
                          {idx + 1}.
                        </span>
                        <span className="text-sm font-medium text-[#17212D] truncate">
                          {section.label}
                        </span>
                      </div>

                      <label className="inline-flex items-center gap-1.5 text-xs font-medium text-[#17212D] cursor-pointer shrink-0">
                        <input
                          type="checkbox"
                          checked={section.enabled}
                          onChange={() => toggleSectionEnabled(idx)}
                          className="rounded accent-[#0F766E]"
                        />
                        <span>Enabled</span>
                      </label>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Normal Findings Quick-Insert Preset */}
            <div className="space-y-3 border-t border-[#DCE2EA] pt-4">
              <p className="text-xs font-semibold text-[#17212D]">
                Normal Findings Preset
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs text-[#64748B] mb-1">
                    Default normal findings text
                  </label>
                  <textarea
                    rows={3}
                    value={draft.normalPresetFields.findings || ''}
                    onChange={(e) =>
                      setDraft({
                        ...draft,
                        normalPresetFields: {
                          ...draft.normalPresetFields,
                          findings: e.target.value,
                        },
                      })
                    }
                    className="w-full rounded-lg border border-[#DCE2EA] px-3 py-2 text-xs leading-relaxed text-[#17212D] focus:border-[#0F766E] focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs text-[#64748B] mb-1">
                    Default normal impression text
                  </label>
                  <textarea
                    rows={3}
                    value={draft.normalPresetFields.impression || ''}
                    onChange={(e) =>
                      setDraft({
                        ...draft,
                        normalPresetFields: {
                          ...draft.normalPresetFields,
                          impression: e.target.value,
                        },
                      })
                    }
                    className="w-full rounded-lg border border-[#DCE2EA] px-3 py-2 text-xs leading-relaxed text-[#17212D] focus:border-[#0F766E] focus:outline-none"
                  />
                </div>
              </div>
            </div>
          </div>
        </form>
      </div>

      {/* Report Structure Preview Modal */}
      {previewModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#0F1722]/60 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="template-preview-modal-title"
          onClick={() => setPreviewModalOpen(false)}
        >
          <div
            className="flex max-h-[85vh] w-full max-w-2xl flex-col rounded-lg border border-[#DCE2EA] bg-white shadow-xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-[#DCE2EA] bg-[#F8FAFC] px-5 py-3.5 shrink-0">
              <div>
                <h3
                  id="template-preview-modal-title"
                  className="text-sm font-semibold text-[#17212D]"
                >
                  Report Structure Preview
                </h3>
                <p className="text-xs text-[#64748B]">
                  {draft.modality === 'All' ? 'All Modalities' : draft.modality} ·{' '}
                  {draft.examinationType === 'All'
                    ? 'All Examination Types'
                    : draft.examinationType}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPreviewModalOpen(false)}
                className="rounded-lg p-1.5 text-[#64748B] hover:bg-white hover:text-[#17212D]"
                aria-label="Close template preview"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto clinical-scroll p-6 bg-[#F4F6F9]">
              <div className="rounded-md border border-[#DCE2EA] bg-white p-6 space-y-5">
                <div className="border-b border-[#DCE2EA] pb-3">
                  <p className="text-base font-bold text-[#17212D]">
                    {draft.name.trim() || 'Untitled Template'}
                  </p>
                  <p className="mt-0.5 text-xs text-[#64748B] tabular-nums">
                    {draft.sections.filter((s) => s.enabled).length} of{' '}
                    {draft.sections.length} sections enabled
                  </p>
                </div>

                {draft.sections.filter((s) => s.enabled).length === 0 ? (
                  <p className="py-8 text-center text-xs italic text-[#64748B]">
                    No sections enabled. Enable at least one section to preview the report structure.
                  </p>
                ) : (
                  <div className="space-y-4">
                    {draft.sections
                      .filter((s) => s.enabled)
                      .map((s, idx) => (
                        <div key={s.key} className="space-y-1">
                          <h4 className="border-b border-[#DCE2EA] pb-1 text-xs font-bold uppercase tracking-wide text-[#0F766E]">
                            {idx + 1}. {s.label}
                          </h4>
                          <p className="text-xs leading-relaxed text-[#475569]">
                            {draft.normalPresetFields[s.key] || s.placeholder}
                          </p>
                        </div>
                      ))}
                  </div>
                )}
              </div>
            </div>

            <div className="flex items-center justify-end border-t border-[#DCE2EA] bg-white px-5 py-3 shrink-0">
              <button
                type="button"
                onClick={() => setPreviewModalOpen(false)}
                className="rounded-lg border border-[#DCE2EA] bg-white px-4 py-1.5 text-xs font-medium text-[#17212D] hover:bg-[#F4F6F9]"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      <ConfirmDialog
        open={deleteConfirmOpen}
        title="Delete report template?"
        description="This removes the selected template from local storage. Any studies using it will fall back to the default template."
        tone="danger"
        details={
          selectedTemplate
            ? [{ label: 'Template', value: selectedTemplate.name }]
            : undefined
        }
        actions={[
          {
            label: 'Cancel',
            variant: 'secondary',
            onClick: () => setDeleteConfirmOpen(false),
          },
          {
            label: 'Delete template',
            variant: 'danger',
            onClick: handleConfirmDelete,
          },
        ]}
        onClose={() => setDeleteConfirmOpen(false)}
      />
    </div>
  );
};
