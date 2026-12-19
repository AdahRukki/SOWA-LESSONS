// Unopened schemes are directory entries. They must never be sent to the
// server as if they were full schemes with zero weeks.
const collections=['classes','sessions','subjects','schemes'];
const same=(a,b)=>a===b||JSON.stringify(a)===JSON.stringify(b);
const validId=id=>typeof id==='string'&&id.length>0;
const record=value=>value&&typeof value==='object'&&!Array.isArray(value);
function check(ok){
 if(!ok)throw Error('Invalid or incomplete curriculum change.');
}
function index(rows){
 check(Array.isArray(rows));
 const map=new Map();
 for(const row of rows){
  check(record(row)&&validId(row.id)&&!map.has(row.id));
  map.set(row.id,row);
 }
 return map;
}

export function curriculumChanges(before,after){
 const changes={};
 check(before.version===1&&after.version===1&&!!before.catalogue===!!after.catalogue);
 for(const name of collections){
  const old=index(before[name]??[]),next=index(after[name]??[]);
  const put=[],remove=[];
  for(const id of old.keys())if(!next.has(id))remove.push(id);
  for(const [id,row] of next){
   if(same(old.get(id),row))continue;
   if(name==='schemes')check(row.weekCount===undefined&&row.topicCount===undefined&&Array.isArray(row.weeks));
   put.push(row);
  }
  const order=[...next.keys()];
  // Map.set preserves existing order, appending only new records.
  const natural=[...old.keys()].filter(id=>next.has(id)).concat(order.filter(id=>!old.has(id)));
  const reorder=!same(order,natural);
  if(!put.length&&!remove.length&&!reorder)continue;
  if(after.catalogue)check(
   // Subject management needs only the directory. Preserve all unseen schemes
   // and allow subject additions, renames, ordering and archive changes.
   (name==='subjects'&&!remove.length&&!reorder)||
   (name==='schemes'&&!remove.length&&!reorder&&put.every(row=>old.has(row.id)))
  );
  changes[name]={put,remove,...(reorder?{order}:{})};
 }
 return changes;
}

export function applyCurriculumChanges(current,changes){
 check(record(changes)&&Object.keys(changes).length>0&&current?.version===1&&!current.catalogue);
 const next={...current};
 for(const [name,change] of Object.entries(changes)){
  check(collections.includes(name)&&record(change)&&Object.keys(change).every(k=>['put','remove','order'].includes(k)));
  const rows=index(current[name]??[]),put=index(change.put);
  const {remove,order}=change;
  check(Array.isArray(remove)&&(put.size||remove.length||order));
  for(const id of remove)check(!put.has(id)&&rows.delete(id));
  for(const [id,row] of put){
   const old=rows.get(id);
   if(name==='schemes'){
    check(row.weekCount===undefined&&row.topicCount===undefined&&Array.isArray(row.weeks));
    if(old)check(['classId','subjectId','term','sessionId'].every(k=>row[k]===old[k]));
   }
   if(name==='subjects'&&old)check(row.classId===old.classId);
   rows.set(id,row);
  }
  if(order!==undefined)check(Array.isArray(order)&&order.length===rows.size&&new Set(order).size===rows.size&&order.every(id=>rows.has(id)));
  next[name]=order?order.map(id=>rows.get(id)):[...rows.values()];
 }
 return next;
}
