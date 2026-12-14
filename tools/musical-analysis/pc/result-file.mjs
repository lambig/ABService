// SPDX-License-Identifier: GPL-3.0-or-later
import fs from 'node:fs';
import {randomUUID} from 'node:crypto';

/** Validate and read back a private temporary file before replacing the previous result. */
export function saveResult(file,value,parse,{byteLimit=16*1024*1024,signal}={}) {
  signal?.throwIfAborted();
  if(!parse(value))throw Error('Product rejected the analysis result');
  const text=JSON.stringify(value);
  if(Buffer.byteLength(text)>byteLimit)throw Error('Analysis exceeds the product byte limit');
  const temporary=file+'.'+randomUUID()+'.tmp';let fd;
  try {
    fd=fs.openSync(temporary,'wx');fs.writeFileSync(fd,text);fs.fsyncSync(fd);fs.closeSync(fd);fd=undefined;
    if(!parse(JSON.parse(fs.readFileSync(temporary,'utf8'))))throw Error('Product rejected the saved analysis');
    signal?.throwIfAborted();fs.renameSync(temporary,file);
    if(!parse(JSON.parse(fs.readFileSync(file,'utf8'))))throw Error('Analysis readback failed');
    return {bytes:Buffer.byteLength(text)};
  } finally {
    if(fd!==undefined)fs.closeSync(fd);
    try{fs.unlinkSync(temporary);}catch(error){if(error.code!=='ENOENT')throw error;}
  }
}
