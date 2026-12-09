import { EditorContent, useEditor, useEditorState, type JSONContent } from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import Highlight from '@tiptap/extension-highlight';

export interface ReportEditorProps {
  /** Initial document. Change the component key to load a different one. */
  initialDoc: JSONContent;
  onChange: (doc: JSONContent) => void;
  editable?: boolean;
}

const styles = [
  'h-full text-sm leading-6 text-slate-800 outline-none',
  '[&_h2]:mt-6 [&_h2:first-child]:mt-0 [&_h2]:mb-1 [&_h2]:text-base [&_h2]:font-bold',
  '[&_h3]:mt-4 [&_h3]:font-bold',
  '[&_ul]:list-disc [&_ul]:pl-5 [&_li]:my-1 [&_ol]:list-decimal [&_ol]:pl-5',
  '[&_mark]:bg-teal-100',
].join(' ');

export function ReportEditor({ initialDoc, onChange, editable = true }: ReportEditorProps) {
  const editor = useEditor({
    extensions: [StarterKit.configure({ heading: { levels: [2, 3] } }), Highlight],
    content: initialDoc,
    editable,
    editorProps: { attributes: { class: styles, 'aria-label': 'Report text', dir: 'ltr' } },
    onUpdate: ({ editor }) => onChange(editor.getJSON()),
  });

  const state = useEditorState({
    editor,
    selector: ({ editor }) => ({
      bold: editor?.isActive('bold') ?? false,
      italic: editor?.isActive('italic') ?? false,
      underline: editor?.isActive('underline') ?? false,
      heading: editor?.isActive('heading', { level: 3 }) ?? false,
      list: editor?.isActive('bulletList') ?? false,
      numbered: editor?.isActive('orderedList') ?? false,
    }),
  });

  if (!editor) return null;
  const run = () => editor.chain().focus();
  const tools: [string, string, boolean, () => void][] = [
    ['H', 'Heading', !!state?.heading, () => run().toggleHeading({ level: 3 }).run()],
    ['B', 'Bold', !!state?.bold, () => run().toggleBold().run()],
    ['I', 'Italic', !!state?.italic, () => run().toggleItalic().run()],
    ['U', 'Underline', !!state?.underline, () => run().toggleUnderline().run()],
    ['•', 'Bullet list', !!state?.list, () => run().toggleBulletList().run()],
    ['1.', 'Numbered list', !!state?.numbered, () => run().toggleOrderedList().run()],
    ['↶', 'Undo', false, () => run().undo().run()],
    ['↷', 'Redo', false, () => run().redo().run()],
  ];

  return (
    <div className="flex h-full min-h-0 flex-col">
      {editable && (
        <div className="flex flex-wrap gap-1 border-b border-slate-200 px-2 py-1" role="toolbar">
          {tools.map(([label, title, active, action]) => (
            <button
              key={title} type="button" title={title} aria-label={title} aria-pressed={active}
              className={`min-w-8 rounded px-2 py-1 text-sm font-semibold ${active ? 'bg-teal-700 text-white' : 'text-slate-600 hover:bg-slate-100'}`}
              onClick={action}
            >
              {label}
            </button>
          ))}
        </div>
      )}
      <div className="min-h-0 flex-1 overflow-y-auto bg-slate-100 p-3">
        <div className="mx-auto min-h-full max-w-3xl bg-white p-6 shadow-sm">
          <EditorContent editor={editor} />
        </div>
      </div>
    </div>
  );
}