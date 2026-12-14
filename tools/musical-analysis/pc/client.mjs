// SPDX-License-Identifier: GPL-3.0-or-later
import {spawn} from 'node:child_process';

/** One persistent, bounded binary worker; a failed/cancelled child cannot yield a result. */
export async function startWorker(executable, args, {signal, startupTimeoutMs=120000, env=process.env}={}) {
  signal?.throwIfAborted();
  const child=spawn(executable,args,{stdio:['pipe','pipe','pipe'],windowsHide:true,env});
  let stderr='',failure,busy=false,closed=false,didExit=false;
  child.stderr.on('data',bytes=>{stderr=(stderr+bytes.toString('utf8')).slice(-16384);});
  const exited=new Promise(resolve=>{
    child.once('error',error=>{didExit=true;failure=error;resolve({code:null,error});});
    child.once('exit',(code,terminationSignal)=>{didExit=true;resolve({code,signal:terminationSignal});});
  });
  child.stdin.on('error',error=>{failure=error;});
  function terminate() {
    if(didExit)return;
    child.stdin.destroy();
    if(process.platform==='win32'&&child.pid) {
      const killer=spawn('taskkill.exe',['/PID',String(child.pid),'/T','/F'],{windowsHide:true,stdio:'ignore'});
      killer.once('error',()=>child.kill());
      killer.once('exit',code=>{if(code!==0&&!didExit)child.kill();});
    } else child.kill();
  }
  const abort=()=>{failure=signal.reason??Error('Analysis cancelled');terminate();};
  signal?.addEventListener('abort',abort,{once:true});
  const iterator=child.stdout[Symbol.asyncIterator]();let remaining=Buffer.alloc(0);
  const check=()=>{signal?.throwIfAborted();if(failure)throw failure;};
  async function read(count) {
    check();
    const output=Buffer.allocUnsafe(count);let offset=0;
    while(offset<count) {
      check();
      if(!remaining.length) {
        const value=await iterator.next();
        if(value.done)throw failure??Error(`Analysis worker ended before its response: ${stderr}`);
        remaining=value.value;
      }
      const used=Math.min(count-offset,remaining.length);
      remaining.copy(output,offset,0,used);remaining=remaining.subarray(used);offset+=used;
    }
    check();return output;
  }
  async function metadata() {
    const count=(await read(4)).readUInt32LE();
    if(count<2||count>65536)throw Error('Invalid analysis worker header');
    return JSON.parse((await read(count)).toString('utf8'));
  }
  let startupTimer=setTimeout(()=>{failure=Error('Analysis worker startup timed out');terminate();},startupTimeoutMs);
  async function close(force=false) {
    if(closed)return;closed=true;
    clearTimeout(startupTimer);
    signal?.removeEventListener('abort',abort);
    if(force)terminate();else child.stdin.end();
    const timer=setTimeout(terminate,5000);
    try {
      const result=await exited;
      if(!force&&result.code!==0)throw failure??Error(`Analysis worker exit ${result.code}: ${stderr}`);
    } finally {clearTimeout(timer);}
  }
  try {
    const ready=await metadata();clearTimeout(startupTimer);startupTimer=undefined;
    if(ready.ready!==true)throw Error('Analysis worker did not become ready');
    return {ready,pid:child.pid,close,
      async infer(window, requestSignal=signal) {
        check();if(closed||busy)throw Error('Analysis worker is unavailable');
        requestSignal?.throwIfAborted();
        const start=window.start-window.left,end=window.end-window.left;
        if(!(window.pcm instanceof Float32Array)||window.pcm.length<1||window.pcm.length>22050*60||
          !Number.isSafeInteger(start)||!Number.isSafeInteger(end)||start<0||end<=start||end>Math.floor(window.pcm.length/256)+1)throw Error('Invalid analysis window');
        busy=true;
        const cancelRequest=()=>{failure=requestSignal.reason??Error('Analysis cancelled');terminate();};
        requestSignal?.addEventListener('abort',cancelRequest,{once:true});
        try {
          const header=Buffer.alloc(12);header.writeUInt32LE(window.pcm.length);header.writeUInt32LE(start,4);header.writeUInt32LE(end,8);
          child.stdin.write(header);
          await new Promise((resolve,reject)=>child.stdin.write(Buffer.from(window.pcm.buffer,window.pcm.byteOffset,window.pcm.byteLength),error=>error?reject(error):resolve()));
          const info=await metadata();
          if(info.frames!==end-start||info.bytes!==360*(end-start)*4)throw Error('Invalid analysis worker output shape');
          const bytes=await read(info.bytes);
          const saliences=new Float32Array(bytes.buffer,bytes.byteOffset,bytes.length/4);
          if(saliences.some(value=>!Number.isFinite(value)||value<0||value>1))throw Error('Invalid analysis worker salience');
          return {...info,saliences};
        } catch(error) {await close(true);throw error;}
        finally {busy=false;requestSignal?.removeEventListener('abort',cancelRequest);}
      },
    };
  } catch(error) {await close(true);throw error;}
}
