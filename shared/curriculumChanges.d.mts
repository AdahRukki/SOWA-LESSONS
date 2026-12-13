import type {AcademicLibrary} from '../src/academic';
type Changes=Partial<Record<'classes'|'sessions'|'subjects'|'schemes',{put:unknown[];remove:string[];order?:string[]}>>;
export function curriculumChanges(before:AcademicLibrary,after:AcademicLibrary):Changes;
export function applyCurriculumChanges(before:AcademicLibrary,changes:Changes):AcademicLibrary;
