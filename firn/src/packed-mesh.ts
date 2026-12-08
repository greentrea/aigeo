/** Lossless IEEE754/UInt32 array transport. Source precision and nulls are preserved. */
export function parseDataBytes(input:Uint8Array):any {
 const magic='ICEPK01\n';
 if(!magic.split('').every((c,i)=>input[i]===c.charCodeAt(0)))return JSON.parse(new TextDecoder().decode(input));
 const view=new DataView(input.buffer,input.byteOffset,input.byteLength),headerSize=view.getUint32(8,true);
 const header=JSON.parse(new TextDecoder().decode(input.subarray(12,12+headerSize))),start=12+headerSize;
 if(header.version!==1)throw Error('Unsupported ice-body encoding');
 const arrays=header.arrays.map((a:any)=>{
  const width=a.type==='u32'?4:8;if(!Number.isSafeInteger(a.length)||a.length<0||a.bytes!==a.length*width||start+a.offset+a.bytes>input.byteLength)throw Error('Invalid ice-body array bounds');
  const raw=new Uint8Array(a.bytes),source=input.subarray(start+a.offset,start+a.offset+a.bytes);
  for(let byte=0;byte<width;byte++)for(let i=0;i<a.length;i++)raw[i*width+byte]=source[byte*a.length+i];
  const dv=new DataView(raw.buffer),values=new Array(a.length);
  for(let i=0;i<a.length;i++){const n=a.type==='u32'?dv.getUint32(i*width,true):dv.getFloat64(i*width,true);values[i]=Number.isNaN(n)?null:n;}
  return values;
 });
 const restore=(v:any):any=>{if(v&&typeof v==='object'){if(Object.hasOwn(v,'$pairedXYZ')){const [x,y,top,bed]=v.$pairedXYZ.map(restore),n=x.length,out=new Array(n*6);if(y.length!==n||top.length!==n||bed.length!==n)throw Error('Invalid paired surface/bed positions');for(let i=0;i<n;i++){out[i*3]=out[(n+i)*3]=x[i];out[i*3+1]=out[(n+i)*3+1]=y[i];out[i*3+2]=top[i];out[(n+i)*3+2]=bed[i];}return out;}if(Object.hasOwn(v,'$packedRows')){const columns=v.$packedRows.map(restore);return Array.from({length:columns[0]?.length||0},(_,i)=>columns.map((c:any[])=>c[i]));}if(Object.hasOwn(v,'$packedArray')){if(!arrays[v.$packedArray])throw Error('Invalid ice-body array reference');return arrays[v.$packedArray];}if(Array.isArray(v))return v.map(restore);for(const key of Object.keys(v))v[key]=restore(v[key]);}return v;};
 return restore(header.tree);
}
