// SPDX-License-Identifier: GPL-3.0-or-later
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {parseArgs} from 'node:util';
import {pathToFileURL} from 'node:url';
import {createHash,randomUUID} from 'node:crypto';
import {analyzeSource} from '../../../packages/offline-player/analysis/pipeline.mjs';
import {startWorker} from './client.mjs';
import {fileStoreFactory,openSource} from './storage.mjs';
import {saveResult} from './result-file.mjs';
import {root,buildDirectory,libraryName,hash,sourceFiles,verifyIdentity} from './identity.mjs';

const {values}=parseArgs({options:{audio:{type:'string'},output:{type:'string'},python:{type:'string'},
  'timeout-seconds':{type:'string',default:'3600'},threads:{type:'string',default:String(Math.min(12,os.availableParallelism()))},
  status:{type:'boolean',default:false},help:{type:'boolean',default:false}}});
const usage='node tools/musical-analysis/pc/analyze.mjs --audio input.flac --output analysis.json --python <python> [--timeout-seconds 3600] [--threads 1..12]\nStatus: --status --output analysis.json';
if(values.help){console.log(usage);process.exit(0);}
if(!values.output)throw Error(usage);
const output=path.resolve(values.output),statusPath=output+'.status.json',lockPath=output+'.lock';
if(values.status){
  const state=JSON.parse(fs.readFileSync(statusPath,'utf8'));
  let processVisibility='unknown';
  if(state.host===os.hostname()&&Number.isSafeInteger(state.pid)){
    try{process.kill(state.pid,0);processVisibility='visible';}catch(error){processVisibility=error.code==='ESRCH'?'not-visible':'unknown';}
  }
  console.log(JSON.stringify({...state,progressAgeMs:Date.now()-Date.parse(state.updatedAt),processVisibility,
    note:'Process visibility alone does not establish completion. Only a verified completed result is success.'},null,2));
  process.exit(0);
}
if(!values.audio||!values.python)throw Error(usage);
const timeoutSeconds=Number(values['timeout-seconds']),threads=Number(values.threads);
if(!Number.isFinite(timeoutSeconds)||timeoutSeconds<1||timeoutSeconds>28800||!Number.isInteger(threads)||threads<1||threads>12)throw Error('Invalid execution limit or CPU count');
const audio=fs.realpathSync(values.audio);
fs.mkdirSync(path.dirname(output),{recursive:true});
const identity=verifyIdentity();
const canonical=file=>{
  let value;try{value=fs.realpathSync(file);}catch(error){if(error.code!=='ENOENT')throw error;value=path.join(fs.realpathSync(path.dirname(file)),path.basename(file));}
  return process.platform==='win32'?value.toLowerCase():value;
};
const protectedPaths=new Set([audio,...sourceFiles.map(file=>path.join(root,file)),
  ...[libraryName,'identity.json','musical-analysis.mjs','compact-analysis.mjs'].map(file=>path.join(buildDirectory,file))].map(canonical));
