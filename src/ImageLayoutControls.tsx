import {useEffect,useState} from 'react';
import type {Editor} from '@tiptap/core';

export default function ImageLayoutControls({editor}:{editor:Editor|null}){
 const [,refresh]=useState(0);
 useEffect(()=>{if(!editor)return;const update=()=>refresh(v=>v+1);editor.on('transaction',update);return()=>{editor.off('transaction',update)}},[editor]);
 if(!editor)return null;
 const node=editor.isActive('image')?'image':editor.isActive('figure')?'figure':null;
 if(!node)return null;
 const attrs=editor.getAttributes(node),width=Number(attrs.width)||70;
 const change=(values:Record<string,unknown>)=>editor.commands.updateAttributes(node,values);
 return <div className="image-layout-controls"><label>Image width <input type="range" min="20" max="100" step="5" value={width} onChange={e=>change({width:Number(e.target.value)})}/> {width}%</label>
 <label>Position <select value={attrs.alignment||'center'} onChange={e=>change({alignment:e.target.value})}>{['left','center','right'].map(a=><option key={a}>{a}</option>)}</select></label>
 <label>Alt text <input value={attrs.alt||''} onChange={e=>change({alt:e.target.value})}/></label>
 {node==='figure'&&<label>Caption <input value={attrs.caption||''} onChange={e=>change({caption:e.target.value})}/></label>}</div>;
}
