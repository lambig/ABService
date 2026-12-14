// SPDX-License-Identifier: GPL-3.0-or-later
// A reproducible synthetic comparison; real input evidence stays outside this repository.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {analyzeSource} from '../../../packages/offline-player/analysis/pipeline.mjs';
import {root} from './identity.mjs';
import {openSource,fileStoreFactory} from './storage.mjs';

const python=process.argv[2];assert.ok(python,'Pass the pinned Python executable');
const directory=fs.mkdtempSync(path.join(os.tmpdir(),'pc-compare-'));
const audio=path.join(root,'packages/player/public/fixtures/first.flac');
const output=path.join(directory,'analysis.json');
const fingerprint=()=>createHash('sha256').update(fs.readFileSync(audio)).digest('hex');
const inputSha256=fingerprint();
let source;
try{
  const before=performance.now();
  execFileSync(process.execPath,[path.join(root,'tools/musical-analysis/pc/analyze.mjs'),'--audio',audio,'--output',output,'--python',python],{stdio:'pipe',timeout:120000});
  const nativeMs=performance.now()-before,native=JSON.parse(fs.readFileSync(output));
  const modules=Object.fromEntries(['flac','soxr','hcqt','melody'].map(name=>[name,fs.readFileSync(path.join(root,'packages/offline-player/analysis',name+'.wasm'))]));
  modules.harmony=fs.readFileSync(path.join(root,'packages/offline-player/analysis/stream-harmony.wasm'));
  source=openSource(audio);
  const wasmBegan=performance.now(),controller=new AbortController();
  const timer=setTimeout(()=>controller.abort(Error('Comparison exceeded execution limit')),180000);
  let wasm;
  try{wasm=await analyzeSource(source,modules,{signal:controller.signal,progress:()=>{},engines:native.engines,analysisVersion:native.analysisVersion,storeFactory:fileStoreFactory(directory)});}
  finally{clearTimeout(timer);}
  const wasmMs=performance.now()-wasmBegan;
  assert.equal(native.audioSha256,inputSha256);assert.equal(fingerprint(),inputSha256);
  assert.equal(native.durationSeconds,wasm.durationSeconds);assert.equal(native.harmony,wasm.harmony);
  const a=Buffer.from(wasm.melody,'base64'),b=Buffer.from(native.melody,'base64');assert.equal(a.length,b.length);
  let maxSalienceDifference=0,pitchDifferences=0;
  for(let i=0;i<a.length;i+=6){pitchDifferences+=a.readUInt16LE(i)!==b.readUInt16LE(i);maxSalienceDifference=Math.max(maxSalienceDifference,Math.abs(a.readFloatLE(i+2)-b.readFloatLE(i+2)));}
  assert.equal(pitchDifferences,0);assert.ok(maxSalienceDifference<0.00002);
  console.log(JSON.stringify({input:'repository synthetic first.flac',inputSha256,durationSeconds:native.durationSeconds,frames:a.length/6,pitchDifferences,maxSalienceDifference,harmonyExact:true,nativeMs,wasmMs}));
}finally{source?.close();fs.rmSync(directory,{recursive:true,force:true});}
