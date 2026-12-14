// SPDX-License-Identifier: GPL-3.0-or-later
import fs from 'node:fs';
import path from 'node:path';
import {execFileSync} from 'node:child_process';
import ts from 'typescript';
import {root,buildDirectory,fingerprintSources,fingerprintArtifacts,javascriptRuntime} from './identity.mjs';

execFileSync(process.execPath,[path.join(root,'tools/device-analysis/build.mjs'),'--verify'],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(root,'tools/device-analysis/build.mjs'),'--native-hcqt'],{stdio:'inherit'});
fs.mkdirSync(buildDirectory,{recursive:true});
for(const name of ['compact-analysis','musical-analysis']){
  const input=fs.readFileSync(path.join(root,'packages/installation/src',name+'.ts'),'utf8');
  const output=ts.transpileModule(input,{compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022}}).outputText
    .replaceAll('"./compact-analysis"','"./compact-analysis.mjs"');
  fs.writeFileSync(path.join(buildDirectory,name+'.mjs'),output);
}
fs.writeFileSync(path.join(buildDirectory,'identity.json'),JSON.stringify({schemaVersion:1,sources:fingerprintSources(),artifacts:fingerprintArtifacts(),javascriptRuntime:javascriptRuntime(),typescript:ts.version},null,2)+'\n');
console.log('Built local PC analysis runtime and the product result validator');
