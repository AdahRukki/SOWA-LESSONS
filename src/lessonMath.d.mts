export type MathToken={text:string}|{tex:string;display:boolean;raw:string};
export function splitMath(value:string):MathToken[];
export function sourceText(tex:string,display:boolean):string;
export function mathSourceHTML(html:string):string;
export function mathPlainTextHTML(text:string):string|null;
export function parseMath(input:string):unknown;
export function mathImage(tex:string,scale?:number):{src:string;width:number;height:number;baseline:number}|null;
export function fillMathElement(el:HTMLElement,tex:string,display:boolean,scale?:number):void;
export function renderMathHTML(html:string):string;

export const DEFAULT_MATH_SCALE:number;
export function mathScale(value:unknown):number;
