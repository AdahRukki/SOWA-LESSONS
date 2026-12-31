import {mathSourceHTML} from './lessonMath.mjs';
import { useLayoutEffect } from 'react';
import { useEditor, type Editor } from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import { LayoutImage } from './LayoutImage';
import { Figure } from './Figure';
import Table from '@tiptap/extension-table';
import TableRow from '@tiptap/extension-table-row';
import TableHeader from '@tiptap/extension-table-header';
import TableCell from '@tiptap/extension-table-cell';
import { editorFormatting } from './EditorFormatting';

// A fresh editor per week also isolates undo history across lessons.
export default function LessonRuntime({
  content,
  onReady,
  onUpdate,
}: {
  content: string;
  onReady: (editor: Editor | null) => void;
  onUpdate: (editor: Editor) => void;
}) {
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
    content: mathSourceHTML(content),
    editorProps: { attributes: { class: 'lesson-body', spellcheck: 'true' } },
    onUpdate: ({ editor }) => onUpdate(editor),
  });
  useLayoutEffect(() => {
    onReady(editor);
    return () => onReady(null);
  }, [editor, onReady]);
  return null;
}

