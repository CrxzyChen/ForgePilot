import net from 'node:net';
const frame=v=>{const b=Buffer.from(JSON.stringify(v)),h=Buffer.alloc(4);h.writeUInt32BE(b.length);return Buffer.concat([h,b]);};
export async function faultProxy(targetPort){
 const sockets=new Set(),events=[];let connection=0,oldSnapshot;
 const modes=['duplicate','loss','reorder','old-epoch','oversized','malformed','wrong-role','clean'];
 const server=net.createServer(client=>{
  const index=connection++,mode=modes[Math.min(index,modes.length-1)];events.push({event:'connection',index,mode});
  const upstream=net.connect({host:'127.0.0.1',port:targetPort});sockets.add(client);sockets.add(upstream);
  for(const s of [client,upstream]){s.on('error',()=>{});s.on('close',()=>{sockets.delete(s);client.destroy();upstream.destroy();});}
  client.pipe(upstream);let buffer=Buffer.alloc(0),snapshots=0,held,acted=false;
  upstream.on('data',chunk=>{
   buffer=Buffer.concat([buffer,chunk]);if(buffer.length>65536){client.destroy();upstream.destroy();return;}
   while(buffer.length>=4){const n=buffer.readUInt32BE();if(n>16384){client.destroy();return;}if(buffer.length<n+4)break;
    const raw=buffer.subarray(0,n+4);buffer=buffer.subarray(n+4);const value=JSON.parse(raw.subarray(4));
    if(value.kind==='welcome'){
     client.write(raw);
     if(['old-epoch','oversized','malformed','wrong-role'].includes(mode)&&!acted){acted=true;events.push({event:'fault',mode,index});
      if(mode==='old-epoch'){if(!oldSnapshot)throw Error('no old epoch snapshot');client.write(oldSnapshot);}
      if(mode==='oversized'){const header=Buffer.alloc(4);header.writeUInt32BE(0x1000000);client.write(header);}
      if(mode==='malformed')client.write(frame({kind:'unknown',extra:true}));
      if(mode==='wrong-role')upstream.write(frame({kind:'snapshot',epoch:value.epoch,sequence:1,tick:0,values:{'state:x':900,'state:accepted':900}}));
     }
     continue;
    }
    if(value.kind==='snapshot'){
     snapshots++;oldSnapshot??=Buffer.from(raw);
     if(!acted&&mode==='duplicate'){acted=true;events.push({event:'fault',mode,index});client.write(raw);client.write(raw);continue;}
     if(!acted&&mode==='loss'){acted=true;events.push({event:'fault',mode,index});continue;}
     if(mode==='reorder'&&snapshots===1){held=Buffer.from(raw);continue;}
     if(mode==='reorder'&&snapshots===2){events.push({event:'fault',mode,index});client.write(raw);client.write(held);continue;}
    }
    client.write(raw);
   }
  });
 });
 await new Promise((a,r)=>{server.once('error',r);server.listen(0,'127.0.0.1',a)});
 return {port:server.address().port,events,async close(){for(const s of sockets)s.destroy();await new Promise(r=>server.close(r));}};
}
