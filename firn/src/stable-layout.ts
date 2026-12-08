export interface ViewPadding{left:number;right:number;top:number;bottom:number}
/** The visible map and its export share one crop after panels are measured. */
export function viewFrame(width:number,height:number,padding:ViewPadding){return{x:padding.left,y:padding.top,width:Math.max(1,width-padding.left-padding.right),height:Math.max(1,height-padding.top-padding.bottom)};}
/** Ignore subpixel oscillation and constrain padding to leave a usable scene. */
export function dockLayout(previous:number,dockHeight:number,workspaceHeight:number,mobile:boolean,explorerWidth:number,detailWidth:number,detailHeight:number,dockInset=30){
  const requested=Math.round(dockHeight)+dockInset;
  const clearance=Math.abs(requested-previous)<=1?previous:requested;
  const padding:ViewPadding={left:mobile?0:Math.round(explorerWidth),right:mobile?0:Math.round(detailWidth),top:mobile?80:0,bottom:Math.min(Math.max(0,workspaceHeight-120),clearance+(mobile?Math.round(detailHeight):0))};
  return{clearance,padding};
}
const markupCache=new WeakMap<Element,string>();
/** Preserve DOM nodes and scroll positions when a status notification changes no content. */
export function setMarkup(element:Element,html:string){if(markupCache.get(element)===html)return;markupCache.set(element,html);element.innerHTML=html;}
