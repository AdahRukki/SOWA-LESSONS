import {randomUUID} from 'node:crypto';
import {readFileSync} from 'node:fs';

const elapsed = start => Math.round((performance.now() - start) * 10) / 10;
const resources = new Map([
  ['/api/me', 'session'],
  ['/api/documents/curriculum', 'curriculum'],
  ['/api/documents/workspace', 'workspace'],
  ['/api/catalogue/curriculum','curriculum-directory'],
  ['/api/catalogue/workspace','workspace-directory'],
  ['/api/workspace/changes', 'changes'],
]);
function assetName() {
  try {
    const html = readFileSync(new URL('../dist/index.html', import.meta.url), 'utf8');
    return html.match(/src="\/assets\/(index-[\w-]+\.js)"/)?.[1] ?? 'unknown';
  } catch { return 'unknown'; }
}
const asset = assetName();

// Log only known route labels and numeric measurements. Never log URLs, headers or payloads.
export function requestTiming(req, res, next) {
  const resource = resources.get(req.path.toLowerCase().replace(/\/+$/, '')) ??
    (req.path.startsWith('/api/schemes/') ? 'scheme' :
     req.path.startsWith('/api/lessons/') ? 'lesson' : null);
  if (!resource) return next();
  const supplied = req.get('X-Request-Id');
  const requestId = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(supplied ?? '') ? supplied : randomUUID();
  res.set('X-Request-Id', requestId);
  const start = performance.now();
  const trace = req.studioTrace = {event:'studio.request', at:new Date().toISOString(),
    requestId, asset, resource, method:req.method};
  // close follows finish on normal responses, and also fires for an interrupted download.
  res.once('close', () => {
    const completed = res.writableFinished;
    console.info(JSON.stringify({...trace, role:req.studioUser?.role,
      status:completed || res.headersSent ? res.statusCode : null,
      outcome:completed ? 'completed' : 'cancelled',
      bytes:trace.bytes ?? (completed ? Number(res.getHeader('Content-Length') ?? 0) : null),
      durationMs:elapsed(start)}));
  });
  next();
}

// Keep acquisition and query time separate, including timeouts. The backend PID
// and timestamp allow a slow query to be matched to PostgreSQL activity.
export async function timedQuery(pool, req, res, phase, sql, values) {
  const trace = req.studioTrace;
  if (!trace) return pool.query(sql, values);
  const start = performance.now();
  let client;
  try { client = await pool.connect(); }
  finally { trace[phase + 'WaitMs'] = elapsed(start); }
  const queryStart = performance.now();
  trace[phase + 'Pid'] = client.processID;
  try {
    return await client.query(sql, values);
  } finally {
    client.release();
    trace[phase + 'QueryMs'] = elapsed(queryStart);
    if (!res.headersSent && !res.destroyed) {
      res.append('Server-Timing', phase + 'Wait;dur=' + trace[phase + 'WaitMs'] +
        ', ' + phase + 'Query;dur=' + trace[phase + 'QueryMs']);
    }
  }
}

export function requestError(error, req, res, next) {
  // Body-parser messages can contain fragments of confidential request bodies.
  const status = [400, 413, 415].includes(error.status) ? error.status : 500;
  const code = /^[0-9A-Z]{5}$/.test(error.code ?? '') ? error.code : 'request_failed';
  if (req.studioTrace) req.studioTrace.error = code;
  else console.error(JSON.stringify({event:'studio.error', status, code}));
  if (res.headersSent) return res.destroy();
  res.status(status).json({error:'Request failed'});
}
