import {useCallback,useEffect,useRef,useState,type ReactNode} from 'react';
import {readCurriculumIndex,readWorkspaceIndex} from './catalogue';
import {type StoredData} from './offlineStorage';
import {StudioError,errorMessage,needsSignIn,recheckAccess} from './studioApi';
import type {AcademicLibrary} from './academic';
import './recovery.css';

type State = {status:'loading'|'ready'; error?:undefined} | {status:'failed';error:Error};
function useSection<T>(read:(signal:AbortSignal)=>Promise<T>, accept:(data:T)=>void) {
  const [state,setState] = useState<State>({status:'loading'});
  const pending = useRef<AbortController|null>(null);
  const acceptRef = useRef(accept);
  acceptRef.current = accept;
  const load = useCallback(async (retry=false)=>{
    if (pending.current) return;
    const controller = pending.current = new AbortController();
    setState({status:'loading'});
    try {
      if (retry) await recheckAccess();
      controller.signal.throwIfAborted();
      const value = await read(controller.signal);
      if (controller.signal.aborted) return;
      acceptRef.current(value);
      setState({status:'ready'});
    } catch (error) {
      if (!controller.signal.aborted) setState({status:'failed',error:error instanceof Error ? error : Error('Please retry.')});
    } finally {
      if (pending.current===controller) pending.current=null;
    }
  },[read]);
  useEffect(()=>{
    void load();
    return ()=>{pending.current?.abort();pending.current=null;};
  },[load]);
  return {...state,retry:()=>{if (state.status==='failed') void load(true);}};
}

// Each store is read once per successful mount. Retrying one never resets the
// selection, revision, editor instance or save queue of the other.
export function useStudioLoads<T>(onLibrary:(library:AcademicLibrary)=>void,onLessons:(data:StoredData<T>)=>void) {
  const curriculum = useSection(readCurriculumIndex,onLibrary);
  const workspace = useSection(readWorkspaceIndex<T>,onLessons);
  return {curriculum,workspace};
}

export function SignInLink() {
  return needsSignIn() ? <a href="/studio" target="_blank" rel="noopener noreferrer">Sign in again ↗</a> : null;
}

export function LoadNotice({loads,admin=false,children}:{
  loads:ReturnType<typeof useStudioLoads>;admin?:boolean;children?:ReactNode;
}) {
  const sections = [{name:'Curriculum',...loads.curriculum},{name:'Lesson notes',...loads.workspace}];
  const failed = sections.filter(s=>s.status==='failed');
  const loading = sections.filter(s=>s.status==='loading');
  if (!failed.length && !loading.length) return null;
  return <section className={'studio-recovery'+(failed.length?' problem':'')} aria-label="Workspace connection">
    <div>
      {loading.length>0 && <p role="status">Loading {loading.map(s=>s.name.toLowerCase()).join(' and ')}…</p>}
      {failed.map(({name,error})=><div key={name}>
        <p role="alert"><strong>{name} unavailable.</strong> {errorMessage(error)}</p>
        {error instanceof StudioError && <>
          {admin && error.issues.length>0 && <details><summary>Records to check ({error.issues.length})</summary>
            <ul>{error.issues.map((issue,i)=><li key={i}>{issue}</li>)}</ul>
          </details>}
        </>}
      </div>)}
      {failed.some(s=>s.error instanceof StudioError&&s.error.requestId)&&
        <details className="request-ids"><summary>Request details</summary>
          {failed.map(({name,error})=>error instanceof StudioError&&error.requestId&&<small key={name}>{name} · {error.requestId}</small>)}
        </details>}
    </div>
    {failed.length>0 && <div className="recovery-actions">
      <SignInLink/>
      <button type="button" onClick={()=>failed.forEach(s=>s.retry())}>
        {failed.length===2?'Retry both':failed[0].name==='Curriculum'?'Retry curriculum':'Retry lesson notes'}
      </button>
      {children}
    </div>}
  </section>;
}
