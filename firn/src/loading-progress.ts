export type LoadingPhase='view'|'tiles';
/** Estimate background downloads from completed work, without blocking the current scene. */
export class LoadingProgress{
 private phase:LoadingPhase|null=null;private started=0;private initial=0;private lastTotal=0;private lastDone=0;
 private rates:Partial<Record<LoadingPhase,number>>={};private maximum=0;
 private learn(now:number){if(this.phase&&this.lastDone>=this.lastTotal&&this.lastTotal>this.initial)this.rates[this.phase]=(now-this.started)/1000/(this.lastTotal-this.initial);}
 reset(now=performance.now()){this.learn(now);this.phase=null;this.maximum=0;}
 sample(phase:LoadingPhase,done:number,total:number,now=performance.now()){
  if(this.phase!==phase){
   this.learn(now);if(phase==='view')this.maximum=0;
   this.phase=phase;this.started=now;this.initial=done;this.lastTotal=total;
  }
  this.lastTotal=total;this.lastDone=done;
  const elapsed=(now-this.started)/1000,completed=done-this.initial;
  const rate=elapsed>=1&&completed>0?elapsed/completed:this.rates[phase];
  const raw=phase==='view'||!total?null:100*done/total;
  if(raw!==null)this.maximum=Math.max(this.maximum,Math.min(100,raw));
  const remaining=phase!=='view'&&total>0&&done>=total?0:phase==='view'||!total||rate===undefined?null:Math.max(0,(total-done)*rate);
  return{percent:raw===null?null:Math.round(this.maximum),remaining,elapsed};
 }
}
export function remainingTime(seconds:number|null){
 if(seconds===null)return 'Estimating remaining time…';
 if(seconds<2)return 'Almost ready';
 if(seconds<60)return `About ${Math.ceil(seconds)} s remaining`;
 return `About ${Math.ceil(seconds/60)} min remaining`;
}
