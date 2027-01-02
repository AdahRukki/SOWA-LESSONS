import type {PrintableWeek} from './DocumentSettings';

export type SchemeRow={week:number;title:string;topics:string[]};
const clean=(s:string)=>s.replace(/\s+/g,' ').trim();

// The editor's "Topics in this week" list uses H2 headings, not the
// uploaded curriculum or the scheme snapshot. Match that exact definition.
export function editorTopics(html:string):string[]{
 if(!/<h2\b/i.test(html))return [];
 const doc=new DOMParser().parseFromString(html,'text/html');
 return Array.from(doc.body.querySelectorAll('h2')).map(h=>clean(h.textContent??'')).filter(Boolean);
}

// Preserve the editor's week order and original numbering for selected-week
// exports. PDF-only weeks contribute their saved week title without OCR.
export function lessonSchemeRows(
 weeks:Pick<PrintableWeek,'title'|'content'|'weekNumber'|'deferredWeek'>[],
 readTopics=editorTopics,
):SchemeRow[]{
 return weeks.map((w,i)=>{
  const title=clean(w.title);
  const topics=w.deferredWeek?[]:readTopics(w.content).map(clean).filter(Boolean);
  return {week:w.weekNumber??i+1,title,topics:topics.filter(t=>t.toLocaleLowerCase()!==title.toLocaleLowerCase())};
 });
}
