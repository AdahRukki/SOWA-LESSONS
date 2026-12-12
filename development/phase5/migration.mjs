import {createHash} from 'node:crypto';
import {isDeepStrictEqual} from 'node:util';
export const sha256 = value => createHash('sha256').update(value).digest('hex');
const copy = value => structuredClone(value);
const requireThat = (condition, message) => { if (!condition) throw Error(message); };
const validId = value => typeof value === 'string' && value.length > 0;
const imagePattern = /data:image\/[a-z0-9.+-]+;base64,[a-z0-9+/]+={0,2}(?=[\s"'<>)]|$)/gi;
function encodeHtml(html, media) {
  requireThat(typeof html === 'string', 'Invalid lesson HTML');
  const parts = []; let start = 0;
  for (const match of html.matchAll(imagePattern)) {
    const uri = match[0], raw = uri.slice(uri.indexOf(',') + 1), bytes = Buffer.from(raw, 'base64');
    if (!bytes.length || bytes.toString('base64').replace(/=+$/, '') !== raw.replace(/=+$/, '')) continue;
    const id = sha256(uri);
    const entry = {id, uri, byteSha256:sha256(bytes), size:bytes.length};
    if (media.has(id)) requireThat(isDeepStrictEqual(media.get(id), entry), 'Media collision');
    else media.set(id, entry);
    if (match.index > start) parts.push({text:html.slice(start, match.index)});
    parts.push({media:id}); start = match.index + uri.length;
  }
  if (start < html.length || !parts.length) parts.push({text:html.slice(start)});
  return parts;
}
function decodeHtml(parts, media) {
  requireThat(Array.isArray(parts), 'Invalid HTML parts');
  return parts.map(part => {
    if (typeof part.text === 'string' && !Object.hasOwn(part,'media')) return part.text;
    requireThat(typeof part.media === 'string' && !Object.hasOwn(part,'text'), 'Invalid media part');
    const item = media.get(part.media);
    requireThat(item && sha256(item.uri) === item.id && item.id === part.media, 'Missing or corrupted media');
    const bytes = Buffer.from(item.uri.slice(item.uri.indexOf(',')+1),'base64');
    requireThat(sha256(bytes) === item.byteSha256 && bytes.length === item.size, 'Media byte checksum mismatch');
    return item.uri;
  }).join('');
}
function indexRows(rows, key, label) {
  requireThat(Array.isArray(rows), 'Missing '+label);
  const map = new Map();
  for (const row of rows) {const id=key(row); requireThat(!map.has(id), 'Duplicate '+label+' key'); map.set(id,row);}
  return map;
}
const pair = (p,w) => JSON.stringify([p,w]);
export function splitWorkspace(envelope) {
  requireThat(Number.isSafeInteger(envelope?.revision) && envelope.revision >= 1 && Array.isArray(envelope.value?.projects), 'Invalid workspace envelope');
  const {projects,...workspace} = copy(envelope.value);
  const output = {format:'sowa-migration-v1',sourceRevision:envelope.revision,workspace,projects:[],weeks:[],revisions:[],media:[]};
  const media = new Map(), projectIds = new Set();
  for (const [position,p] of projects.entries()) {
    requireThat(validId(p?.id) && !projectIds.has(p.id) && Array.isArray(p.weeks), 'Invalid or duplicate project');
    projectIds.add(p.id);
    const {weeks,...metadata}=p;
    output.projects.push({projectId:p.id,position,metadata});
    const weekIds=new Set();
    for (const [position,w] of weeks.entries()) {
      requireThat(validId(w?.id) && !weekIds.has(w.id) && typeof w.content==='string', 'Invalid or duplicate lesson week');
      weekIds.add(w.id);
      const {content,revisions,...metadata}=w;
      const hasHistory=Object.hasOwn(w,'revisions');
      requireThat(!hasHistory || Array.isArray(revisions), 'Invalid lesson history');
      output.weeks.push({projectId:p.id,weekId:w.id,position,version:0,metadata,hasHistory,html:encodeHtml(content,media)});
      for (const [position,r] of (revisions??[]).entries()) {
        requireThat(r && typeof r.content==='string', 'Invalid revision content');
        const {content,...metadata}=r;
        output.revisions.push({projectId:p.id,weekId:w.id,position,metadata,html:encodeHtml(content,media)});
      }
    }
  }
  output.media=[...media.values()].sort((a,b)=>a.id.localeCompare(b.id));
  requireThat(isDeepStrictEqual(reconstructWorkspace(output),envelope), 'Round-trip mismatch');
  return output;
}
function order(rows) {
  const sorted=[...rows].sort((a,b)=>a.position-b.position);
  requireThat(sorted.every((r,i)=>r.position===i), 'Missing or duplicate position');
  return sorted;
}
export function reconstructWorkspace(data) {
  requireThat(data?.format==='sowa-migration-v1' && Number.isSafeInteger(data.sourceRevision), 'Invalid migration data');
  const media=indexRows(data.media,r=>r.id,'media');
  const projects=indexRows(data.projects,r=>r.projectId,'project');
  const weeks=indexRows(data.weeks,r=>pair(r.projectId,r.weekId),'week');
  indexRows(data.revisions,r=>JSON.stringify([r.projectId,r.weekId,r.position]),'revision');
  for (const w of weeks.values()) requireThat(projects.has(w.projectId) && w.metadata.id===w.weekId, 'Orphan or mismatched week');
  for (const r of data.revisions) requireThat(weeks.get(pair(r.projectId,r.weekId))?.hasHistory, 'Orphan revision');
  const restored=order(data.projects).map(p=>{
    requireThat(p.metadata.id===p.projectId,'Mismatched project ID');
    return {...copy(p.metadata),weeks:order(data.weeks.filter(w=>w.projectId===p.projectId)).map(w=>{
      const result={...copy(w.metadata),content:decodeHtml(w.html,media)};
      if (w.hasHistory) result.revisions=order(data.revisions.filter(r=>r.projectId===w.projectId&&r.weekId===w.weekId)).map(r=>({...copy(r.metadata),content:decodeHtml(r.html,media)}));
      return result;
    })};
  });
  return {revision:data.sourceRevision,value:{...copy(data.workspace),projects:restored}};
}
export function reconcile(envelope, candidate) {
  const restored=reconstructWorkspace(candidate);
  requireThat(isDeepStrictEqual(restored,envelope),'Source and target differ');
  for (const item of candidate.media) decodeHtml([{media:item.id}],new Map([[item.id,item]]));
  return {sourceRevision:envelope.revision,projects:candidate.projects.length,weeks:candidate.weeks.length,revisions:candidate.revisions.length,uniqueMedia:candidate.media.length,mediaBytes:candidate.media.reduce((sum,m)=>sum+m.size,0),exactRoundTrip:true};
}
