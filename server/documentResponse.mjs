import {Readable} from 'node:stream';
import {pipeline} from 'node:stream/promises';
import {createGzip} from 'node:zlib';

// Stream compressed output with backpressure. Avoid creating a second, large
// UTF-8 buffer for documents containing entire lessons and embedded diagrams.
function* chunks(text) {
  for (let start=0;start<text.length;) {
    let end=Math.min(start+65536,text.length);
    const last=text.charCodeAt(end-1);
    if(last>=0xd800 && last<=0xdbff && end<text.length)end++;
    yield text.slice(start,end);
    start=end;
  }
}

export async function sendDocument(req,res,body){
  if(res.destroyed)return;
  res.type('application/json').vary('Accept-Encoding');
  const trace=req.studioTrace??{};
  trace.rawBytes=Buffer.byteLength(body);
  if(trace.rawBytes<2048 || !req.get('Accept-Encoding') ||
     req.acceptsEncodings('gzip','identity')!=='gzip'){
    return res.send(body);
  }
  res.set('Content-Encoding','gzip');
  trace.encoding='gzip';
  trace.bytes=0;
  const gzip=createGzip({level:1});
  gzip.on('data',chunk=>{trace.bytes+=chunk.length});
  await pipeline(Readable.from(chunks(body)),gzip,res);
}
