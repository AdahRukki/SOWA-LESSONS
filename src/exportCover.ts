import type {LessonDocument} from './paperLayout';
import type {ClassExportDocument} from './docxExport';

export const COVER_BRAND = {
  school: 'SEAT OF WISDOM ACADEMY',
  location: 'Asaba, Delta State',
  title: 'LESSON NOTES',
  navy: '163B59',
  gold: 'A47D24',
  ink: '253442',
};
export type ExportCover = {focus:string; details:string[]; coverage:string};
const countLabel=(n:number,singular:string,plural=singular+'s')=>n+' '+(n===1?singular:plural);
const sessionLabel=(session?:string)=>{
  if(!session)return '';
  const label=session.replace(/^(\d{4})-(\d{4})$/,'$1/$2');
  return /^\d{4}\/\d{4}$/.test(label)?label+' Academic Session':'';
};
export function projectCover(project:LessonDocument & {sessionId?:string}):ExportCover {
  return {focus:project.subject||project.name,details:[project.className,project.term,sessionLabel(project.sessionId)].filter(Boolean),
    coverage:countLabel(project.weeks.length,'weekly lesson')};
}
export function combinedCover(input:ClassExportDocument):ExportCover {
  const groups=input.subjects.filter(g=>g.projects.some(p=>p.weeks.length));
  const lessons=groups.reduce((n,g)=>n+g.projects.reduce((m,p)=>m+p.weeks.length,0),0);
  return {focus:input.className,details:[input.term,input.session?input.session+' Academic Session':''].filter(Boolean),
    coverage:countLabel(groups.length,input.groupBy==='class'?'class':'subject',input.groupBy==='class'?'classes':'subjects')+'  ·  '+countLabel(lessons,'weekly lesson')};
}
