import type {PageSettings, PrintableWeek} from './DocumentSettings';

export type LessonDocument = {
  name: string;
  className: string;
  subject: string;
  term: string;
  sessionId?: string;
  weeks: PrintableWeek[];
  schemeSnapshot?: {week: number; topic: string; content: string}[];
};

export const PX_PER_MM = 96 / 25.4;
export const PAGE_GAP = 24;
const paperSizes = {A4: [210, 297], A5: [148, 210], Letter: [215.9, 279.4], Legal: [215.9, 355.6]};

export function paperGeometry(settings: PageSettings) {
  const [short, long] = paperSizes[settings.paper];
  const landscape = settings.orientation === 'landscape';
  const width = (landscape ? long : short) * PX_PER_MM;
  const height = (landscape ? short : long) * PX_PER_MM;
  const margin = settings.marginMm * PX_PER_MM;
  return {width, height, margin, stride: width + PAGE_GAP, innerWidth: width - 2 * margin, innerHeight: height - 2 * margin};
}

export function paperVariables(settings: PageSettings) {
  const g = paperGeometry(settings);
  return {
    '--sheet-width': g.width + 'px', '--sheet-height': g.height + 'px',
    '--sheet-margin': g.margin + 'px', '--sheet-gap': PAGE_GAP + 'px',
    '--sheet-body-width': g.innerWidth + 'px', '--sheet-body-height': g.innerHeight + 'px',
    '--sheet-font': settings.fontFamily, '--sheet-size': settings.fontSize + 'pt',
    '--sheet-leading': String(settings.lineSpacing)
  };
}

// The browser fragments the same fixed-size flow in the editor and during export.
// Scroll width includes the overflowing columns, even if a forced break leaves a page mostly empty.
export function countColumns(flow: HTMLElement, stride: number) {
  return Math.max(1, 1 + Math.round((flow.scrollWidth - flow.clientWidth) / stride));
}

export function lessonHeading(week: PrintableWeek, number: number) {
  return 'Week ' + number + ' · ' + (week.title.trim() || 'Untitled lesson');
}

export function lessonContext(project: Pick<LessonDocument, 'className'|'subject'|'term'>) {
  return [project.className, project.subject, project.term].filter(Boolean).join(' · ');
}
