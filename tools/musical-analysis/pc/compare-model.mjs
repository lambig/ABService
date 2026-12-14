// SPDX-License-Identifier: GPL-3.0-or-later
// Deterministic accompanied synthetic notes; no recorded audio or private fixture.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {startWorker} from './client.mjs';
import {root,buildDirectory,libraryName,verifyIdentity} from './identity.mjs';

verifyIdentity();
const python=process.argv[2];assert.ok(python,'Pass the pinned Python executable');
// First four seconds of the repository's accompanied-melody diagnostic recipe.
// Kept independent of the diagnostic module's generated experimental kernel.
const pcm=new Float32Array(22050*4),notes=[72,74,76,79,77,76,74,-1];
const hz=midi=>440*2**((midi-69)/12),envelope=(t,length)=>Math.min(1,t/.025,(length-t)/.025);
for(let i=0;i<pcm.length;i++){
  const t=i/22050,note=notes[Math.floor(t/.5)];
  for(const chord of [48,52,55])for(let h=1;h<=4;h++)pcm[i]+=.045/h*Math.sin(2*Math.PI*hz(chord)*h*t)*envelope(t,4);
  if(note>=0)for(let h=1;h<=5;h++)pcm[i]+=.2/h*Math.sin(2*Math.PI*hz(note)*h*t)*envelope(t%.5,.5);
}
const frames=Math.floor(pcm.length/256)+1;
const load=async name=>(await WebAssembly.instantiate(fs.readFileSync(path.join(root,'packages/offline-player/analysis',name+'.wasm')))).instance.exports;
const hcqt=await load('hcqt'),cnn=await load('melody');
const pointer=hcqt.initialize(pcm.length);new Float32Array(hcqt.memory.buffer,pointer,pcm.length).set(pcm);
const projected=hcqt.infer();
const feature=new Float32Array(hcqt.memory.buffer,projected,360*frames*6);
const reference=new Float32Array(360*frames);
for(let first=0;first<frames;first+=32){
  const end=Math.min(frames,first+32),left=Math.max(0,first-7),right=Math.min(frames,end+7),count=right-left;
  const input=cnn.initialize(count),tensor=new Float32Array(cnn.memory.buffer,input,360*count*6);
  for(let bin=0;bin<360;bin++)tensor.set(feature.subarray((bin*frames+left)*6,(bin*frames+right)*6),bin*count*6);
  const output=cnn.infer();
  const values=new Float32Array(cnn.memory.buffer,output,360*count);
  for(let bin=0;bin<360;bin++)reference.set(values.subarray(bin*count+first-left,bin*count+end-left),bin*frames+first);
  cnn.dispose();
}
hcqt.dispose();
const controller=new AbortController(),timer=setTimeout(()=>controller.abort(Error('Model comparison timed out')),120000);
let worker;
try{
  worker=await startWorker(python,[path.join(root,'tools/musical-analysis/pc/worker.py'),'--library',path.join(buildDirectory,libraryName),'--weights',path.join(root,'tools/device-analysis/melody/weights.f32')],
    {signal:controller.signal,env:{...process.env,PYTHONDONTWRITEBYTECODE:'1'}});
  const {saliences}=await worker.infer({pcm,left:0,start:0,end:frames});
  let maxAbsolute=0,argmaxDifferences=0,voiced=0;
  for(let i=0;i<reference.length;i++)maxAbsolute=Math.max(maxAbsolute,Math.abs(reference[i]-saliences[i]));
  for(let t=0;t<frames;t++){
    let a=0,b=0;
    for(let bin=1;bin<360;bin++){if(reference[bin*frames+t]>reference[a*frames+t])a=bin;if(saliences[bin*frames+t]>saliences[b*frames+t])b=bin;}
    argmaxDifferences+=a!==b;voiced+=reference[a*frames+t]>=.35;
  }
  assert.ok(voiced>frames/2,'Fixture must exercise detected notes');
  assert.ok(maxAbsolute<0.0001);assert.equal(argmaxDifferences,0);
  console.log(JSON.stringify({input:'generated harmonic notes with three-tone accompaniment',frames,voiced,maxAbsolute,argmaxDifferences,runtime:worker.ready}));
  await worker.close();worker=undefined;
}finally{clearTimeout(timer);await worker?.close(true);}
