export function headingRole(level:number,text:string|null|undefined):'major'|'section'|'minor';
export function headingAlignment(level:number,text:string|null|undefined):'center'|'left';
export function inheritedAlignment(el:HTMLElement):string|null;
export function formatLessonHTML(html:string,mode?:'paste'|'export'):string;
export function structuredLessonText(text:string):string|null;
