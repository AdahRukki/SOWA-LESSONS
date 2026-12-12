import type {jsPDF} from 'jspdf';
import {paperGeometry} from './paperLayout';

const fontFiles=import.meta.glob<string>('/node_modules/dejavu-fonts-ttf/ttf/DejaVu{Serif,Sans,SansMono}{,-Bold,-Italic,-BoldItalic,-Oblique,-BoldOblique}.ttf',{eager:true,query:'?url',import:'default'});
const fontData=new Map<string,Promise<string>>();
const fontDirectory='/node_modules/dejavu-fonts-ttf/ttf/';

async function useFont(pdf:jsPDF,family:string,weight:string,style:string){
  const face=/mono|courier/i.test(family)?'DejaVuSansMono':/arial|sans|calibri|verdana|system-ui/i.test(family)?'DejaVuSans':'DejaVuSerif';
  const bold=Number(weight)>=600||weight==='bold',italic=/italic|oblique/.test(style);
  const suffix=(bold?'Bold':'')+(italic?(face==='DejaVuSerif'?'Italic':'Oblique'):'');
  const file=face+(suffix?'-'+suffix:'')+'.ttf';
  if(!pdf.existsFileInVFS(file)){
    if(!fontData.has(file))fontData.set(file,(async()=>{
      const res=await fetch(fontFiles[fontDirectory+file]);
      if(!res.ok)throw Error('Could not load the PDF typeface. Please retry.');
      const bytes=new Uint8Array(await res.arrayBuffer());
      let binary='';
      for(let i=0;i<bytes.length;i+=16384)binary+=String.fromCharCode(...bytes.subarray(i,i+16384));
      return btoa(binary);
    })().catch(error=>{fontData.delete(file);throw error}));
    pdf.addFileToVFS(file,await fontData.get(file)!);
    pdf.addFont(file,file,'normal');
  }
  pdf.setFont(file,'normal');
}

type Geometry=ReturnType<typeof paperGeometry>;
function rgb(value:string):[number,number,number]|null{
  const match=value.match(/^rgba?\(([^)]+)\)/);
  if(!match)return null;
  const values=match[1].split(',').map(Number);
  if(values[3]===0)return null;
  return [values[0],values[1],values[2]];
}

