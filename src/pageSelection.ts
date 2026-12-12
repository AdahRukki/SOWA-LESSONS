export type Rect = {left:number;top:number;right:number;bottom:number};
export type Highlight = {page:number;left:number;top:number;width:number;height:number};
export function sheetAt(y:number,stackTop:number,pitch:number,scale:number,total:number){
  return Math.min(Math.max(0,total-1),Math.max(0,Math.floor((y-stackTop)/(pitch*scale))));
}
export function insideSheet(x:number,y:number,bounds:Rect){
  return {left:Math.max(bounds.left+1,Math.min(bounds.right-1,x)),top:Math.max(bounds.top+1,Math.min(bounds.bottom-1,y))};
}
export function pageHighlights(rects:Iterable<Rect>,flow:Pick<Rect,'left'|'top'>,scale:number,stride:number,bodyWidth:number,bodyHeight:number,total:number):Highlight[]{
  const result:Highlight[]=[];
  for(const rect of rects){
    const x1=(rect.left-flow.left)/scale,x2=(rect.right-flow.left)/scale;
    const top=Math.max(0,(rect.top-flow.top)/scale),bottom=Math.min(bodyHeight,(rect.bottom-flow.top)/scale);
    if(bottom<=top||x2<=x1)continue;
    const first=Math.max(0,Math.floor(x1/stride)),last=Math.min(total-1,Math.floor(x2/stride));
    for(let page=first;page<=last;page++){
      const left=Math.max(0,x1-page*stride),right=Math.min(bodyWidth,x2-page*stride);
      if(right>left)result.push({page,left,top,width:right-left,height:bottom-top});
    }
  }
  return result;
}