for(const file of [output,statusPath,lockPath])if(protectedPaths.has(canonical(file)))throw Error('Output/state paths must not replace audio or runtime files');
const lock=fs.openSync(lockPath,'wx');
const began=performance.now(),startedAt=new Date().toISOString(),controller=new AbortController();
const abort=()=>controller.abort(Error('Analysis cancelled'));
process.once('SIGINT',abort);process.once('SIGTERM',abort);
const timer=setTimeout(()=>controller.abort(Error('Analysis execution limit exceeded')),timeoutSeconds*1000);
let state={kind:'abservice-pc-analysis',status:'starting',host:os.hostname(),pid:process.pid,startedAt,timeoutSeconds,progress:{}},worker,source,scratch,lastLog=0;
function saveState(patch){
  state={...state,...patch,updatedAt:new Date().toISOString(),elapsedMs:performance.now()-began};
  const temporary=statusPath+'.'+randomUUID()+'.tmp';
  try{fs.writeFileSync(temporary,JSON.stringify(state,null,2),{flag:'wx'});fs.renameSync(temporary,statusPath);}
  finally{try{fs.unlinkSync(temporary);}catch(error){if(error.code!=='ENOENT')throw error;}}
}
async function fileHash(file){const h=createHash('sha256');for await(const bytes of fs.createReadStream(file)){controller.signal.throwIfAborted();h.update(bytes);}return h.digest('hex');}
try {
  fs.writeFileSync(lock,JSON.stringify({pid:process.pid,host:os.hostname(),startedAt}));
  saveState({});
  const audioSha256=await fileHash(audio);
  scratch=fs.mkdtempSync(path.join(path.dirname(output),'.analysis-scratch-'));
  const kerasHome=path.join(scratch,'keras');
  worker=await startWorker(values.python,[path.join(root,'tools/musical-analysis/pc/worker.py'),
    '--library',path.join(buildDirectory,libraryName),'--weights',path.join(root,'tools/device-analysis/melody/weights.f32'),'--threads',String(threads)],
    {signal:controller.signal,env:{...process.env,PYTHONDONTWRITEBYTECODE:'1',KERAS_HOME:kerasHome}});
  const modules=Object.fromEntries(await Promise.all([['flac','flac.wasm'],['soxr','soxr.wasm'],['harmony','stream-harmony.wasm']]
    .map(async([name,file])=>[name,await fsp.readFile(path.join(root,'packages/offline-player/analysis',file))])));
  const engines={harmony:hash(JSON.stringify({module:hash(modules.harmony),pipeline:identity.sources})),
    melody:hash(JSON.stringify({identity,runtime:worker.ready,oneDnn:false}))};
  const analysisVersion=hash(JSON.stringify(engines));
  source=openSource(audio);
  saveState({status:'analyzing',workerPid:worker.pid,audioSha256,analysisVersion,runtime:worker.ready});
  const result=await analyzeSource(source,modules,{signal:controller.signal,engines,analysisVersion,parallel:true,
    storeFactory:fileStoreFactory(scratch),
    inferWindow:async(window,signal)=>{
      const result=await worker.infer(window,signal);
      state.metrics={windows:(state.metrics?.windows??0)+1,hcqtMs:(state.metrics?.hcqtMs??0)+result.hcqtMs,
        cnnMs:(state.metrics?.cnnMs??0)+result.cnnMs,workerCpuSeconds:result.cpuSeconds,peakWorkerBytes:result.peakWorkingSetBytes===null
          ? state.metrics?.peakWorkerBytes??null : Math.max(state.metrics?.peakWorkerBytes??0,result.peakWorkingSetBytes)};
      return result;
    },
    progress:progress=>{
      saveState({progress:{...state.progress,[progress.phase]:progress}});
      if(performance.now()-lastLog>=15000){lastLog=performance.now();console.log(JSON.stringify({status:state.status,progress:state.progress,elapsedMs:state.elapsedMs}));}
    },
  });
  await worker.close();worker=undefined;
  saveState({status:'validating'});
  if(await fileHash(audio)!==audioSha256)throw Error('Audio changed during analysis');
  if(JSON.stringify(verifyIdentity())!==JSON.stringify(identity))throw Error('Runtime changed during analysis');
  const {parseMusicalAnalysis}=await import(pathToFileURL(path.join(buildDirectory,'musical-analysis.mjs')));
  const value={...result,audioSha256};
  const saved=saveResult(output,value,parseMusicalAnalysis,{signal:controller.signal});
  const elapsedMs=performance.now()-began;
  saveState({status:'complete',durationSeconds:result.durationSeconds,ratio:elapsedMs/(result.durationSeconds*1000),
    outputSha256:await fileHash(output),outputBytes:saved.bytes,nodeResourceUsage:process.resourceUsage()});
  console.log(JSON.stringify(state));
} catch(error) {
  try{saveState({status:controller.signal.aborted?'cancelled':'failed',error:error.message});}
  catch(stateError){console.error('Could not save failure status:',stateError.message);}
  console.error(error.message);process.exitCode=1;
} finally {
  clearTimeout(timer);process.removeListener('SIGINT',abort);process.removeListener('SIGTERM',abort);
  const cleanup=[()=>worker?.close(true),()=>source?.close(),
    // Only the directory created by this invocation is removed.
    ()=>{if(scratch)fs.rmSync(scratch,{recursive:true,force:true});},
    ()=>fs.closeSync(lock),()=>fs.unlinkSync(lockPath)];
  for(const action of cleanup)try{await action();}catch(error){console.error('Cleanup failed:',error.message);process.exitCode=1;}
}
