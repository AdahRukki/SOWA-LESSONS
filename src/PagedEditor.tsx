import {useCallback,useEffect,useLayoutEffect,useRef,useState,type CSSProperties,type ReactNode,type DragEvent} from 'react';
import {flushSync} from 'react-dom';
import {EditorContent,type Editor} from '@tiptap/react';
import {ChevronLeft,ChevronRight,Maximize2,Minimize2} from 'lucide-react';
import type {PageSettings} from './DocumentSettings';
import {countColumns,PAGE_GAP,paperGeometry,paperVariables} from './paperLayout';
import {sheetAt,insideSheet,pageHighlights,type Highlight} from './pageSelection';
import './lessonPaper.css';
import './cursorFocus.css';
import './pageSelection.css';
import {useImageDrop} from './useImageDrop';
import './imageDrop.css';
import {chooseTopicHeadings,topicAtPosition,topicOnPage,type TopicHeading,type PageTopic} from './lessonNavigation';
import './lessonNavigation.css';
import {useMobileEditor} from './useMobileEditor';
import './mobileEditor.css';

type Props = {
  editor: Editor | null; settings: PageSettings; title: string; context: string; documentKey: string;
  expanded?: boolean; onExpand?: () => void; children?: ReactNode;
  weeks?: {id:string;title:string}[]; currentWeekId?: string;
  onSelectWeek?: (id:string)=>void|Promise<void>; weekNavigationDisabled?: boolean;
};
type Gesture = {anchor:number;page:number;crossed:boolean};

// Only the active sheet owns the editor. Visible neighbours show the same browser
// columns. The underlying ProseMirror selection, undo stack and document stay intact.
function SheetMirror({editor,title,page,stride,revision}:{editor:Editor;title:string;page:number;stride:number;revision:number}) {
  const holder=useRef<HTMLDivElement>(null);
  useLayoutEffect(()=>{
    if(!holder.current || editor.isDestroyed)return;
    const copy=editor.view.dom.cloneNode(true) as HTMLElement;
    copy.removeAttribute('contenteditable');
    copy.removeAttribute('id');
    copy.querySelectorAll('[contenteditable]').forEach(el=>el.removeAttribute('contenteditable'));
    copy.querySelectorAll('.ProseMirror-selectednode,.selectedCell').forEach(el=>el.classList.remove('ProseMirror-selectednode','selectedCell'));
    holder.current.replaceChildren(copy);
  },[editor,revision]);
  return <div className="sheet-window" aria-hidden="true" inert>
    <div className="sheet-flow" style={{transform:'translateX(-'+page*stride+'px)'}}>
      <h1 className="sheet-title">{title}</h1><div ref={holder}/>
    </div>
  </div>;
}

