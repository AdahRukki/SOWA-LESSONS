import {mathSourceHTML} from './lessonMath.mjs';
import { useEffect, useState, useRef, useMemo } from 'react';
import { useEditor } from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import Table from '@tiptap/extension-table';
import TableRow from '@tiptap/extension-table-row';
import TableHeader from '@tiptap/extension-table-header';
import TableCell from '@tiptap/extension-table-cell';
import { LayoutImage } from './LayoutImage';
import PagedEditor from './PagedEditor';
import EditorToolbar from './EditorToolbar';
import { editorFormatting } from './EditorFormatting';
import { lessonHeading, lessonContext } from './paperLayout';
import { WeekPdfButton } from './WeekPdfButton';
import { DEFAULT_SETTINGS } from './DocumentSettings';
import ImageLayoutControls from './ImageLayoutControls';
import { Figure } from './Figure';

type Week = { id: string; title: string; content: string };
type Project = { id: string; name: string; className: string; subject: string; term: string; weeks: Week[] };
import { SignInLink } from './useStudioLoads';
import { patchStudio } from './offlineStorage';
import { DraftWarning, PreviousDrafts, useDraft, type WeekDraft } from './recovery';
import { errorMessage, recheckAccess } from './studioApi';

export default function LessonBody({
  project,
  week,
  canEdit,
  onStateChange,
  onSelectWeek,
}: {
  project: Project;
  week: Week;
  canEdit: boolean;
  onStateChange: (state: { dirty: boolean; busy: boolean }) => void;
  onSelectWeek: (id:string)=>void;
}) {
  const [original, setOriginal] = useState(week.content),
    [draft, setDraft] = useState<string | null>(null),
    [busy, setBusy] = useState(false),
    [notice, setNotice] = useState('');
  const imageInput = useRef<HTMLInputElement>(null);
  const dirty = draft !== null && draft !== original;
  useEffect(() => {
    onStateChange({ dirty, busy });
  }, [dirty, busy, onStateChange]);
  const editor = useEditor({
    extensions: [
      StarterKit.configure({ heading: { levels: [1, 2, 3, 4] } }),
      LayoutImage.configure({ allowBase64: true }),
      Figure,
      Table.configure({ resizable: true }),
      TableRow,
      TableHeader,
      TableCell,
      ...editorFormatting,
    ],
    content: mathSourceHTML(week.content),
    editable: canEdit,
    editorProps: { attributes: { class: 'lesson-body', spellcheck: 'true' } },
    onUpdate: ({ editor }) => {
      if (canEdit && editor.isEditable) {
        setDraft(editor.getHTML());
        setNotice('');
      }
    },
  });
  useEffect(() => {
    if (!dirty) return;
    const before = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', before);
    return () => window.removeEventListener('beforeunload', before);
  }, [dirty]);
  useEffect(() => {
    if (editor) editor.setEditable(canEdit && !busy, false);
  }, [editor, canEdit, busy]);
  const copy = useMemo<WeekDraft | null>(
    () =>
      canEdit && dirty && draft !== null
        ? {
            format: 'sowa-week-v1',
            projectId: project.id,
            weekId: week.id,
            original,
            content: draft,
            updatedAt: new Date().toISOString(),
          }
        : null,
    [draft, original, dirty, canEdit, project.id, week.id],
  );
  const draftState = useDraft(JSON.stringify([project.id, week.id]), copy);
  async function save() {
    if (!dirty || draft === null || busy || !canEdit) return;
    setBusy(true);
    setNotice('');
    try {
      await recheckAccess();
      await patchStudio('/api/lessons/' + encodeURIComponent(project.id) + '/weeks/' + encodeURIComponent(week.id), {
        previousContent: original,
        content: draft,
      });
      setOriginal(draft);
      setNotice('Lesson saved.');
    } catch (e) {
      setNotice(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }
  function download() {
    const blob = new Blob([draft ?? original], { type: 'text/html' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'lesson-backup.html';
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  return (
    <section className="staff-document">
      <header className="studio-document-head">
        <div className="doc-identity">
          <small>{lessonContext(project)}</small>
          <strong>{week.title}</strong>
        </div>
        {canEdit && (
          <button disabled={busy || !dirty} onClick={() => void save()}>
            {busy ? 'Saving…' : 'Save lesson'}
          </button>
        )}
        <WeekPdfButton project={project} week={week} editor={editor} settings={DEFAULT_SETTINGS} />
      </header>
      {canEdit && (
        <>
          <PreviousDrafts
            filter={(d) =>
              d.format === 'sowa-week-v1' &&
              d.projectId === project.id &&
              d.weekId === week.id &&
              d.content !== original
            }
            onRestore={(d) => {
              if (!editor || busy || d.format !== 'sowa-week-v1') return;
              if (d.original !== original) {
                setNotice('The server lesson has changed. Download the draft to compare both copies.');
                return;
              }
              if (dirty && !window.confirm('Replace the edit in this tab with the selected draft?')) return;
              editor.commands.setContent(mathSourceHTML(d.content), false);
              setDraft(d.content);
              setNotice('Draft opened. Review it before saving.');
            }}
          />
          <DraftWarning state={draftState} draft={copy} />
          <div className="editor-sticky-tools">
            <EditorToolbar
              editor={editor}
              weekId={week.id}
              revisions={[]}
              onImage={() => imageInput.current?.click()}
            />
            <ImageLayoutControls editor={editor} />
          </div>
          <input
            hidden
            ref={imageInput}
            type="file"
            accept="image/*"
            onChange={async (e) => {
              const f = e.target.files?.[0];
              e.target.value = '';
              if (!f || !editor) return;
              if (f.size > 1300000) {
                setNotice('Choose an image smaller than 1.3 MB.');
                return;
              }
              const reader = new FileReader();
              reader.onload = () => {
                if (!editor.isDestroyed)
                  editor
                    .chain()
                    .focus()
                    .setImage({ src: String(reader.result), alt: f.name })
                    .run();
              };
              reader.readAsDataURL(f);
            }}
          />
          <div className="staff-save">
            <span role="status">
              {notice ||
                (dirty
                  ? draftState === 'stored'
                    ? 'Saved on this device · Unsaved on server'
                    : 'Unsaved changes'
                  : 'Saved')}
            </span>
            <div className="recovery-actions">
              <SignInLink />
              <button onClick={download}>Back up week</button>
            </div>
          </div>
        </>
      )}
      <PagedEditor
        editor={editor}
        documentKey={project.id + '/' + week.id}
        title={lessonHeading(week, project.weeks.indexOf(week) + 1)}
        context={lessonContext(project)}
        settings={DEFAULT_SETTINGS}
        weeks={project.weeks}
        currentWeekId={week.id}
        onSelectWeek={onSelectWeek}
        weekNavigationDisabled={busy}
      />
    </section>
  );
}