export async function drawColumns(pdf:jsPDF,root:HTMLElement,g:Geometry,first:number,count:number){
  const origin=root.getBoundingClientRect();
  const canvas=document.createElement('canvas').getContext('2d')!;
  const metrics=new Map<string,number>();
  function position(rect:DOMRect){
    const local=rect.left-origin.left;
    const page=Math.max(0,Math.floor((local+1)/g.stride));
    pdf.setPage(first+Math.min(page,count-1));
    return {x:g.margin+local-page*g.stride,y:g.margin+rect.top-origin.top};
  }
  async function text(value:string,rect:DOMRect,css:CSSStyleDeclaration,element:HTMLElement,marker=false){
    if(!rect.height||!rect.width||!value.trim())return;
    const {x,y}=position(rect);
    await useFont(pdf,css.fontFamily,css.fontWeight,css.fontStyle);
    const size=parseFloat(css.fontSize);
    pdf.setFontSize(size*.75);
    const ink=rgb(css.color)??[32,43,53] as const;
    pdf.setTextColor(ink[0],ink[1],ink[2]);
    const key=[css.fontStyle,css.fontWeight,css.fontSize,css.fontFamily].join(' ');
    if(!metrics.has(key)){
      canvas.font=key;
      const m=canvas.measureText('Mg');
      metrics.set(key,m.fontBoundingBoxAscent/(m.fontBoundingBoxAscent+m.fontBoundingBoxDescent)||.8);
    }
    const baseline=y+rect.height*metrics.get(key)!;
    const natural=pdf.getTextWidth(value);
    const left=marker?x-natural-4:x;
    const width=marker?natural:rect.width;
    pdf.text(value,left,baseline,{horizontalScale:natural>0?width/natural:1});
    const link=element.closest<HTMLAnchorElement>('a[href]');
    const underline=element.closest('u')||link||css.textDecorationLine.includes('underline');
    const strike=element.closest('s,del,strike')||css.textDecorationLine.includes('line-through');
    if(underline||strike){
      pdf.setDrawColor(ink[0],ink[1],ink[2]);pdf.setLineWidth(Math.max(.5,size/18));pdf.setLineDashPattern([],0);
      if(underline)pdf.line(left,baseline+1,left+width,baseline+1);
      if(strike)pdf.line(left,baseline-size*.3,left+width,baseline-size*.3);
    }
    if(link&&/^(https?:|mailto:)/i.test(link.href))pdf.link(left,y,width,rect.height,{url:link.href});
  }
  const range=document.createRange();
  // Browser ranges retain the real line, column and justification positions, including
  // text split by marks within a word. Long unbroken strings can themselves wrap.
  async function drawRun(node:Text,start:number,end:number,css:CSSStyleDeclaration,parent:HTMLElement){
    range.setStart(node,start);range.setEnd(node,end);
    const rects=Array.from(range.getClientRects()).filter(r=>r.width&&r.height);
    if(rects.length>1&&end-start>1){
      const mid=start+Math.floor((end-start)/2);
      await drawRun(node,start,mid,css,parent);await drawRun(node,mid,end,css,parent);
    }else if(rects[0])await text(node.data.slice(start,end),rects[0],css,parent);
  }
  async function paint(element:HTMLElement){
    const css=getComputedStyle(element);
    if(css.display==='none'||css.visibility==='hidden')return;
    const fill=rgb(css.backgroundColor);
    for(const rect of Array.from(element.getClientRects())){
      if(!rect.width||!rect.height)continue;
      const {x,y}=position(rect),w=rect.width,h=rect.height;
      if(fill){pdf.setFillColor(...fill);pdf.rect(x,y,w,h,'F')}
      const edges=[
        ['Top',x,y,x+w,y],['Right',x+w,y,x+w,y+h],
        ['Bottom',x,y+h,x+w,y+h],['Left',x,y,x,y+h]
      ] as const;
      for(const [side,x1,y1,x2,y2] of edges){
        const prefix='border-'+side.toLowerCase();
        const thickness=parseFloat(css.getPropertyValue(prefix+'-width'));
        const color=rgb(css.getPropertyValue(prefix+'-color'));
        const line=css.getPropertyValue(prefix+'-style');
        if(!thickness||!color||line==='none')continue;
        pdf.setLineWidth(thickness);pdf.setDrawColor(...color);
        pdf.setLineDashPattern(line==='dashed'?[4,3]:line==='dotted'?[1,2]:[],0);
        pdf.line(x1,y1,x2,y2);
      }
    }
    if(element instanceof HTMLImageElement){
      if(!element.naturalWidth)throw Error('An illustration could not be loaded: '+(element.alt||'unnamed image'));
      const rect=element.getBoundingClientRect(),{x,y}=position(rect);
      const ratio=Math.min(rect.width/element.naturalWidth,rect.height/element.naturalHeight);
      const w=ratio*element.naturalWidth,h=ratio*element.naturalHeight;
      const c=document.createElement('canvas');
      const density=Math.min(1,Math.min(w*2.25/element.naturalWidth,h*2.25/element.naturalHeight));
      c.width=Math.max(1,Math.round(element.naturalWidth*density));c.height=Math.max(1,Math.round(element.naturalHeight*density));
      c.getContext('2d')!.drawImage(element,0,0,c.width,c.height);
      const jpeg=/^data:image\/jpe?g/i.test(element.src);
      pdf.addImage(c.toDataURL(jpeg?'image/jpeg':'image/png',.9),jpeg?'JPEG':'PNG',x+(rect.width-w)/2,y+(rect.height-h)/2,w,h,undefined,'FAST');
      c.width=c.height=0;
      return;
    }
    if(element.tagName==='LI'){
      const list=element.parentElement as HTMLOListElement;
      const ordered=list.tagName==='OL';
      const marker=ordered?String((Number(list.getAttribute('start'))||1)+Array.from(list.children).indexOf(element))+'.':css.listStyleType==='circle'?'◦':css.listStyleType==='square'?'▪':'•';
      const firstText=document.createTreeWalker(element,NodeFilter.SHOW_TEXT).nextNode();
      if(firstText&&firstText.textContent?.length){
        range.setStart(firstText,0);range.setEnd(firstText,1);
        const rect=range.getClientRects()[0];
        if(rect)await text(marker,rect,css,element,true);
      }
    }
    for(const child of Array.from(element.childNodes)){
      if(child instanceof HTMLElement)await paint(child);
      else if(child instanceof Text){
        for(const match of child.data.matchAll(/\S+/gu))await drawRun(child,match.index!,match.index!+match[0].length,css,element);
      }
    }
  }
  for(const child of Array.from(root.children))if(child instanceof HTMLElement)await paint(child);
}
