import type {HistoryFrame} from './history-playback';
/** Model years only: no interpolated years or invented imagery dates. */
export function predictionFrames(years:number[],from=-Infinity,to=Infinity):HistoryFrame[]{
 return [...new Set(years)].filter(year=>Number.isInteger(year)&&year>=2020&&year<=2100&&year>=from&&year<=to).sort((a,b)=>a-b).map(year=>({year,recordYear:null,imagery:null,outline:null,imageryBeforeArchive:false}));
}
