export type LoadingPhase='view'|'tiles'|'frames';
/** Timing is measured per phase; an unseen 3D phase has no honest time estimate yet. */
export class LoadingProgress{
 private phase:LoadingPhase|null=null;private started=0;private initial=0;private lastTotal=0;private lastDone=0;
 private rates:Partial<Record<LoadingPhase,number>>={};private maximum=0;
 private learn(now:number){if(this.phase&&this.lastDone>=this.lastTotal&&this.lastTotal>this.initial)this.rates[this.phase]=(now-this.started)/1000/(this.lastTotal-this.initial);}
 reset(now=performance.now()){this.learn(now);this.phase=null;this.maximum=0;}
 sample(phase:LoadingPhase,done:number,total:number,threeD:boolean,years:number,now=performance.now()){
  if(this.phase!==phase){
   this.learn(now);if(phase==='view'||this.phase==='frames'&&phase==='tiles')this.maximum=0;
   this.phase=phase;this.started=now;this.initial=done;this.lastTotal=total;
  }
  this.lastTotal=total;this.lastDone=done;
  const elapsed=(now-this.started)/1000,completed=done-this.initial;
  const rate=elapsed>=1&&completed>0?elapsed/completed:this.rates[phase];
  const raw=phase==='view'||!total?null:phase==='frames'?50+50*done/total:(threeD?50:100)*done/total;
  if(raw!==null)this.maximum=Math.max(this.maximum,Math.min(100,raw));
  const next=threeD&&phase==='tiles'?this.rates.frames:0;
  const remaining=phase!=='view'&&total>0&&done>=total&&(!threeD||phase==='frames')?0:phase==='view'||!total||rate===undefined||next===undefined?null:Math.max(0,(total-done)*rate+(next||0)*years);
  return{percent:raw===null?null:Math.round(this.maximum),remaining,elapsed};
 }
}
export function remainingTime(seconds:number|null){
 if(seconds===null)return 'Estimating remaining time…';
 if(seconds<2)return 'Almost ready';
 if(seconds<60)return `About ${Math.ceil(seconds)} s remaining`;
 return `About ${Math.ceil(seconds/60)} min remaining`;
}
