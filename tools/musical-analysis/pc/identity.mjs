// SPDX-License-Identifier: GPL-3.0-or-later
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import path from 'node:path';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url);
export const root=fileURLToPath(new URL('../../../',import.meta.url));
export const buildDirectory=fileURLToPath(new URL('./build/',import.meta.url));
export const libraryName=process.platform==='win32'?'hcqt_port.dll':process.platform==='darwin'?'libhcqt_port.dylib':'libhcqt_port.so';
export const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
export const sourceFiles=[
  'package-lock.json',
  'tools/musical-analysis/pc/build.mjs','tools/device-analysis/build.mjs',
  'tools/musical-analysis/pc/analyze.mjs','tools/musical-analysis/pc/client.mjs',
  'tools/musical-analysis/pc/storage.mjs','tools/musical-analysis/pc/identity.mjs',
  'tools/musical-analysis/pc/result-file.mjs',
  'tools/musical-analysis/pc/worker.py','tools/musical-analysis/pc/requirements.txt',
  'tools/device-analysis/hcqt/src/lib.rs','tools/device-analysis/hcqt/Cargo.toml',
  'tools/device-analysis/hcqt/kernels.bin','tools/device-analysis/melody/weights.f32',
  'packages/installation/src/musical-analysis.ts','packages/installation/src/compact-analysis.ts',
  ...['pipeline.mjs','input.mjs','stream-loader.mjs','path-store.mjs','compact.mjs','flac.wasm','soxr.wasm','stream-harmony.wasm']
    .map(name=>'packages/offline-player/analysis/'+name),
];
export function fingerprintSources(){return Object.fromEntries(sourceFiles.map(file=>[file,hash(readFileSync(path.join(root,file)))]));}
export function fingerprintArtifacts(){return Object.fromEntries([libraryName,'musical-analysis.mjs','compact-analysis.mjs'].map(file=>[file,hash(readFileSync(path.join(buildDirectory,file)))]));}
export function javascriptRuntime(){return {node:process.version,zod:JSON.parse(readFileSync(require.resolve('zod/package.json'),'utf8')).version};}
export function verifyIdentity(){
  const identity=JSON.parse(readFileSync(path.join(buildDirectory,'identity.json'),'utf8'));
  if(identity.schemaVersion!==1||JSON.stringify(identity.sources)!==JSON.stringify(fingerprintSources())||
    JSON.stringify(identity.artifacts)!==JSON.stringify(fingerprintArtifacts())||JSON.stringify(identity.javascriptRuntime)!==JSON.stringify(javascriptRuntime()))throw Error('PC analysis runtime changed; rebuild before analysis');
  return identity;
}
