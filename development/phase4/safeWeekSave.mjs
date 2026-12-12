// Standalone candidate. Requires durable per-account/lesson/tab storage and an authenticated API.
export function createWeekSaveController({store, send, id, wait = ms => new Promise(r => setTimeout(r, ms)), retryDelays = [3000, 10000, 30000]}) {
  let tail = Promise.resolve();
  let active;
  let state;
  const clone = v => structuredClone(v);
  const serial = fn => { const task = tail.then(fn); tail = task.catch(() => {}); return task; };
  async function read() {
    if (!state) state = await store.read();
    if (!state || !Number.isSafeInteger(state.version) || typeof state.base !== 'string' || typeof state.draft !== 'string') throw Error('Initialize from an authoritative lesson or recover its existing draft first.');
    return state;
  }
  async function commit(next) { await store.write(clone(next)); state = next; }
  const snapshot = () => serial(async () => clone(await read()));
  const edit = content => serial(async () => {
    if (typeof content !== 'string') throw TypeError('Invalid lesson content');
    await commit({...await read(), draft:content});
    return clone(state);
  });
  async function run() {
    for (;;) {
      const op = await serial(async () => {
        const s = await read();
        if (s.blocked) return null;
        if (s.pending) return clone(s.pending);
        if (s.draft === s.base) return null;
        const pending = {changeId:id(), expectedVersion:s.version, content:s.draft};
        await commit({...s,pending});
        return clone(pending);
      });
      if (!op) return snapshot();
      let result;
      for (let attempt=0;;attempt++) {
        try { result = await send(clone(op)); }
        catch (error) {
          const retryable = ['network','timeout','temporary'].includes(error?.kind);
          if (retryable && attempt < retryDelays.length) { await wait(retryDelays[attempt]); continue; }
          await serial(async () => commit({...await read(),blocked:{kind:retryable?'retry-exhausted':error?.kind ?? 'unknown'}}));
          throw error;
        }
        break;
      }
      const next = await serial(async () => {
        const s = await read();
        if (result?.kind === 'conflict' && Number.isSafeInteger(result.version) && result.version >= 0 && typeof result.content === 'string') {
          await commit({...s,blocked:{kind:'conflict',version:result.version,content:result.content}});
          return false;
        }
        if (result?.kind !== 'saved' || result.changeId !== op.changeId || result.version !== op.expectedVersion+1) {
          await commit({...s,blocked:{kind:'invalid-acknowledgement'}});
          throw Error('The save acknowledgement is invalid; draft and pending change retained.');
        }
        await commit({...s,version:result.version,base:op.content,pending:null,blocked:null});
        return true;
      });
      if (!next) return snapshot();
    }
  }
  function save() {
    if (!active) { active = run().finally(() => { active = undefined; }); }
    return active;
  }
  function resolveConflict({version,content,reviewedDraft}) {
    return serial(async () => {
      const s = await read();
      if (s.blocked?.kind !== 'conflict' || s.blocked.version !== version || s.blocked.content !== content || typeof reviewedDraft !== 'string') throw Error('Review the conflict before resolving it.');
      await commit({...s,version,base:content,draft:reviewedDraft,pending:null,blocked:null});
      return clone(state);
    });
  }
  function resume() {
    return serial(async () => {
      const s=await read();
      if (s.blocked?.kind === 'conflict') throw Error('Resolve the conflict first.');
      await commit({...s,blocked:null});
    }).then(save);
  }
  return {edit,save,snapshot,resolveConflict,resume};
}
// Database adapter must atomically commit content, version, revision and scoped receipt.
export function decideWeekSave(week, operation, receipt) {
  const {changeId, expectedVersion, content} = operation ?? {};
  if (!week || !Number.isSafeInteger(week.version) || week.version < 0 || typeof week.content !== 'string' || typeof changeId !== 'string' || !/^[\w-]{1,128}$/.test(changeId) || !Number.isSafeInteger(expectedVersion) || expectedVersion < 0 || expectedVersion >= Number.MAX_SAFE_INTEGER || typeof content !== 'string' || Buffer.byteLength(content,'utf8') > 8000000) return {kind:'invalid'};
  if (receipt) {
    if (receipt.changeId !== changeId || receipt.expectedVersion !== expectedVersion || receipt.content !== content) return {kind:'invalid'};
    return {kind:'saved',changeId,version:receipt.version,replay:true};
  }
  if (week.version !== expectedVersion) return {kind:'conflict',version:week.version,content:week.content};
  const version=week.version+1;
  return {kind:'saved',changeId,version,replay:false,week:{...week,version,content},revision:{version:week.version,content:week.content},receipt:{changeId,expectedVersion,content,version}};
}