export default function PagedEditor({editor,settings,title,context,documentKey,expanded,onExpand,children,weeks,currentWeekId,onSelectWeek,weekNavigationDisabled}:Props) {
  const frame=useRef<HTMLDivElement>(null), flow=useRef<HTMLDivElement>(null), sheets=useRef<HTMLDivElement>(null);
  const gesture=useRef<Gesture|null>(null),activeRef=useRef(0);
  const [total,setTotal]=useState(1),[active,setActive]=useState(0),[viewed,setViewed]=useState(0);
  const [visible,setVisible]=useState<Set<number>>(()=>new Set([0]));
  const [revision,setRevision]=useState(0),[width,setWidth]=useState(0),[zoom,setZoom]=useState('fit');
  const [words,setWords]=useState(0),[highlights,setHighlights]=useState<Highlight[]>([]);
  const mobile=useMobileEditor();
  const [continuousPreference,setContinuous]=useState(()=>window.matchMedia('(max-width: 700px)').matches);
  const [containsPdf,setContainsPdf]=useState(false);
  useLayoutEffect(()=>{
    if(!editor)return;
    const check=()=>{let found=false;editor.state.doc.descendants(node=>{if(node.type.name==='originalPdf')found=true});setContainsPdf(found)};
    check();editor.on('transaction',check);return()=>{editor.off('transaction',check)};
  },[editor,documentKey]);
  const continuous=continuousPreference||containsPdf;
  const [showTopics,setShowTopics]=useState(false);
  const dock=useRef<HTMLElement>(null),weekRequest=useRef(false);
  const [switchingWeek,setSwitchingWeek]=useState(false),[topics,setTopics]=useState<PageTopic[]>([]);
  const [caretTopic,setCaretTopic]=useState(-1),[caretPage,setCaretPage]=useState(0);
  const weekIndex=weeks?.findIndex(w=>w.id===currentWeekId)??-1;
  const weekLocked=!!weekNavigationDisabled||switchingWeek;
  const pageTopic=topicOnPage(topics,viewed);
  const currentTopic=continuous?Math.max(0,caretTopic):caretPage===viewed&&caretTopic>=0?caretTopic:pageTopic;
  const g=paperGeometry(settings);
  const scale=zoom==='fit'?Math.min(1,Math.max(.15,(width||g.width)/g.width)):Number(zoom)/100;
  const pitch=g.height+PAGE_GAP;
  useLayoutEffect(()=>{activeRef.current=active},[active]);
  // The breadcrumb shares the existing sticky toolbar's offset, including mobile wrapping.
  useLayoutEffect(()=>{
    const bar=dock.current;
    if(!bar)return;
    const tools=bar.closest('.writing-stage,.staff-document')?.querySelector('.editor-sticky-tools');
    const resize=()=>bar.style.setProperty('--lesson-nav-top',((tools?.getBoundingClientRect().height??0)+2)+'px');
    resize();const observer=new ResizeObserver(resize);
    if(tools)observer.observe(tools);
    return ()=>observer.disconnect();
  },[editor,documentKey]);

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
      const n=continuous?1:countColumns(element,g.stride);
      if(!continuous){setTotal(n);setActive(p=>Math.min(p,n-1));setViewed(p=>Math.min(p,n-1));}
      const headings:TopicHeading[]=[];
      editor.state.doc.descendants((node,pos)=>{
        if(node.type.name==='heading')headings.push({pos,level:Number(node.attrs.level),label:node.textContent.trim()||'Untitled topic'});
      });
      const left=element.getBoundingClientRect().left;
      const column=(pos:number)=>{
        if(continuous)return 0;
        try{return Math.max(0,Math.min(n-1,Math.floor((editor.view.coordsAtPos(pos).left-left+1)/(scale*g.stride))))}
        catch{return 0}
      };
      const nextTopics=chooseTopicHeadings(headings).map(h=>({...h,page:column(h.pos+1)}));
      setTopics(nextTopics);setCaretTopic(topicAtPosition(nextTopics,editor.state.selection.head));setCaretPage(column(editor.state.selection.head));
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
  },[editor,documentKey,title,settings,g.stride,continuous,scale]);

  useLayoutEffect(()=>{gesture.current=null;setActive(0);setViewed(0);setHighlights([]);setCaretTopic(-1);setCaretPage(0)},[documentKey]);
  useEffect(()=>{
    if(!sheets.current||continuous)return;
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
  },[total,pitch,scale,documentKey,continuous]);

  useEffect(()=>{
    if(!editor||continuous)return;
    let request=0;
    const follow=()=>{
      if(gesture.current||!editor.isFocused||editor.isDestroyed||!flow.current)return;
      const caret=editor.view.coordsAtPos(editor.state.selection.head);
      const col=Math.min(total-1,Math.max(0,Math.floor((caret.left-flow.current.getBoundingClientRect().left+1)/(scale*g.stride))));
      if(col!==activeRef.current){
        setActive(col);setViewed(col);
        cancelAnimationFrame(request);request=requestAnimationFrame(()=>go(col));
      }
    };
    editor.on('selectionUpdate',follow);
    return ()=>{editor.off('selectionUpdate',follow);cancelAnimationFrame(request)};
  },[editor,scale,g.stride,go,total,continuous]);

  useEffect(()=>{
    if(!editor)return;
    const update=()=>{
      if(editor.isDestroyed||!flow.current)return;
      const head=editor.state.selection.head;
      setCaretTopic(topicAtPosition(topics,head));
      if(continuous){setCaretPage(0);return}
      try{setCaretPage(Math.max(0,Math.min(total-1,Math.floor((editor.view.coordsAtPos(head).left-flow.current.getBoundingClientRect().left+1)/(scale*g.stride)))))}catch{/* Layout will refresh. */}
    };
    editor.on('selectionUpdate',update);update();
    return ()=>{editor.off('selectionUpdate',update)};
  },[editor,topics,continuous,total,scale,g.stride]);

  async function navigateWeek(id:string){
    if(!id||id===currentWeekId||!onSelectWeek||weekNavigationDisabled||weekRequest.current)return;
    weekRequest.current=true;setSwitchingWeek(true);
    try{await onSelectWeek(id)}finally{weekRequest.current=false;setSwitchingWeek(false)}
  }

  function navigateTopic(index:number){
    const topic=topics[index];
    if(!topic||!editor||editor.isDestroyed)return;
    // Recheck the heading, since a document transaction may have changed positions.
    const node=editor.state.doc.nodeAt(topic.pos);
    if(!node||node.type.name!=='heading')return;
    gesture.current=null;
    if(!continuous&&topic.page!==activeRef.current)flushSync(()=>{setActive(topic.page);setViewed(topic.page)});
    editor.commands.setTextSelection(topic.pos+1);
    if(editor.isEditable)editor.view.focus();
    setCaretTopic(index);setCaretPage(topic.page);
    if(continuous){
      const el=editor.view.nodeDOM(topic.pos);
      if(el instanceof HTMLElement)el.scrollIntoView({block:'center'});
    }else go(topic.page);
  }

  // The real selection belongs to the single ProseMirror document.
  useLayoutEffect(()=>{
    if(!editor||continuous){setHighlights([]);return;}
    let request=0;
    const update=()=>{
      if(editor.isDestroyed||!flow.current)return;
      const {from,to,empty}=editor.state.selection;
      if(empty){setHighlights([]);return;}
      try{
        const a=editor.view.domAtPos(from),b=editor.view.domAtPos(to),range=document.createRange();
        range.setStart(a.node,a.offset);range.setEnd(b.node,b.offset);
        setHighlights(pageHighlights(Array.from(range.getClientRects()),flow.current.getBoundingClientRect(),scale,g.stride,g.innerWidth,g.innerHeight,total));
      }catch{setHighlights([])}
    };
    const queue=()=>{cancelAnimationFrame(request);request=requestAnimationFrame(update)};
    editor.on('selectionUpdate',queue);editor.on('transaction',queue);update();
    return ()=>{cancelAnimationFrame(request);editor.off('selectionUpdate',queue);editor.off('transaction',queue)};
  },[editor,active,revision,scale,g.stride,g.innerWidth,g.innerHeight,total,continuous]);

  const positionOnSheet=useCallback((page:number,x:number,y:number)=>{
    if(!editor||editor.isDestroyed||!flow.current)return undefined;
    if(page!==activeRef.current)flushSync(()=>{setActive(page);setViewed(page)});
    const bounds=flow.current.parentElement!.getBoundingClientRect();
    return editor.view.posAtCoords(insideSheet(x,y,bounds))?.pos;
  },[editor]);

  const dropPosition=useCallback((clientX:number,clientY:number)=>{
    if(!editor||editor.isDestroyed||!flow.current||!sheets.current)return undefined;
    if(continuous)return editor.view.posAtCoords({left:clientX,top:clientY})?.pos??editor.state.doc.content.size;
    const page=sheetAt(clientY,sheets.current.getBoundingClientRect().top,pitch,scale,total);
    return positionOnSheet(page,clientX,clientY)??(page===total-1?editor.state.doc.content.size:undefined);
  },[editor,continuous,pitch,scale,total,positionOnSheet]);
  const imageDrop=useImageDrop(editor,documentKey,dropPosition);
  function handleDragOver(event:DragEvent<HTMLDivElement>){
    if(imageDrop.onDragOver(event))gesture.current=null;
  }

  function focusPageBlank(page:number,clientX:number,clientY:number,extend=false) {
    if(!editor||editor.isDestroyed||!editor.isEditable||!flow.current)return;
    const anchor=editor.state.selection.anchor;
    if(page!==activeRef.current)flushSync(()=>{setActive(page);setViewed(page)});
    const bounds=flow.current.parentElement!.getBoundingClientRect();
    const {left,top}=insideSheet(clientX,clientY,bounds);
    let hit=editor.view.posAtCoords({left,top});
    for(let step=8;!hit&&step<bounds.height;step+=12){
      for(const y of [top-step,top+step]){
        if(y<=bounds.top||y>=bounds.bottom)continue;
        hit=editor.view.posAtCoords({left:bounds.left+Math.min(8,bounds.width/2),top:y});
        if(hit)break;
      }
    }
    if(hit)editor.commands.setTextSelection(extend?{from:anchor,to:hit.pos}:hit.pos);
    else if(page===total-1){editor.commands.focus('end',{scrollIntoView:false});return;}
    else if(page===0){editor.commands.focus('start',{scrollIntoView:false});return;}
    editor.view.focus();
  }

  useEffect(()=>{
    if(!editor||editor.isDestroyed||!editor.isEditable||!window.matchMedia('(pointer: fine)').matches)return;
    const id=requestAnimationFrame(()=>{
      if(!editor.isDestroyed&&editor.isEditable&&document.activeElement===document.body)
        editor.commands.focus('start',{scrollIntoView:false});
    });
    return ()=>cancelAnimationFrame(id);
  },[editor,documentKey]);

  function selectSheet(page:number,clientX:number,clientY:number,extend:boolean) {
    if(!editor||editor.isDestroyed)return;
    const anchor=editor.state.selection.anchor;
    const pos=positionOnSheet(page,clientX,clientY);
    if(pos==null){focusPageBlank(page,clientX,clientY,extend);return;}
    editor.commands.setTextSelection(extend?{from:anchor,to:pos}:pos);
    editor.view.focus();
    return extend?anchor:pos;
  }

  useEffect(()=>{
    if(!editor||continuous)return;
    const move=(event:MouseEvent)=>{
      const drag=gesture.current;
      if(!drag||!sheets.current||editor.isDestroyed)return;
      if(event.buttons!==1){gesture.current=null;return;}
      const bounds=sheets.current.getBoundingClientRect();
      const page=sheetAt(event.clientY,bounds.top,pitch,scale,total);
      if(!drag.crossed&&page===drag.page)return;
      drag.crossed=true;
      event.preventDefault();event.stopPropagation();
      const pos=positionOnSheet(page,event.clientX,event.clientY);
      if(pos!=null){editor.commands.setTextSelection({from:drag.anchor,to:pos});editor.view.focus();}
    };
    const finish=(event:MouseEvent)=>{
      if(gesture.current?.crossed){event.preventDefault();event.stopPropagation();}
      gesture.current=null;
    };
    const selectStart=(event:Event)=>{if(gesture.current?.crossed)event.preventDefault()};
    const cancel=()=>{gesture.current=null};
    window.addEventListener('mousemove',move,true);window.addEventListener('mouseup',finish,true);
    window.addEventListener('blur',cancel);document.addEventListener('selectstart',selectStart,true);
    return ()=>{cancel();window.removeEventListener('mousemove',move,true);window.removeEventListener('mouseup',finish,true);window.removeEventListener('blur',cancel);document.removeEventListener('selectstart',selectStart,true)};
  },[editor,continuous,pitch,scale,total,positionOnSheet]);

  function toggleContinuous(){
    gesture.current=null;
    setContinuous(v=>!v);
    if(continuous){setActive(0);setViewed(0);}
    requestAnimationFrame(()=>{if(editor&&!editor.isDestroyed)editor.view.focus()});
  }

  return <div className={'paged-workbench'+(mobile.keyboard?' mobile-keyboard-open':'')}>
    {weekIndex>=0&&weeks&&<nav ref={dock} className="lesson-breadcrumb-dock" aria-label="Lesson breadcrumb">
      <div className="lesson-breadcrumb-path">
        <span title={context}>{context}</span><span aria-hidden="true">›</span>
        <strong>Week {weekIndex+1}</strong><span aria-hidden="true">›</span>
        <span title={topics[currentTopic]?.label??weeks[weekIndex].title}>{topics[currentTopic]?.label??weeks[weekIndex].title}</span>
        {!continuous&&<small>Page {viewed+1}/{total}</small>}
      </div>
      <div className={'lesson-breadcrumb-actions'+(showTopics?' mobile-topics-open':'')}>
        <div className="lesson-nav-group" role="group" aria-label="Week navigation">
          <button type="button" aria-label="Previous lesson week" disabled={weekLocked||weekIndex===0||!onSelectWeek} onClick={()=>void navigateWeek(weeks[weekIndex-1]?.id)}><ChevronLeft size={15}/> <span>Week</span></button>
          <select aria-label="Jump to lesson week" value={currentWeekId} disabled={weekLocked||!onSelectWeek} onChange={e=>void navigateWeek(e.target.value)}>{weeks.map((w,i)=><option key={w.id} value={w.id}>Week {i+1} — {w.title}</option>)}</select>
          <button type="button" aria-label="Next lesson week" disabled={weekLocked||weekIndex>=weeks.length-1||!onSelectWeek} onClick={()=>void navigateWeek(weeks[weekIndex+1]?.id)}><span>Week</span> <ChevronRight size={15}/></button>
        </div>
        <button type="button" className="mobile-topic-toggle" aria-expanded={showTopics} onClick={()=>setShowTopics(v=>!v)}>{showTopics?'Hide topics':'Topics'}</button>
        <div className="lesson-nav-group lesson-topic-group" role="group" aria-label="Topic navigation">
          <button type="button" aria-label="Previous lesson topic" disabled={currentTopic<=0} onClick={()=>navigateTopic(currentTopic-1)}><ChevronLeft size={15}/> <span>Topic</span></button>
          <select aria-label="Jump to lesson topic" disabled={!topics.length} value={topics[currentTopic]?String(currentTopic):''} onChange={e=>navigateTopic(Number(e.target.value))}>
            {!topics.length&&<option value="">No topic headings</option>}
            {topics.map((t,i)=><option key={t.pos} value={i}>{i+1}. {t.label}</option>)}
          </select>
          <button type="button" aria-label="Next lesson topic" disabled={currentTopic<0||currentTopic>=topics.length-1} onClick={()=>navigateTopic(currentTopic+1)}><span>Topic</span> <ChevronRight size={15}/></button>
        </div>
      </div>
    </nav>}
    <div className={'paper-viewport'+(imageDrop.over?' image-drop-active':'')} ref={frame}
      onDragStartCapture={imageDrop.onDragStart} onDragOverCapture={handleDragOver}
      onDropCapture={imageDrop.onDrop} onDragEndCapture={imageDrop.onDragEnd}
      onDragLeave={imageDrop.onDragLeave} onErrorCapture={e=>{
      const image=e.target;
      if(image instanceof HTMLImageElement){
        image.alt=image.alt?'Image unavailable · '+image.alt:'Image unavailable';
        image.classList.add('unavailable-figure');
      }
    }}>
      <div className={'paper-scale-box'+(continuous?' continuous-scale':'')} style={continuous?{width:'min(100%, '+g.width+'px)'}:{width:g.width*scale,height:(total*pitch-PAGE_GAP)*scale}}>
        <div ref={sheets} className={'sheet-stack'+(continuous?' continuous-stack':'')} style={{...paperVariables(settings),width:continuous?'100%':g.width,transform:continuous?'none':'scale('+scale+')'} as CSSProperties}
          onMouseDownCapture={event=>{
            if(continuous||event.button!==0||!editor||editor.isDestroyed||!editor.view.dom.contains(event.target as Node))return;
            const target=event.target as Element;
            if(target.closest('img, .column-resize-handle, [draggable="true"]'))return;
            const pos=editor.view.posAtCoords({left:event.clientX,top:event.clientY})?.pos;
            if(pos==null)return;
            const selection=editor.state.selection;
            if(!event.shiftKey&&!selection.empty&&pos>selection.from&&pos<selection.to)return;
            gesture.current={anchor:event.shiftKey?selection.anchor:pos,page:activeRef.current,crossed:false};
          }}>
          {!continuous&&Array.from({length:total},(_,i)=><article className="studio-sheet" data-sheet={i} aria-label={'Page '+(i+1)} key={i}
            onMouseDown={event=>{if(event.target instanceof Element&&event.target.closest('[data-page-navigation]'))return;if(i===active&&event.button===0&&editor?.isEditable){event.preventDefault();focusPageBlank(i,event.clientX,event.clientY,event.shiftKey);return;}if(i!==active&&event.button===0){event.preventDefault();const anchor=selectSheet(i,event.clientX,event.clientY,event.shiftKey);if(anchor!=null)gesture.current={anchor,page:i,crossed:true}}}}
            onPointerDown={event=>{if(event.target instanceof Element&&event.target.closest('[data-page-navigation]'))return;if(event.pointerType!=='mouse'&&i===active&&editor?.isEditable){event.preventDefault();focusPageBlank(i,event.clientX,event.clientY,event.shiftKey);return;}if(event.pointerType!=='mouse'&&i!==active){event.preventDefault();selectSheet(i,event.clientX,event.clientY,event.shiftKey)}}}>
            <header className="sheet-running"><strong>SEAT OF WISDOM ACADEMY</strong><span className="sheet-page-breadcrumb" title={context}>{context}{weekIndex>=0?' › Week '+(weekIndex+1):''}{topics[topicOnPage(topics,i)]?' › '+topics[topicOnPage(topics,i)].label:''}</span></header>
            {editor&&i!==active&&visible.has(i)&&<SheetMirror editor={editor} title={title} page={i} stride={g.stride} revision={revision}/>}
            {i!==active&&highlights.filter(h=>h.page===i).map((h,n)=><span key={n} className="cross-page-highlight" aria-hidden="true" style={{left:g.margin+h.left,top:g.margin+h.top,width:h.width,height:h.height}}/>)}
            <footer className="sheet-folio" data-page-navigation>
              {weekIndex>=0&&weeks&&onSelectWeek&&<button type="button" aria-label={'Previous week from page '+(i+1)} disabled={weekLocked||weekIndex===0} onClick={()=>void navigateWeek(weeks[weekIndex-1]?.id)}>‹ Week</button>}
              {topics.length>1&&<button type="button" aria-label={'Previous topic from page '+(i+1)} disabled={topicOnPage(topics,i)<=0} onClick={()=>navigateTopic(topicOnPage(topics,i)-1)}>‹ Topic</button>}
              <span>{i+1}</span>
              {topics.length>1&&<button type="button" aria-label={'Next topic from page '+(i+1)} disabled={topicOnPage(topics,i)>=topics.length-1} onClick={()=>navigateTopic(topicOnPage(topics,i)+1)}>Topic ›</button>}
              {weekIndex>=0&&weeks&&onSelectWeek&&<button type="button" aria-label={'Next week from page '+(i+1)} disabled={weekLocked||weekIndex>=weeks.length-1} onClick={()=>void navigateWeek(weeks[weekIndex+1]?.id)}>Week ›</button>}
            </footer>
          </article>)}
          <div className={'sheet-window live-sheet'+(continuous?' continuous-live':'')} style={continuous?undefined:{top:active*pitch+g.margin}} aria-label={continuous?'Continuous lesson text':'Lesson text on page '+(active+1)}
            onPointerDown={event=>{if(event.button!==0||!editor?.isEditable||editor.isDestroyed||editor.view.dom.contains(event.target as Node))return;
              event.preventDefault();if(continuous)editor.commands.focus('end',{scrollIntoView:false});else focusPageBlank(active,event.clientX,event.clientY,event.shiftKey);}}>
            <div className="sheet-flow" ref={flow} style={{transform:continuous?'none':'translateX(-'+active*g.stride+'px)'}}>
              <h1 className="sheet-title">{title}</h1><EditorContent editor={editor}/>
            </div>
          </div>
        </div>
      </div>
    </div>
    {imageDrop.notice&&<div className="image-drop-notice" role="status">{imageDrop.notice}<button type="button" aria-label="Dismiss image message" onClick={imageDrop.dismiss}>×</button></div>}
    <div className="sheet-status" aria-label="Document view">
      <button type="button" title="Previous page" aria-label="Previous page" disabled={continuous||viewed===0} onClick={()=>go(viewed-1)}><ChevronLeft size={16}/></button>
      <output aria-label="Page count">{containsPdf?'Original PDF preview':continuous?'Continuous view':'Page '+(viewed+1)+' of '+total}</output>
      <button type="button" title="Next page" aria-label="Next page" disabled={continuous||viewed>=total-1} onClick={()=>go(viewed+1)}><ChevronRight size={16}/></button>
      <button type="button" aria-pressed={continuous} title={containsPdf?"Original PDF pages use continuous preview":"Switch between A4 pages and continuous editing"} disabled={containsPdf} onClick={toggleContinuous}>{continuous?'A4 pages':mobile.narrow?'Edit full width':'Continuous view'}</button>
      {editor?.isEditable&&<button type="button" onClick={()=>editor.commands.focus('end',{scrollIntoView:true})} title="Place the cursor at the end of the lesson">Start typing</button>}
      <span className="sheet-words">{words.toLocaleString()} words</span><span className="paper-format">{settings.paper}</span>
      <select aria-label="Page zoom" value={zoom} disabled={continuous} onChange={e=>setZoom(e.target.value)}><option value="fit">Fit width</option>{[50,75,85,100,125,150,200].map(n=><option key={n} value={n}>{n}%</option>)}</select>
      {onExpand&&<button type="button" className="editor-focus-button" aria-label={expanded?'Exit focus mode':'Focus mode'} title={expanded?'Exit focus mode':'Focus mode'} onClick={onExpand}>{expanded?<Minimize2 size={16}/>:<Maximize2 size={16}/>}</button>}
      {children}
    </div>
  </div>;
}
