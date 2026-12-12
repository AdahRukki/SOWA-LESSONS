import { classById, type AcademicLibrary, type AcademicSubject, type SchemeOfWork, type Term } from './academic';
import { readScheme } from './catalogue';
import { DetailNotice, useDetail } from './useDetail';

export type Preview = { subject: AcademicSubject; term: Term; scheme?: SchemeOfWork };
export function LessonPreview({
  preview,
  library,
  back,
  create,
}: {
  preview: Preview;
  library: AcademicLibrary;
  back: () => void;
  create: (scheme?: SchemeOfWork) => void;
}) {
  const { subject, term, scheme } = preview;
  const request = useDetail(scheme?.id ?? null, (signal) => readScheme(scheme!, library, signal));
  const ready = !scheme || !!request.data;
  return (
    <main className="academic-home academic-studio">
      <button className="academic-back" onClick={back}>
        ← Back to subjects
      </button>
      <div className="academic-intro">
        <span className="studio-eyebrow">Lesson preview</span>
        <h1>
          {classById(subject.classId, library)?.name} · {subject.name}
        </h1>
        <p>{term} · No lesson notes have been saved for this subject and term.</p>
      </div>
      <DetailNotice label="scheme" request={request} />
      {ready && (
        <section className="class-export-panel">
          <p>
            {request.data?.weeks.length
              ? 'Review the weekly topics before creating lesson notes.'
              : 'Start with one blank week. You can add more weeks in the editor.'}
          </p>
          <button type="button" className="class-export-launch" onClick={() => create(request.data)}>
            Create lesson notes
          </button>
          {request.data?.weeks.map((w) => (
            <p key={w.id}>
              <strong>Week {w.number}</strong> · {w.topics.map((t) => t.title).join(' / ') || 'No topics yet'}
            </p>
          ))}
        </section>
      )}
    </main>
  );
}
