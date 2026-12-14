// SPDX-License-Identifier: GPL-3.0-or-later
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {startWorker} from './client.mjs';
import {saveResult} from './result-file.mjs';
import {openSource,fileStoreFactory} from './storage.mjs';

const fixture=`
const send=value=>{const b=Buffer.from(JSON.stringify(value)),h=Buffer.alloc(4);h.writeUInt32LE(b.length);process.stdout.write(h);process.stdout.write(b);};
const mode=process.argv[1];
if(mode==='crash')process.exit(17);
if(mode==='hang'){setInterval(()=>{},1000);}
else if(mode==='bad-header'){process.stdout.write(Buffer.from([255,255,255,255]));setInterval(()=>{},1000);}
else if(mode==='blocked-input'){send({ready:true});setInterval(()=>{},1000);}
else {
send({ready:true});let buffer=Buffer.alloc(0);
process.stdin.on('data',chunk=>{buffer=Buffer.concat([buffer,chunk]);if(buffer.length<12||buffer.length<12+buffer.readUInt32LE()*4)return;
  if(mode==='request-crash')process.exit(18);
  if(mode==='request-hang')return;
  const frames=buffer.readUInt32LE(8)-buffer.readUInt32LE(4),bytes=360*frames*4;buffer=Buffer.alloc(0);
  send({frames,bytes:mode==='shape'?bytes+4:bytes,hcqtMs:1,cnnMs:2,peakWorkingSetBytes:null});
  const output=Buffer.alloc(bytes);if(mode==='nan')output.writeFloatLE(NaN);process.stdout.write(output);
});
process.stdin.on('end',()=>process.exit(0));
}
`;
const window={start:0,end:1,left:0,pcm:new Float32Array(256)};
const spawnFixture=(mode,options)=>startWorker(process.execPath,['-e',fixture,mode],options);
test('worker preserves framing across repeated requests and exits normally',async()=>{
  const worker=await spawnFixture('valid');
  try{for(let n=0;n<2;n++){const result=await worker.infer(window);assert.equal(result.saliences.length,360);assert.equal(result.saliences[359],0);}}
  finally{await worker.close();}
});
for(const mode of ['crash','bad-header','hang'])test(`rejects worker startup ${mode}`,{timeout:10000},async()=>{
  await assert.rejects(spawnFixture(mode,{startupTimeoutMs:200}));
});
for(const mode of ['request-crash','shape','nan'])test(`rejects worker response ${mode}`,{timeout:10000},async()=>{
  const worker=await spawnFixture(mode);
  await assert.rejects(worker.infer(window));await worker.close(true);
});
test('cancellation interrupts a pending worker response',{timeout:10000},async()=>{
  const controller=new AbortController(),worker=await spawnFixture('request-hang');
  const result=worker.infer(window,controller.signal);
  setTimeout(()=>controller.abort(Error('cancel test')),100);
  await assert.rejects(result);await worker.close(true);
});
test('cancellation interrupts worker startup',{timeout:10000},async()=>{
  const controller=new AbortController();
  const result=spawnFixture('hang',{signal:controller.signal});
  setTimeout(()=>controller.abort(Error('cancel test')),100);
  await assert.rejects(result);
});
test('cancellation interrupts backpressure when the worker stops reading',{timeout:10000},async()=>{
  const controller=new AbortController(),worker=await spawnFixture('blocked-input');
  let deadline;
  try{
    const result=worker.infer({...window,pcm:new Float32Array(22050*60)},controller.signal);
    setTimeout(()=>controller.abort(Error('cancel blocked write')),100);
    const outcome=await Promise.race([result.then(()=> 'success',()=> 'rejected'),new Promise(resolve=>{deadline=setTimeout(()=>resolve('stalled'),2000);})]);
    assert.equal(outcome,'rejected');
  }finally{clearTimeout(deadline);await worker.close(true);}
});
test('invalid/cancelled results preserve an existing file; valid results replace it',()=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'pc-result-'));
  try{
    const file=path.join(dir,'result.json');fs.writeFileSync(file,'previous');
    const parse=value=>value.valid===true;
    assert.throws(()=>saveResult(file,{valid:false},parse));
    assert.throws(()=>saveResult(file,{valid:true},parse,{byteLimit:1}));
    const controller=new AbortController();let calls=0;
    assert.throws(()=>saveResult(file,{valid:true},value=>{if(++calls===2)controller.abort();return parse(value);},{signal:controller.signal}));
    assert.equal(fs.readFileSync(file,'utf8'),'previous');assert.deepEqual(fs.readdirSync(dir),['result.json']);
    saveResult(file,{valid:true},parse);assert.deepEqual(JSON.parse(fs.readFileSync(file)),{valid:true});
  }finally{fs.rmSync(dir,{recursive:true,force:true});}
});
test('positional input and bounded path files stay isolated and are removed',async()=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'pc-storage-'));
  try{
    const file=path.join(dir,'audio');fs.writeFileSync(file,Buffer.from([1,2,3,4]));const source=openSource(file);
    try{assert.deepEqual([...source.read(2,2)],[3,4]);assert.deepEqual([...source.read(0,2)],[1,2]);assert.throws(()=>source.read(3,2));}finally{source.close();}
    const owned=await fileStoreFactory(dir)({states:2,maxFrames:2,blockFrames:1});
    owned.store.append(new Uint8Array([0,0,1,0]),0);owned.store.append(new Uint8Array([0,0,0,0]),1);owned.store.seal(2);
    assert.equal((await owned.store.trace(0))[0].state,0);
    await owned.cleanup();assert.deepEqual(fs.readdirSync(dir),['audio']);
  }finally{fs.rmSync(dir,{recursive:true,force:true});}
});
