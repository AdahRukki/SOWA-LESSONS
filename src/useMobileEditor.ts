import {useEffect,useState} from 'react';
export function useMobileEditor(){
 const [narrow,setNarrow]=useState(()=>window.matchMedia('(max-width: 700px)').matches);
 const [keyboard,setKeyboard]=useState(false);
 useEffect(()=>{
  const query=window.matchMedia('(max-width: 700px)');
  const viewport=window.visualViewport;
  const measure=()=>{
   setNarrow(query.matches);
   // Pinch zoom and ordinary browser chrome changes are not a software keyboard.
   const editable=document.activeElement instanceof HTMLElement&&document.activeElement.matches('.ProseMirror[contenteditable="true"]');
   setKeyboard(query.matches&&editable&&!!viewport&&Math.abs(viewport.scale-1)<.03&&window.innerHeight-viewport.height>140);
  };
  query.addEventListener('change',measure);viewport?.addEventListener('resize',measure);
  window.addEventListener('resize',measure);document.addEventListener('focusin',measure);document.addEventListener('focusout',measure);
  measure();
  return ()=>{query.removeEventListener('change',measure);viewport?.removeEventListener('resize',measure);window.removeEventListener('resize',measure);document.removeEventListener('focusin',measure);document.removeEventListener('focusout',measure)};
 },[]);
 return {narrow,keyboard};
}
