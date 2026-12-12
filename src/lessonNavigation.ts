export type TopicHeading={pos:number;level:number;label:string};
export type PageTopic=TopicHeading&{page:number};
// H2 is the Studio's topic heading. Fall back to the shallowest heading level.
export function chooseTopicHeadings(headings:TopicHeading[]){
  if(!headings.length)return [];
  const level=headings.some(h=>h.level===2)?2:Math.min(...headings.map(h=>h.level));
  return headings.filter(h=>h.level===level).sort((a,b)=>a.pos-b.pos);
}
export function topicAtPosition(topics:TopicHeading[],position:number){
  if(!topics.length)return -1;
  let selected=0;
  for(let i=0;i<topics.length&&topics[i].pos<=position;i++)selected=i;
  return selected;
}
// On continuation pages use the preceding topic; on pages introducing a topic use the first one.
export function topicOnPage(topics:PageTopic[],page:number){
  if(!topics.length)return -1;
  const first=topics.findIndex(t=>t.page===page);
  if(first!==-1)return first;
  let selected=0;
  for(let i=0;i<topics.length&&topics[i].page<page;i++)selected=i;
  return selected;
}
