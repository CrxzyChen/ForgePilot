import {hasAsciiControl} from '../contracts/ascii-control.ts';
// Cold portable ZIP subset: stored UTF-8 regular files only. No shell commands,
// symlinks, descriptors, ZIP64 or arbitrary decompression. Existing Windows ZIP
// behavior remains in its original adapter.
import {crc32} from 'node:zlib';
import {lstatSync,readFileSync,readdirSync,writeFileSync,mkdirSync,chmodSync} from 'node:fs';
import {basename,dirname,join,relative,resolve} from 'node:path';
const limit=256*1024*1024;
function requireValue(ok:unknown):asserts ok {if(!ok)throw Error('PACKAGE_PORTABLE_ZIP_INVALID');}
function pathParts(name:string,root:string) {
  const parts=name.split('/');
  requireValue(parts.length>=2&&parts.length<=32&&parts[0]===root);
  requireValue(parts.every(p=>p!==''&&p!=='.'&&p!=='..'&&!/[\\:<>"|?*]/u.test(p)&&!hasAsciiControl(p)&&!/[. ]$/u.test(p)&&!/^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/iu.test(p)));
  return parts;
}
export function writePortablePackageZip(bundle:string,archive:string,executable:string) {
  requireValue(lstatSync(bundle).isDirectory()&&!lstatSync(bundle).isSymbolicLink());
  const root=basename(bundle),entries:{name:Buffer;bytes:Buffer;offset:number;mode:number;crc:number}[]=[],locals:Buffer[]=[];
  let offset=0,total=0;const seen=new Set<string>();
  const walk=(dir:string)=>{for(const entry of readdirSync(dir,{withFileTypes:true}).sort((a,b)=>a.name<b.name?-1:1)){
    const path=join(dir,entry.name),stat=lstatSync(path);requireValue(!stat.isSymbolicLink());
    const rel=relative(bundle,path).replaceAll('\\','/');pathParts(root+'/'+rel,root);const key=rel.normalize('NFC').toLowerCase();requireValue(!seen.has(key));seen.add(key);
    if(stat.isDirectory()){walk(path);continue;}
    requireValue(stat.isFile()&&stat.size<=limit&&entries.length<9999);total+=stat.size;requireValue(total<=limit);
    const bytes=readFileSync(path);requireValue(bytes.length===stat.size);
    const name=Buffer.from(root+'/'+rel,'utf8');requireValue(name.length<65536);
    const crc=crc32(bytes),header=Buffer.alloc(30);header.writeUInt32LE(0x04034b50);header.writeUInt16LE(20,4);header.writeUInt16LE(0x800,6);header.writeUInt16LE(0x21,12);header.writeUInt32LE(crc,14);header.writeUInt32LE(bytes.length,18);header.writeUInt32LE(bytes.length,22);header.writeUInt16LE(name.length,26);
    entries.push({name,bytes,offset,mode:rel===executable?0o100755:0o100644,crc});locals.push(header,name,bytes);offset+=30+name.length+bytes.length;
  }};walk(bundle);
  const directory:Buffer[]=[];let centralBytes=0;
  for(const e of entries){const h=Buffer.alloc(46);h.writeUInt32LE(0x02014b50);h.writeUInt16LE(0x314,4);h.writeUInt16LE(20,6);h.writeUInt16LE(0x800,8);h.writeUInt16LE(0x21,14);h.writeUInt32LE(e.crc,16);h.writeUInt32LE(e.bytes.length,20);h.writeUInt32LE(e.bytes.length,24);h.writeUInt16LE(e.name.length,28);h.writeUInt32LE((e.mode*65536)>>>0,38);h.writeUInt32LE(e.offset,42);directory.push(h,e.name);centralBytes+=46+e.name.length;}
  const end=Buffer.alloc(22);end.writeUInt32LE(0x06054b50);end.writeUInt16LE(entries.length,8);end.writeUInt16LE(entries.length,10);end.writeUInt32LE(centralBytes,12);end.writeUInt32LE(offset,16);requireValue(offset+centralBytes+22<=limit);
  writeFileSync(archive,Buffer.concat([...locals,...directory,end]),{flag:'wx'});
}
export function extractPortablePackageZip(bytes:Buffer,root:string,destination:string,executable:string) {
  requireValue(lstatSync(destination).isDirectory()&&!lstatSync(destination).isSymbolicLink()&&readdirSync(destination).length===0);
  requireValue(bytes.length>=22&&bytes.length<=limit);const end=bytes.length-22;
  requireValue(bytes.readUInt32LE(end)===0x06054b50&&bytes.readUInt16LE(end+4)===0&&bytes.readUInt16LE(end+6)===0&&bytes.readUInt16LE(end+20)===0);
  const count=bytes.readUInt16LE(end+10),central=bytes.readUInt32LE(end+16);requireValue(count<=9999&&count===bytes.readUInt16LE(end+8)&&central+bytes.readUInt32LE(end+12)===end);
  const seen=new Set<string>(),rows:{path:string;data:Buffer;mode:number}[]=[];let cursor=central,localEnd=0,total=0;
  for(let i=0;i<count;i++){
    requireValue(cursor+46<=end&&bytes.readUInt32LE(cursor)===0x02014b50);
    const flags=bytes.readUInt16LE(cursor+8),size=bytes.readUInt32LE(cursor+24),n=bytes.readUInt16LE(cursor+28),extra=bytes.readUInt16LE(cursor+30),comment=bytes.readUInt16LE(cursor+32),off=bytes.readUInt32LE(cursor+42),mode=bytes.readUInt32LE(cursor+38)>>>16;
    requireValue(flags===0x800&&bytes.readUInt16LE(cursor+10)===0&&bytes.readUInt32LE(cursor+20)===size&&extra===0&&comment===0&&bytes.readUInt16LE(cursor+34)===0&&cursor+46+n<=end);
    const nameBytes=bytes.subarray(cursor+46,cursor+46+n),name=new TextDecoder('utf-8',{fatal:true}).decode(nameBytes),parts=pathParts(name,root),key=name.normalize('NFC').toLowerCase();requireValue(!seen.has(key));seen.add(key);
    requireValue(off===localEnd&&off+30+n+size<=central&&bytes.readUInt32LE(off)===0x04034b50&&bytes.readUInt16LE(off+6)===flags&&bytes.readUInt16LE(off+8)===0&&bytes.readUInt32LE(off+14)===bytes.readUInt32LE(cursor+16)&&bytes.readUInt32LE(off+18)===size&&bytes.readUInt32LE(off+22)===size&&bytes.readUInt16LE(off+26)===n&&bytes.readUInt16LE(off+28)===0&&bytes.subarray(off+30,off+30+n).equals(nameBytes));
    requireValue(mode===(parts.slice(1).join('/')===executable?0o100755:0o100644));
    const data=bytes.subarray(off+30+n,off+30+n+size);total+=size;requireValue(total<=limit&&crc32(data)===bytes.readUInt32LE(cursor+16));
    rows.push({path:join(destination,...parts),data,mode});localEnd=off+30+n+size;cursor+=46+n;
  }
  requireValue(cursor===end&&localEnd===central);
  // Validate prefix aliases before writing any entry.
  for(const key of seen){const parts=key.split('/');for(let n=2;n<parts.length;n++)requireValue(!seen.has(parts.slice(0,n).join('/')));}
  for(const row of rows){requireValue(relative(resolve(destination),resolve(row.path)).split(/[\\/]/u)[0]!=='..');mkdirSync(dirname(row.path),{recursive:true});writeFileSync(row.path,row.data,{flag:'wx'});chmodSync(row.path,row.mode&0o777);}
}
