// SPDX-License-Identifier: GPL-3.0-or-later
import fs from 'node:fs';
import path from 'node:path';
import {randomUUID} from 'node:crypto';
import {PathStore} from '../../../packages/offline-player/analysis/path-store.mjs';

/** Explicit positional reads keep independent harmony/melody decoders isolated. */
export function openSource(file) {
  const fd=fs.openSync(file,'r');const size=fs.fstatSync(fd).size;
  return {size,
    read(offset,count) {
      if(!Number.isSafeInteger(offset)||!Number.isSafeInteger(count)||offset<0||count<0||count>65536||offset+count>size)throw Error('Invalid source read');
      const bytes=Buffer.allocUnsafe(count);
      if(fs.readSync(fd,bytes,0,count,offset)!==count)throw Error('Short source read');
      return bytes;
    },
    close(){fs.closeSync(fd);},
  };
}

/** Reuse the product's bounded backpointer format in a private scratch directory. */
export function fileStoreFactory(directory) {
  fs.mkdirSync(directory,{recursive:true});
  return async options=>{
    options.signal?.throwIfAborted();
    const stat=fs.statfsSync(directory),required=options.states*options.maxFrames*2;
    if(stat.bavail*stat.bsize<required)throw Error('Insufficient path storage');
    const file=path.join(directory,`harmony-${randomUUID()}.tmp`);
    const fd=fs.openSync(file,'wx+');let closed=false;
    const handle={truncate:n=>fs.ftruncateSync(fd,n),
      write:(data,{at})=>fs.writeSync(fd,data,0,data.length,at),
      read:(data,{at})=>fs.readSync(fd,data,0,data.length,at),
      flush:()=>fs.fsyncSync(fd),close:()=>{if(!closed){closed=true;fs.closeSync(fd);}},
    };
    try {
      const store=new PathStore(handle,options);
      return {store,async cleanup(){store.close();fs.unlinkSync(file);}};
    } catch(error) {handle.close();fs.unlinkSync(file);throw error;}
  };
}
