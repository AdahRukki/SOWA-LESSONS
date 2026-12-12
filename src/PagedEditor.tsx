import {useCallback,useEffect,useLayoutEffect,useRef,useState,type CSSProperties,type ReactNode} from 'react';
import {flushSync} from 'react-dom';
import {EditorContent,type Editor} from '@tiptap/react';
import {ChevronLeft,ChevronRight,Maximize2,Minimize2} from 'lucide-react';
import type {PageSettings} from './DocumentSettings';
import {countColumns,PAGE_GAP,paperGeometry,paperVariables} from './paperLayout';
import './lessonPaper.css';

type Props = {
  editor: Editor | null; settings: PageSettings; title: string; context: string; documentKey: string;
  expanded?: boolean; onExpand?: () => void; children?: ReactNode;
};

// Only the active sheet owns the editor. Visible neighbours show the same browser
// columns. The underlying ProseMirror selection, undo stack and document stay intact.
function SheetMirror({editor,title,page,stride,revision}:{editor:Editor;title:string;page:number;stride:number;revision:number}) {
  const holder=useRef<HTMLDivElement>(null);
  useLayoutEffect(()=>{
    if(!holder.current || editor.isDestroyed)return;
    const copy=editor.view.dom.cloneNode(true) as HTMLElement;
    copy.removeAttribute('contenteditable');
    copy.removeAttribute('id');
    copy.querySelectorAll('.ProseMirror-selectednode,.selectedCell').forEach(el=>el.classList.remove('ProseMirror-selectednode','selectedCell'));
    holder.current.replaceChildren(copy);
  },[editor,revision]);
  return <div className="sheet-window" aria-hidden="true" inert>
    <div className="sheet-flow" style={{transform:'translateX(-'+page*stride+'px)'}}>
      <h1 className="sheet-title">{title}</h1><div ref={holder}/>
    </div>
  </div>;
}

