import fs from 'node:fs';
const [bafuPath,zhPath,output='public/data/historical-references.json']=process.argv.slice(2);
if(!bafuPath||!zhPath)throw Error('Usage: node scripts/build-station-references.mjs BAFU.json ZH.json [output.json]');
const bafu=JSON.parse(fs.readFileSync(bafuPath)),zh=JSON.parse(fs.readFileSync(zhPath)),stations={};
for(const [key,r]of Object.entries(bafu.stations))stations[key]={...r,source:'BAFU',sampleYears:null};
for(const [key,r]of Object.entries(zh.stations))stations[key]={key,name:r.name,source:'ZH',periodStart:r.referenceStart,periodEnd:r.referenceEnd,sampleYears:r.referenceYears,spanYears:r.referenceEnd-r.referenceStart+1,monthlyMeans:r.referenceMonthlyMeans,annualMean:r.referenceMean,method:'published_yearbook_period_monthly_means',sourceUrl:r.sourceUrl,archiveNotes:r.archiveNotes??null,notes:'Publizierte kantonale Jahrbuchdaten. Publiziertes Perioden-Monatsmittel; kein Tagesperzentil. Bei kurzen Reihen ist der Vergleich weniger robust.'};
for(const [key,r]of Object.entries(stations)){
 if(r.key!==key||r.monthlyMeans.length!==12||r.monthlyMeans.some(v=>v!==null&&(!Number.isFinite(v)||v<0))||r.periodEnd<r.periodStart)throw Error('Invalid reference '+key);
}
fs.writeFileSync(output,JSON.stringify({meta:{generatedAt:new Date().toISOString(),method:'Q24h / published long-term mean for the matching calendar month; own relative intervals, not official BAFU percentiles.',sources:[bafu.meta, {source:zh.source,archiveUrl:zh.archiveUrl,method:zh.method}],counts:{BAFU:Object.keys(bafu.stations).length,ZH:Object.keys(zh.stations).length}},stations}));
console.log({references:Object.keys(stations).length});
