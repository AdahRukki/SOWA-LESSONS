export type Identity = {username:string; role:'admin'|'editor'|'teacher'};
type Failure = 'expired'|'forbidden'|'conflict'|'invalid'|'timeout'|'network'|'http'|'missing';

export class StudioError extends Error {
  requestId?: string;
  constructor(public kind:Failure, message:string, public issues:string[] = []) {
    super(message);
    this.name = 'StudioError';
  }
}

let account: Identity | undefined;
let blocked: StudioError | undefined;
const accountKey = (user:Identity) => user.role + '/' + user.username;
export function setAccount(user:Identity) {
  account = user;
  blocked = undefined;
}
export function currentAccount() { return account ? accountKey(account) : undefined; }
export function needsSignIn() { return !!blocked; }
export function errorMessage(error:unknown) {
  return error instanceof Error ? error.message : 'The request failed. Please retry.';
}
export function invalidData(issues:string[] = []) {
  return new StudioError('invalid','The server returned invalid data. The original records are unchanged.',issues);
}

function responseError(status:number) {
  if (status === 401) return new StudioError('expired','Your session expired. Sign in again with the same account, then retry here.');
  if (status === 403) return new StudioError('forbidden','Access has changed. Check your account and permissions before retrying.');
  if (status === 409) return new StudioError('conflict','Another session changed this document. Download your draft before comparing versions.');
  if (status === 413) return new StudioError('http','This change is too large. Download your draft and reduce the image sizes.');
  return new StudioError('http','The server returned HTTP ' + status + '. Please retry.');
}

function resourceTiming(path:string, start:number) {
  const entries = performance.getEntriesByName(new URL(path, location.href).href,'resource') as PerformanceResourceTiming[];
  const entry = entries.filter(e=>e.startTime>=start).pop();
  if (!entry) return {};
  return {
    firstByteMs:entry.responseStart ? Math.round(entry.responseStart-start) : undefined,
    transferBytes:entry.transferSize, encodedBytes:entry.encodedBodySize, decodedBytes:entry.decodedBodySize
  };
}

// The timeout includes body transfer. Timings never include content, account names,
// credentials, query strings, dynamic lesson IDs or server error bodies.
export async function studioRequest<T>(
  path:string, options:RequestInit, timeoutMs:number, decode:(value:any)=>T
): Promise<T> {
  const session = path === '/api/me';
  if (!session && blocked) throw blocked;
  const parent = options.signal;
  const controller = new AbortController();
  const cancel = () => controller.abort();
  parent?.throwIfAborted();
  parent?.addEventListener('abort',cancel,{once:true});
  let timedOut = false;
  const timer = setTimeout(()=>{timedOut=true;controller.abort();},timeoutMs);
  const start = performance.now();
  const at = new Date().toISOString();
  const headers = new Headers(options.headers);
  let requestId:string = crypto.randomUUID?.() ?? '';
  if(requestId)headers.set('X-Request-Id',requestId);
  if (!session && account) headers.set('X-Studio-Account',accountKey(account));
  let status:number|undefined, received:number|undefined, downloaded:number|undefined;
  let outcome = 'ok';
  try {
    const result = await fetch(path,{...options,headers,credentials:'same-origin',cache:'no-store',signal:controller.signal});
    received = performance.now();
    status = result.status;
    const id = result.headers.get('X-Request-Id');
    if (id && /^[\da-f-]{36}$/i.test(id)) requestId = id;
    if (path==='/api/documents/curriculum' && options.method==='PATCH') {
      if (status===504||status===502) throw new StudioError('timeout','The server did not confirm the save. Your draft is still here.');
      if (status===413) throw new StudioError('http','The curriculum exceeds the save limit. Download the draft before reducing the import.');
      if (status===400) throw new StudioError('invalid','Check the class, subject and week links before retrying. Download your draft to keep a copy.');
    }
    if (!result.ok) throw responseError(status);
    const text = await result.text();
    downloaded = performance.now();
    controller.signal.throwIfAborted();
    try { return decode(JSON.parse(text)); }
    catch (e) { throw e instanceof StudioError ? e : invalidData(); }
  } catch (e) {
    if (parent?.aborted) {
      outcome = 'cancelled';
      throw parent.reason;
    }
    const error = timedOut ? new StudioError('timeout','The request timed out. Please retry.') :
      e instanceof StudioError ? e : new StudioError('network','Connection lost. Check your connection and retry.');
    error.requestId = requestId;
    outcome = error.kind;
    if (!session && (error.kind === 'expired' || error.kind === 'forbidden')) blocked = error;
    throw error;
  } finally {
    clearTimeout(timer);
    parent?.removeEventListener('abort',cancel);
    if (typeof window !== 'undefined') try {
      const end = performance.now();
      const resource = session ? 'session' : (path.startsWith('/api/documents/')||path.startsWith('/api/catalogue/')) ? path.split('/').pop() :
        path === '/api/workspace/changes' ? 'changes' : 'lesson';
      const metric = {at,requestId,resource,method:options.method??'GET',status,outcome,
        build:document.querySelector<HTMLScriptElement>('script[type="module"][src]')?.src.split('/').pop()?.split('?')[0],
        durationMs:Math.round(end-start),firstByteMs:received===undefined?undefined:Math.round(received-start),
        downloadMs:received===undefined?undefined:Math.round((downloaded??end)-received),
        processingMs:downloaded===undefined?undefined:Math.round(end-downloaded),
        ...resourceTiming(path,start)};
      console.info('studio.request',metric);
    } catch { /* Diagnostics must never fail a read or an acknowledged write. */ }
  }
}

export function readIdentity(signal?:AbortSignal) {
  return studioRequest<Identity>('/api/me',{signal},10000,user=>{
    if (!user || typeof user.username!=='string' || !user.username ||
        !['admin','editor','teacher'].includes(user.role)) throw invalidData();
    return {username:user.username,role:user.role};
  });
}

let checking:Promise<void> | undefined;
export async function recheckAccess() {
  if (!blocked) return;
  if (!checking) checking = readIdentity().then(user=>{
    if (currentAccount() !== accountKey(user)) throw new StudioError('forbidden','Sign in with the same account and role to continue this draft.');
    blocked = undefined;
  }).finally(()=>{checking=undefined;});
  return checking;
}