export default function PagedEditor({editor,settings,title,context,documentKey,expanded,onExpand,children}:Props) {
  const frame=useRef<HTMLDivElement>(null), flow=useRef<HTMLDivElement>(null), sheets=useRef<HTMLDivElement>(null);
  const [total,setTotal]=useState(1),[active,setActive]=useState(0),[viewed,setViewed]=useState(0);
  const [visible,setVisible]=useState<Set<number>>(()=>new Set([0]));
  const [revision,setRevision]=useState(0),[width,setWidth]=useState(0),[zoom,setZoom]=useState('fit');
  const [words,setWords]=useState(0);
  const g=paperGeometry(settings);
  const scale=zoom==='fit'?Math.min(1,Math.max(.15,(width||g.width)/g.width)):Number(zoom)/100;
  const pitch=g.height+PAGE_GAP;

  const go=useCallback((page:number)=>{
    setViewed(page);
    const target=sheets.current?.querySelector<HTMLElement>('[data-sheet="'+page+'"]');
    target?.scrollIntoView({block:'start',inline:'nearest'});
  },[]);

  useLayoutEffect(()=>{
    if(!frame.current)return;
    const node=frame.current;
    const observer=new ResizeObserver(()=>setWidth(node.clientWidth-16));
    observer.observe(node);setWidth(node.clientWidth-16);
    return ()=>observer.disconnect();
  },[]);

  useLayoutEffect(()=>{
    if(!editor||!flow.current)return;
    const element=flow.current;
    let request=0,alive=true;
    const measure=()=>{
      if(!alive||editor.isDestroyed)return;
      const n=countColumns(element,g.stride);
      setTotal(n);setActive(p=>Math.min(p,n-1));setViewed(p=>Math.min(p,n-1));
      setWords(editor.state.doc.textBetween(0,editor.state.doc.content.size,' ').trim().match(/\S+/gu)?.length??0);
      setRevision(v=>v+1);
    };
    const queue=()=>{cancelAnimationFrame(request);request=requestAnimationFrame(measure)};
    const transaction=({transaction:tr}:{transaction:{docChanged:boolean}})=>{if(tr.docChanged)queue()};
    editor.on('transaction',transaction);
    element.addEventListener('load',queue,true);
    document.fonts?.addEventListener('loadingdone',queue);
    const observer=new ResizeObserver(queue);observer.observe(element);
    measure();
    return ()=>{alive=false;cancelAnimationFrame(request);observer.disconnect();editor.off('transaction',transaction);element.removeEventListener('load',queue,true);document.fonts?.removeEventListener('loadingdone',queue)};
  },[editor,documentKey,title,settings,g.stride]);

  useLayoutEffect(()=>{setActive(0);setViewed(0)},[documentKey]);
  useEffect(()=>{
    if(!sheets.current)return;
    const nodes=sheets.current.querySelectorAll<HTMLElement>('[data-sheet]');
    const observer=new IntersectionObserver(entries=>{
      setVisible(prev=>{const next=new Set(prev);for(const entry of entries){const n=Number((entry.target as HTMLElement).dataset.sheet);if(entry.isIntersecting)next.add(n);else next.delete(n)}return next});
    },{rootMargin:'160px 0px'});
    nodes.forEach(n=>observer.observe(n));
    let request=0;
    const scroll=()=>{cancelAnimationFrame(request);request=requestAnimationFrame(()=>{
      const start=sheets.current?.getBoundingClientRect().top??0;
      const probe=Math.min(window.innerHeight*.45,pitch*scale*.5);
      setViewed(Math.min(total-1,Math.max(0,Math.floor((probe-start)/(pitch*scale)))));
    })};
    window.addEventListener('scroll',scroll,true);
    return ()=>{observer.disconnect();window.removeEventListener('scroll',scroll,true);cancelAnimationFrame(request)};
  },[total,pitch,scale,documentKey]);

  useEffect(()=>{
    if(!editor)return;
    let request=0;
    const follow=()=>{
      if(!editor.isFocused||editor.isDestroyed||!flow.current)return;
      const caret=editor.view.coordsAtPos(editor.state.selection.head);
      const col=Math.max(0,Math.floor((caret.left-flow.current.getBoundingClientRect().left+1)/(scale*g.stride)));
      if(col!==active){
        setActive(col);setViewed(col);
        cancelAnimationFrame(request);request=requestAnimationFrame(()=>go(col));
      }
    };
    editor.on('selectionUpdate',follow);
    return ()=>{editor.off('selectionUpdate',follow);cancelAnimationFrame(request)};
  },[editor,active,scale,g.stride,go]);

  function selectSheet(page:number,clientX:number,clientY:number,extend:boolean) {
    if(!editor||editor.isDestroyed)return;
    const anchor=editor.state.selection.anchor;
    flushSync(()=>{setActive(page);setViewed(page)});
    const bounds=flow.current!.parentElement!.getBoundingClientRect();
    const pos=editor.view.posAtCoords({left:Math.min(bounds.right-1,Math.max(bounds.left+1,clientX)),top:Math.min(bounds.bottom-1,Math.max(bounds.top+1,clientY))})?.pos;
    if(pos==null)return;
    editor.commands.setTextSelection(extend?{from:anchor,to:pos}:pos);
    editor.view.dom.focus({preventScroll:true});
  }

  return <div className="paged-workbench">
    <div className="paper-viewport" ref={frame} onErrorCapture={e=>{
      const image=e.target;
      if(image instanceof HTMLImageElement){
        image.alt=image.alt?'Image unavailable · '+image.alt:'Image unavailable';
        image.classList.add('unavailable-figure');
      }
    }}>
      <div className="paper-scale-box" style={{width:g.width*scale,height:(total*pitch-PAGE_GAP)*scale}}>
        <div ref={sheets} className="sheet-stack" style={{...paperVariables(settings),width:g.width, transform:'scale('+scale+')'} as CSSProperties}>
          {Array.from({length:total},(_,i)=><article className="studio-sheet" data-sheet={i} aria-label={'Page '+(i+1)} key={i}
            onPointerDown={event=>{if(i!==active){event.preventDefault();selectSheet(i,event.clientX,event.clientY,event.shiftKey)}}}
            onPointerMove={event=>{if(event.pointerType==='mouse'&&event.buttons===1&&i!==active&&editor?.isFocused)selectSheet(i,event.clientX,event.clientY,true)}}>
            <header className="sheet-running"><strong>SEAT OF WISDOM ACADEMY</strong><span>{context}</span></header>
            {editor&&i!==active&&visible.has(i)&&<SheetMirror editor={editor} title={title} page={i} stride={g.stride} revision={revision}/>}
            <footer className="sheet-folio">{i+1}</footer>
          </article>)}
          <div className="sheet-window live-sheet" style={{top:active*pitch+g.margin}} aria-label={'Lesson text on page '+(active+1)}>
            <div className="sheet-flow" ref={flow} style={{transform:'translateX(-'+active*g.stride+'px)'}}>
              <h1 className="sheet-title">{title}</h1><EditorContent editor={editor}/>
            </div>
          </div>
        </div>
      </div>
    </div>
    <div className="sheet-status" aria-label="Document view">
      <button type="button" title="Previous page" aria-label="Previous page" disabled={viewed===0} onClick={()=>go(viewed-1)}><ChevronLeft size={16}/></button>
      <output aria-label="Page count">Page {viewed+1} of {total}</output>
      <button type="button" title="Next page" aria-label="Next page" disabled={viewed>=total-1} onClick={()=>go(viewed+1)}><ChevronRight size={16}/></button>
      <span className="sheet-words">{words.toLocaleString()} words</span><span className="paper-format">{settings.paper}</span>
      <select aria-label="Page zoom" value={zoom} onChange={e=>setZoom(e.target.value)}><option value="fit">Fit width</option>{[50,75,85,100,125,150,200].map(n=><option key={n} value={n}>{n}%</option>)}</select>
      {onExpand&&<button type="button" aria-label={expanded?'Exit focus mode':'Focus mode'} title={expanded?'Exit focus mode':'Focus mode'} onClick={onExpand}>{expanded?<Minimize2 size={16}/>:<Maximize2 size={16}/>}</button>}
      {children}
    </div>
  </div>;
}
