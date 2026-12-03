import assert from 'node:assert/strict';
import test from 'node:test';
import {createHash} from 'node:crypto';
import {linkSync, mkdtempSync, mkdirSync, rmSync, writeFileSync, truncateSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {assetHistoryUpgradeBase, captureChangeSetAssetSource, fingerprintChangeSetAssetSourceAsync} from './asset-source-snapshot.ts';
import {selectChangeSetPreviewProfile} from './preview-capacity.ts';

await test('history /28 can retain 3072 authoring paths while /27 and runtime catalogs keep their own bounds', async () => {
  const root = mkdtempSync(join(tmpdir(), 'studio-history-28-'));
  const profile = 'settings/asset-authoring.json';
  const manifest = join(root, 'assets/asset-manifest.json');
  const encode = (version: number) => JSON.stringify({version: 'studio-asset-authoring/' + version});
  const digest = (s: string) => createHash('sha256').update(s).digest('hex');
  const old = encode(27), next = encode(28);
  const operation = {command:'project.file.write' as const,input:{path:profile,content:next,baseHash:digest(old)}};
  const pin = assetHistoryUpgradeBase([operation]);
  const denied = {code:'CHANGESET_ASSET_METADATA_INVALID'};
  try {
    for (const dir of ['assets','scripts','settings']) mkdirSync(join(root,dir));
    writeFileSync(join(root,profile),old);
    writeFileSync(join(root,'scripts/runtime.json'),JSON.stringify({version:'game-project/10'}));
    const sha256 = digest('x');
    const entries = Array.from({length:3073},(_,i) => {
      const path = 'assets/work-' + i + '.glb';
      writeFileSync(join(root,path),'x');
      return {kind:'mesh',path,status:'ready',bytes:1,sha256};
    });
    const history = (count: number) => writeFileSync(manifest,JSON.stringify({schemaVersion:'1.0.0',assets:entries.slice(0,count)}));
    history(2304);
    assert.equal(captureChangeSetAssetSource(root).resourcePaths.size,2304);
    history(2305);
    assert.throws(() => captureChangeSetAssetSource(root),denied);
    for (const hint of [assetHistoryUpgradeBase([operation,operation]),assetHistoryUpgradeBase([{...operation,input:{...operation.input,baseHash:digest('stale')}}])])
      await assert.rejects(fingerprintChangeSetAssetSourceAsync(root,undefined,hint),denied);
    const task = {kind:'changeset-preview' as const,projectRoot:root,requestId:'entries',kernelCliPath:'unused',inspectorExecutable:'unused',proposal:{summary:'Extend authoring history',operations:[operation]}};
    assert.equal(await selectChangeSetPreviewProfile(task),'ordinary/1');
    assert.equal(captureChangeSetAssetSource(root,undefined,pin).resourcePaths.size,2305);
    writeFileSync(join(root,profile),next);
    history(3072);
    const full = captureChangeSetAssetSource(root);
    assert.equal(full.resourcePaths.size,3072);
    assert.equal(await fingerprintChangeSetAssetSourceAsync(root),full.fingerprint);
    history(3073);
    assert.throws(() => captureChangeSetAssetSource(root),denied);
    await assert.rejects(fingerprintChangeSetAssetSourceAsync(root),denied);
    history(1025);
    writeFileSync(join(root,'scripts/runtime.json'),JSON.stringify({version:'game-project/10',resource_catalog:'assets/resources.json'}));
    const publish = (count: number) => writeFileSync(join(root,'assets/resources.json'),JSON.stringify({version:'native-resource-catalog/3',resources:entries.slice(0,count).map((r,i)=>({id:'mesh:test-'+i,kind:'mesh',projectPath:r.path,sourceHash:sha256}))}));
    publish(1024);
    assert.equal(captureChangeSetAssetSource(root).resourcePaths.size,1025);
    publish(1025);
    assert.throws(() => captureChangeSetAssetSource(root),{code:'NATIVE_RESOURCE_CATALOG'});
  } finally {
    rmSync(root,{recursive:true,force:true});
  }
});

for (const [previous, target, count, title] of [
  [26,27,28,'history /27 admits 1792 MiB through both snapshot paths and pins an isolated /26 upgrade'],
  [28,29,30,'history /29 admits 1920 MiB through both snapshot paths and pins an isolated /28 upgrade'],
  [29,30,32,'history /30 admits 2048 MiB through both snapshot paths and pins an isolated /29 upgrade'],
  [30,31,36,'history /31 admits 2304 MiB through both snapshot paths and pins an isolated /30 upgrade'],
] as const) await test(title, async () => {
  const root = mkdtempSync(join(tmpdir(), 'studio-history-bytes-'));
  const profile = 'settings/asset-authoring.json';
  const old = JSON.stringify({version:'studio-asset-authoring/' + previous});
  const next = JSON.stringify({version:'studio-asset-authoring/' + target});
  const baseHash = createHash('sha256').update(old).digest('hex');
  const operation = {command:'project.file.write' as const,input:{path:profile,content:next,baseHash}};
  const upgrade = assetHistoryUpgradeBase([operation]);
  const rejected = async (pin?: typeof upgrade) => {
    const error = {code:'CHANGESET_ASSET_BYTE_BUDGET_EXCEEDED'};
    assert.throws(() => captureChangeSetAssetSource(root,undefined,pin),error);
    await assert.rejects(fingerprintChangeSetAssetSourceAsync(root,undefined,pin),error);
  };
  try {
    for (const dir of ['assets','settings','scripts']) mkdirSync(join(root,dir));
    writeFileSync(join(root,profile),old);
    writeFileSync(join(root,'scripts/runtime.json'),JSON.stringify({version:'game-project/10'}));
    const bytes = Buffer.alloc(64*1024*1024);
    const digest = createHash('sha256').update(bytes).digest('hex');
    const entries = Array.from({length:count},(_,i) => ({
      path:'assets/tree-'+i+'.glb',kind:'mesh',status:'ready',bytes:bytes.length,sha256:digest,
    }));
    writeFileSync(join(root,entries[0].path),bytes);
    for (const entry of entries.slice(1)) linkSync(join(root,entries[0].path),join(root,entry.path));
    const manifest = join(root,'assets/asset-manifest.json');
    writeFileSync(manifest,JSON.stringify({schemaVersion:'1.0.0',assets:entries}));
    await rejected();
    await rejected(assetHistoryUpgradeBase([operation,operation]));
    await rejected(assetHistoryUpgradeBase([{...operation,input:{...operation.input,baseHash:'0'.repeat(64)}}]));
    const task = {
      kind:'changeset-preview' as const,projectRoot:root,requestId:'history',kernelCliPath:'unused',inspectorExecutable:'unused',
      proposal:{summary:'Expand history bytes',operations:[operation]},
    };
    assert.equal(await selectChangeSetPreviewProfile(task),'ordinary/1');
    await assert.rejects(selectChangeSetPreviewProfile({...task,proposal:{...task.proposal,operations:[operation,operation]}}),
      {code:'CHANGESET_ASSET_BYTE_BUDGET_EXCEEDED'});
    const migrated = captureChangeSetAssetSource(root,undefined,upgrade);
    assert.equal(migrated.fingerprint,await fingerprintChangeSetAssetSourceAsync(root,undefined,upgrade));
    writeFileSync(join(root,profile),next);
    const saved = captureChangeSetAssetSource(root);
    assert.equal(saved.resourcePaths.size,count);
    assert.equal(saved.fingerprint,await fingerprintChangeSetAssetSourceAsync(root));
    const finalByte = Buffer.from([1]);
    const extra = {path:'assets/extra.glb',kind:'mesh',status:'ready',bytes:1,sha256:createHash('sha256').update(finalByte).digest('hex')};
    writeFileSync(join(root,extra.path),finalByte);
    writeFileSync(manifest,JSON.stringify({schemaVersion:'1.0.0',assets:[...entries,extra]}));
    await rejected();
  } finally {
    rmSync(root,{recursive:true,force:true});
  }
});

await test('history /26 reads a two MiB authoring manifest through both snapshot paths and retains other metadata bounds', async () => {
  const root = mkdtempSync(join(tmpdir(), 'studio-history-manifest-'));
  const manifest = 'assets/asset-manifest.json', profile = 'settings/asset-authoring.json', runtime = 'scripts/runtime.json';
  const write = (path: string, value: unknown, bytes = 0) => writeFileSync(join(root, path), JSON.stringify(value).padEnd(bytes));
  const old = {version:'studio-asset-authoring/25'}, next = {version:'studio-asset-authoring/26'};
  const baseHash = createHash('sha256').update(JSON.stringify(old)).digest('hex');
  const op = {command:'project.file.write',input:{path:profile,content:JSON.stringify(next),baseHash}};
  const upgrade = assetHistoryUpgradeBase([op]);
  const catalog = {schemaVersion:'1.0.0',assets:[]}, program = {version:'game-project/10'};
  const mib = 1024 * 1024;
  const rejects = async (pin?: typeof upgrade) => {
    const error = {code:'CHANGESET_ASSET_METADATA_INVALID'};
    assert.throws(() => captureChangeSetAssetSource(root, undefined, pin), error);
    await assert.rejects(fingerprintChangeSetAssetSourceAsync(root, undefined, pin), error);
  };
  try {
    for (const dir of ['assets','settings','scripts']) mkdirSync(join(root,dir));
    write(runtime,program); write(profile,old); write(manifest,catalog,mib);
    const original = captureChangeSetAssetSource(root);
    assert.equal(original.fingerprint,await fingerprintChangeSetAssetSourceAsync(root));
    write(manifest,catalog,mib+1);
    await rejects();
    assert.equal(assetHistoryUpgradeBase([op,op]),undefined);
    await rejects(assetHistoryUpgradeBase([{...op,input:{...op.input,baseHash:'0'.repeat(64)}}]));
    const migration = captureChangeSetAssetSource(root,undefined,upgrade);
    assert.equal(migration.fingerprint,await fingerprintChangeSetAssetSourceAsync(root,undefined,upgrade));
    write(profile,next); write(manifest,catalog,2*mib);
    const selected = captureChangeSetAssetSource(root);
    assert.equal(selected.readSelected([manifest]).get(manifest)?.length,2*mib);
    assert.equal(selected.fingerprint,await fingerprintChangeSetAssetSourceAsync(root));
    write(manifest,catalog,2*mib+1); await rejects();
    write(manifest,catalog,mib+1); write(runtime,program,mib+1); await rejects();
    write(runtime,program); write(manifest,{schemaVersion:'invalid', assets:[]},mib+1); await rejects();
    write(manifest,catalog,mib+1); write(profile,{version:'studio-asset-authoring/24'}); await rejects(upgrade);
  } finally {rmSync(root,{recursive:true,force:true});}
});

await test('history /24 can upgrade an overfull /23 under review while preserving the original fingerprint and runtime limit', async () => {
  const root = mkdtempSync(join(tmpdir(), 'studio-history-upgrade-'));
  const put = (name: string, value: unknown) => writeFileSync(join(root, name), JSON.stringify(value));
  const sha = (text: string) => createHash('sha256').update(text).digest('hex');
  const profilePath = 'settings/asset-authoring.json';
  const profile = (version: number) => ({version: 'studio-asset-authoring/' + version});
  const badHistory = {code: 'CHANGESET_ASSET_METADATA_INVALID'};
  try {
    for (const dir of ['assets','scripts','settings']) mkdirSync(join(root,dir));
    const entries = Array.from({length: 2049}, (_, index) => ({
      path: 'assets/grass-' + index + '.glb', kind: 'mesh', status: 'ready', bytes: 1, sha256: sha('x'),
    }));
    for (const entry of entries) writeFileSync(join(root, entry.path), 'x');
    const manifest = (count: number) => put('assets/asset-manifest.json', {schemaVersion:'1.0.0', assets:entries.slice(0,count)});
    const catalog = (resources: unknown[]) => put('assets/runtime.json', {version:'native-resource-catalog/3', resources});
    put('scripts/runtime.json', {version:'game-project/10', resource_catalog:'assets/runtime.json'});
    put(profilePath, profile(23)); catalog([]); manifest(1802);
    const input = {path: profilePath, content: JSON.stringify(profile(24)), baseHash: sha(JSON.stringify(profile(23)))};
    const operation = {command:'project.file.write', input};
    const pin = assetHistoryUpgradeBase([operation]);
    assert.equal(pin, input.baseHash);
    assert.equal(assetHistoryUpgradeBase([operation,operation]), undefined);
    assert.equal(assetHistoryUpgradeBase([{...operation, input:{...input,content:'{}'}}]), undefined);
    assert.throws(() => captureChangeSetAssetSource(root), badHistory);
    await assert.rejects(fingerprintChangeSetAssetSourceAsync(root, undefined, sha('other revision')), badHistory);
    const baseline = captureChangeSetAssetSource(root, undefined, pin);
    assert.equal(baseline.hashes.get(profilePath), pin);
    assert.equal(baseline.resourcePaths.size, 1802);
    assert.equal(baseline.fingerprint, await fingerprintChangeSetAssetSourceAsync(root, undefined, pin));
    put(profilePath, profile(24)); manifest(2048);
    const upgraded = captureChangeSetAssetSource(root);
    assert.equal(upgraded.resourcePaths.size,2048);
    assert.equal(upgraded.fingerprint,await fingerprintChangeSetAssetSourceAsync(root));
    manifest(2049);
    assert.throws(() => captureChangeSetAssetSource(root), badHistory);
    await assert.rejects(fingerprintChangeSetAssetSourceAsync(root), badHistory);
    manifest(1025);
    catalog(entries.slice(0,1025).map((entry,i) => ({id:'mesh:p'+i,kind:'mesh',projectPath:entry.path,sourceHash:entry.sha256})));
    assert.throws(() => captureChangeSetAssetSource(root), {code:'NATIVE_RESOURCE_CATALOG'});
  } finally { rmSync(root, {recursive:true, force:true}); }
});

await test('the selected authoring profile admits 80 MiB of aggregate editable source', async () => {
  const root = mkdtempSync(join(tmpdir(), 'studio-editable-source-'));
  const mib = 1024 * 1024;
  try {
    for (const dir of ['scripts','settings']) mkdirSync(join(root,dir));
    const runtime = '{"version":"game-project/10"}';
    writeFileSync(join(root,'scripts/runtime.json'),runtime);
    const profile = (version: number) => JSON.stringify({version:'studio-asset-authoring/'+version});
    const config = join(root,'settings/asset-authoring.json');
    writeFileSync(config,profile(15));
    const first = join(root,'scripts/a.ts'), second = join(root,'scripts/b.ts');
    writeFileSync(first,''); writeFileSync(second,'');
    truncateSync(first,40*mib);
    const tail = 40*mib - Buffer.byteLength(runtime+profile(16));
    truncateSync(second,tail);
    const overflow = {code:'CHANGESET_SOURCE_BYTE_BUDGET_EXCEEDED'};
    assert.throws(()=>captureChangeSetAssetSource(root),overflow);
    await assert.rejects(fingerprintChangeSetAssetSourceAsync(root),overflow);
    writeFileSync(config,profile(16));
    assert.equal(captureChangeSetAssetSource(root).fingerprint,await fingerprintChangeSetAssetSourceAsync(root));
    truncateSync(second,tail+1);
    assert.throws(()=>captureChangeSetAssetSource(root),overflow);
    await assert.rejects(fingerprintChangeSetAssetSourceAsync(root),overflow);
  } finally { rmSync(root,{recursive:true,force:true}); }
});

await test('history /8 admits 1280 authoring paths while a packaged catalog still admits 1024', async () => {
  const root=mkdtempSync(join(tmpdir(),'studio-history-entries-'));
  const put=(path:string,data:unknown)=>writeFileSync(join(root,path),JSON.stringify(data));
  const contents=Buffer.from([42]),sha256=createHash('sha256').update(contents).digest('hex');
  const entries=Array.from({length:1281},(_,i)=>({path:'assets/p'+i+'.glb',kind:'mesh',status:'ready',bytes:1,sha256}));
  try {
    for(const dir of ['assets','scripts','settings'])mkdirSync(join(root,dir));
    for(const e of entries)writeFileSync(join(root,e.path),contents);
    put('scripts/runtime.json',{version:'game-project/10',resource_catalog:'assets/runtime.json'});
    put('assets/runtime.json',{version:'native-resource-catalog/3',resources:[]});
    const history=(count:number)=>put('assets/asset-manifest.json',{schemaVersion:'1.0.0',assets:entries.slice(0,count)});
    put('settings/asset-authoring.json',{version:'studio-asset-authoring/7'});history(1025);
    assert.throws(()=>captureChangeSetAssetSource(root),{code:'CHANGESET_ASSET_METADATA_INVALID'});
    put('settings/asset-authoring.json',{version:'studio-asset-authoring/8'});history(1280);
    const snapshot=captureChangeSetAssetSource(root);
    assert.equal(snapshot.resourcePaths.size,1280);
    assert.equal(snapshot.fingerprint,await fingerprintChangeSetAssetSourceAsync(root));
    history(1281);
    await assert.rejects(fingerprintChangeSetAssetSourceAsync(root),{code:'CHANGESET_ASSET_METADATA_INVALID'});
    history(1025);
    put('assets/runtime.json',{version:'native-resource-catalog/3',resources:entries.slice(0,1025).map((e,i)=>({id:'mesh:p'+i,kind:'mesh',projectPath:e.path,sourceHash:sha256}))});
    assert.throws(()=>captureChangeSetAssetSource(root),{code:'NATIVE_RESOURCE_CATALOG'});
  } finally {rmSync(root,{recursive:true,force:true});}
});

await test('history /12 admits 1536 source assets and preserves native catalog admission', async () => {
  const root = mkdtempSync(join(tmpdir(), 'studio-history-material-'));
  const put = (path: string, value: unknown) => writeFileSync(join(root, path), JSON.stringify(value));
  try {
    for (const dir of ['assets', 'scripts', 'settings']) mkdirSync(join(root, dir));
    const sha256 = createHash('sha256').update('x').digest('hex');
    const entries = Array.from({length:1537}, (_, i) => ({
      path:`assets/tile${i}.glb`, kind:'mesh', status:'ready', bytes:1, sha256,
    }));
    for (const item of entries) writeFileSync(join(root, item.path), 'x');
    put('scripts/runtime.json', {version:'game-project/10', resource_catalog:'assets/runtime.json'});
    const catalog = (resources: object[]) => put('assets/runtime.json', {version:'native-resource-catalog/3', resources});
    const count = (n: number) => put('assets/asset-manifest.json', {schemaVersion:'1.0.0', assets:entries.slice(0,n)});
    catalog([]); count(1281);
    put('settings/asset-authoring.json', {version:'studio-asset-authoring/11'});
    assert.throws(() => captureChangeSetAssetSource(root), {code:'CHANGESET_ASSET_METADATA_INVALID'});
    put('settings/asset-authoring.json', {version:'studio-asset-authoring/12'}); count(1536);
    const snapshot = captureChangeSetAssetSource(root);
    assert.equal(snapshot.resourcePaths.size,1536);
    assert.equal(await fingerprintChangeSetAssetSourceAsync(root),snapshot.fingerprint);
    count(1537);
    await assert.rejects(fingerprintChangeSetAssetSourceAsync(root), {code:'CHANGESET_ASSET_METADATA_INVALID'});
    put('settings/asset-authoring.json', {version:'studio-asset-authoring/13'});
    await assert.rejects(fingerprintChangeSetAssetSourceAsync(root), {code:'CHANGESET_ASSET_METADATA_INVALID'});
    count(1536);
    assert.equal(captureChangeSetAssetSource(root).resourcePaths.size,1536);
    count(1025);
    catalog(entries.slice(0,1025).map((entry,i)=>({id:`mesh:p${i}`,kind:'mesh',projectPath:entry.path,sourceHash:sha256})));
    assert.throws(() => captureChangeSetAssetSource(root), {code:'NATIVE_RESOURCE_CATALOG'});
  } finally { rmSync(root,{recursive:true,force:true}); }
});

await test('expanded Studio asset history preserves both native and source limits', async () => {
  const root = mkdtempSync(join(tmpdir(), 'studio-history-'));
  const put = (p: string, value: unknown) => writeFileSync(join(root,p), JSON.stringify(value));
  const rejected = async (code: string) => {
    assert.throws(() => captureChangeSetAssetSource(root), {code});
    await assert.rejects(fingerprintChangeSetAssetSourceAsync(root), {code});
  };
  try {
    for (const dir of ['assets','scripts','settings']) mkdirSync(join(root,dir));
    put('scripts/runtime.json', {version:'game-project/10', resource_catalog:'assets/runtime.json'});
    const catalog = (resources: object[]) => put('assets/runtime.json', {version:'native-resource-catalog/3',resources});
    catalog([]);
    const data = Buffer.alloc(54 * 1024 * 1024, 7);
    const sha256 = createHash('sha256').update(data).digest('hex');
    const entries: {id:string;path:string;kind:string;status:string;bytes:number;sha256:string}[] = [];
    const add = () => {
      const i = entries.length, path = 'assets/model-'+i+'.glb';
      writeFileSync(join(root,path), data);
      entries.push({id:'mesh:model-'+i,path,kind:'mesh',status:'ready',bytes:data.length,sha256});
      put('assets/asset-manifest.json', {schemaVersion:'1.0.0',assets:entries});
    };
    for (let i=0;i<5;i++) add();
    await rejected('CHANGESET_ASSET_BYTE_BUDGET_EXCEEDED');
    put('settings/asset-authoring.json', {version:'unknown/1'});
    await rejected('CHANGESET_ASSET_METADATA_INVALID');
    put('settings/asset-authoring.json', {version:'studio-asset-authoring/2'});
    const s = captureChangeSetAssetSource(root);
    assert.equal(s.resourcePaths.size,5);
    assert.equal(s.hashes.get(entries[4].path),sha256);
    assert.equal(s.fingerprint, await fingerprintChangeSetAssetSourceAsync(root));
    catalog(entries.map(e=>({id:e.id,kind:'mesh',projectPath:e.path,sourceHash:sha256})));
    await rejected('CHANGESET_ASSET_BYTE_BUDGET_EXCEEDED');
    catalog([]);
    add();
    await rejected('CHANGESET_ASSET_BYTE_BUDGET_EXCEEDED');
    put('settings/asset-authoring.json', {version:'studio-asset-authoring/3'});
    const seasonal = captureChangeSetAssetSource(root);
    assert.equal(seasonal.resourcePaths.size,6);
    assert.equal(seasonal.fingerprint,await fingerprintChangeSetAssetSourceAsync(root));
    catalog(entries.map(e=>({id:e.id,kind:'mesh',projectPath:e.path,sourceHash:sha256})));
    await rejected('CHANGESET_ASSET_BYTE_BUDGET_EXCEEDED');
    catalog([]);
    add(); add();
    await rejected('CHANGESET_ASSET_BYTE_BUDGET_EXCEEDED');
    add(); add(); add();
    put('settings/asset-authoring.json', {version:'studio-asset-authoring/6'});
    await rejected('CHANGESET_ASSET_BYTE_BUDGET_EXCEEDED');
    put('settings/asset-authoring.json', {version:'studio-asset-authoring/7'});
    const harbor = captureChangeSetAssetSource(root);
    assert.equal(harbor.resourcePaths.size, 11);
    assert.equal(harbor.fingerprint, await fingerprintChangeSetAssetSourceAsync(root));
    catalog(entries.map(e=>({id:e.id,kind:'mesh',projectPath:e.path,sourceHash:sha256})));
    await rejected('CHANGESET_ASSET_BYTE_BUDGET_EXCEEDED');
    catalog([]);
    add();
    await rejected('CHANGESET_ASSET_BYTE_BUDGET_EXCEEDED');
    put('settings/asset-authoring.json', {version:'studio-asset-authoring/8'});
    await rejected('CHANGESET_ASSET_BYTE_BUDGET_EXCEEDED');
    put('settings/asset-authoring.json', {version:'studio-asset-authoring/9'});
    const cast = captureChangeSetAssetSource(root);
    assert.equal(cast.resourcePaths.size,12);
    assert.equal(cast.fingerprint,await fingerprintChangeSetAssetSourceAsync(root));
    catalog(entries.map(e=>({id:e.id,kind:'mesh',projectPath:e.path,sourceHash:sha256})));
    await rejected('CHANGESET_ASSET_BYTE_BUDGET_EXCEEDED');
    catalog([]);
    add();add();
    await rejected('CHANGESET_ASSET_BYTE_BUDGET_EXCEEDED');
    put('settings/asset-authoring.json', {version:'studio-asset-authoring/10'});
    const landscape = captureChangeSetAssetSource(root);
    assert.equal(landscape.resourcePaths.size,14);
    assert.equal(landscape.fingerprint,await fingerprintChangeSetAssetSourceAsync(root));
    catalog(entries.map(e=>({id:e.id,kind:'mesh',projectPath:e.path,sourceHash:sha256})));
    await rejected('CHANGESET_ASSET_BYTE_BUDGET_EXCEEDED');
    catalog([]);
    add();
    await rejected('CHANGESET_ASSET_BYTE_BUDGET_EXCEEDED');
    put('settings/asset-authoring.json', {version:'studio-asset-authoring/11'});
    const streets = captureChangeSetAssetSource(root);
    assert.equal(streets.resourcePaths.size,15);
    assert.equal(streets.fingerprint,await fingerprintChangeSetAssetSourceAsync(root));
    catalog(entries.map(e=>({id:e.id,kind:'mesh',projectPath:e.path,sourceHash:sha256})));
    await rejected('CHANGESET_ASSET_BYTE_BUDGET_EXCEEDED');
    put('settings/asset-authoring.json', {version:'studio-asset-authoring/12'});
    await rejected('CHANGESET_ASSET_BYTE_BUDGET_EXCEEDED');
    catalog([]);
    assert.equal(captureChangeSetAssetSource(root).resourcePaths.size,15);
    add();
    await rejected('CHANGESET_ASSET_BYTE_BUDGET_EXCEEDED');
    put('settings/asset-authoring.json', {version:'studio-asset-authoring/11'});
    await rejected('CHANGESET_ASSET_BYTE_BUDGET_EXCEEDED');
    put('settings/asset-authoring.json', {version:'studio-asset-authoring/13'});
    const facades = captureChangeSetAssetSource(root);
    assert.equal(facades.resourcePaths.size,16);
    assert.equal(facades.fingerprint,await fingerprintChangeSetAssetSourceAsync(root));
    catalog(entries.map(e=>({id:e.id,kind:'mesh',projectPath:e.path,sourceHash:sha256})));
    await rejected('CHANGESET_ASSET_BYTE_BUDGET_EXCEEDED');
    catalog([]);
    const revision = Buffer.alloc(8 * 1024 * 1024, 19);
    const revisionPath = 'assets/orchard-revision.glb';
    writeFileSync(join(root,revisionPath), revision);
    const extra = {path:revisionPath,kind:'mesh',status:'ready',bytes:revision.length,sha256:createHash('sha256').update(revision).digest('hex')};
    put('assets/asset-manifest.json', {schemaVersion:'1.0.0', assets:[...entries,extra]});
    put('settings/asset-authoring.json', {version:'studio-asset-authoring/14'});
    await rejected('CHANGESET_ASSET_BYTE_BUDGET_EXCEEDED');
    put('settings/asset-authoring.json', {version:'studio-asset-authoring/15'});
    const orchard = captureChangeSetAssetSource(root);
    assert.equal(orchard.resourcePaths.size,17);
    assert.equal(orchard.fingerprint,await fingerprintChangeSetAssetSourceAsync(root));
    catalog(entries.map(e=>({id:e.id,kind:'mesh',projectPath:e.path,sourceHash:sha256})));
    await rejected('CHANGESET_ASSET_BYTE_BUDGET_EXCEEDED');
    catalog([]);
    writeFileSync(join(root,'assets/one.glb'), 'x');
    const over = {path:'assets/one.glb',kind:'mesh',status:'ready',bytes:1,sha256:createHash('sha256').update('x').digest('hex')};
    put('assets/asset-manifest.json', {schemaVersion:'1.0.0', assets:[...entries,extra,over]});
    await rejected('CHANGESET_ASSET_BYTE_BUDGET_EXCEEDED');
    put('settings/asset-authoring.json', {version:'studio-asset-authoring/16'});
    await rejected('CHANGESET_ASSET_BYTE_BUDGET_EXCEEDED');
    const venueRevision = Buffer.alloc(24 * 1024 * 1024, 23);
    const venuePath = 'assets/venue-revision.glb';
    writeFileSync(join(root,venuePath), venueRevision);
    const venue = {path:venuePath,kind:'mesh',status:'ready',bytes:venueRevision.length,sha256:createHash('sha256').update(venueRevision).digest('hex')};
    put('settings/asset-authoring.json', {version:'studio-asset-authoring/17'});
    put('assets/asset-manifest.json', {schemaVersion:'1.0.0', assets:[...entries,extra,venue]});
    const venues = captureChangeSetAssetSource(root);
    assert.equal(venues.resourcePaths.size,18);
    assert.equal(venues.fingerprint,await fingerprintChangeSetAssetSourceAsync(root));
    catalog(entries.map(e=>({id:e.id,kind:'mesh',projectPath:e.path,sourceHash:sha256})));
    await rejected('CHANGESET_ASSET_BYTE_BUDGET_EXCEEDED');
    catalog([]);
    put('assets/asset-manifest.json', {schemaVersion:'1.0.0', assets:[...entries,extra,venue,over]});
    await rejected('CHANGESET_ASSET_BYTE_BUDGET_EXCEEDED');
    put('settings/asset-authoring.json', {version:'studio-asset-authoring/18'});
    await rejected('CHANGESET_ASSET_BYTE_BUDGET_EXCEEDED');
    put('settings/asset-authoring.json', {version:'studio-asset-authoring/19'});
    const surfaceRevision=Buffer.alloc(16*1024*1024,9);
    const surface={path:'assets/surface.glb',kind:'mesh',status:'ready',bytes:surfaceRevision.length,sha256:createHash('sha256').update(surfaceRevision).digest('hex')};
    writeFileSync(join(root,surface.path),surfaceRevision);
    put('assets/asset-manifest.json',{schemaVersion:'1.0.0',assets:[...entries,extra,venue,surface]});
    const retainedSurface=captureChangeSetAssetSource(root);
    assert.equal(retainedSurface.fingerprint,await fingerprintChangeSetAssetSourceAsync(root));
    put('assets/asset-manifest.json',{schemaVersion:'1.0.0',assets:[...entries,extra,venue,surface,over]});
    await rejected('CHANGESET_ASSET_BYTE_BUDGET_EXCEEDED');
    catalog(entries.map(e=>({id:e.id,kind:'mesh',projectPath:e.path,sourceHash:sha256})));
    await rejected('CHANGESET_ASSET_BYTE_BUDGET_EXCEEDED');
    catalog([]);
    put('settings/asset-authoring.json', {version:'studio-asset-authoring/20'});
    const surveyBytes = Buffer.alloc(12 * 1024 * 1024, 20);
    const survey = {path:'assets/survey.glb',kind:'mesh',status:'ready',bytes:surveyBytes.length,sha256:createHash('sha256').update(surveyBytes).digest('hex')};
    writeFileSync(join(root,survey.path),surveyBytes);
    const surveyedAssets = [...entries,extra,venue,surface,survey];
    put('assets/asset-manifest.json',{schemaVersion:'1.0.0',assets:surveyedAssets});
    const retainedSurvey = captureChangeSetAssetSource(root);
    assert.equal(retainedSurvey.fingerprint,await fingerprintChangeSetAssetSourceAsync(root));
    put('assets/asset-manifest.json',{schemaVersion:'1.0.0',assets:[...surveyedAssets,over]});
    await rejected('CHANGESET_ASSET_BYTE_BUDGET_EXCEEDED');
    put('assets/asset-manifest.json',{schemaVersion:'1.0.0',assets:surveyedAssets});
    catalog(entries.map(e=>({id:e.id,kind:'mesh',projectPath:e.path,sourceHash:sha256})));
    await rejected('CHANGESET_ASSET_BYTE_BUDGET_EXCEEDED');
    catalog([]);
    const shorelineBytes = Buffer.alloc(8 * 1024 * 1024, 21);
    const shoreline = {path:'assets/shoreline.glb',kind:'mesh',status:'ready',bytes:shorelineBytes.length,sha256:createHash('sha256').update(shorelineBytes).digest('hex')};
    writeFileSync(join(root,shoreline.path),shorelineBytes);
    const shorelineAssets = [...surveyedAssets,shoreline];
    put('assets/asset-manifest.json',{schemaVersion:'1.0.0',assets:shorelineAssets});
    await rejected('CHANGESET_ASSET_BYTE_BUDGET_EXCEEDED');
    put('settings/asset-authoring.json',{version:'studio-asset-authoring/21'});
    const retainedShoreline = captureChangeSetAssetSource(root);
    assert.equal(retainedShoreline.fingerprint,await fingerprintChangeSetAssetSourceAsync(root));
    put('assets/asset-manifest.json',{schemaVersion:'1.0.0',assets:[...shorelineAssets,over]});
    await rejected('CHANGESET_ASSET_BYTE_BUDGET_EXCEEDED');
    put('assets/asset-manifest.json',{schemaVersion:'1.0.0',assets:shorelineAssets});
    catalog(entries.map(e=>({id:e.id,kind:'mesh',projectPath:e.path,sourceHash:sha256})));
    await rejected('CHANGESET_ASSET_BYTE_BUDGET_EXCEEDED');
    const costumesBytes = Buffer.alloc(8 * 1024 * 1024, 22);
    const costumes = {path:'assets/costumes.glb',kind:'mesh',status:'ready',bytes:costumesBytes.length,sha256:createHash('sha256').update(costumesBytes).digest('hex')};
    writeFileSync(join(root,costumes.path),costumesBytes);
    const costumeAssets = [...shorelineAssets,costumes];
    put('assets/asset-manifest.json',{schemaVersion:'1.0.0',assets:costumeAssets});
    catalog([]);
    await rejected('CHANGESET_ASSET_BYTE_BUDGET_EXCEEDED');
    put('settings/asset-authoring.json',{version:'studio-asset-authoring/22'});
    const retainedCostumes = captureChangeSetAssetSource(root);
    assert.equal(retainedCostumes.fingerprint,await fingerprintChangeSetAssetSourceAsync(root));
    put('assets/asset-manifest.json',{schemaVersion:'1.0.0',assets:[...costumeAssets,over]});
    await rejected('CHANGESET_ASSET_BYTE_BUDGET_EXCEEDED');
    put('assets/asset-manifest.json',{schemaVersion:'1.0.0',assets:costumeAssets});
    catalog(entries.map(e=>({id:e.id,kind:'mesh',projectPath:e.path,sourceHash:sha256})));
    await rejected('CHANGESET_ASSET_BYTE_BUDGET_EXCEEDED');
    put('settings/asset-authoring.json',{version:'studio-asset-authoring/23'});
    await rejected('CHANGESET_ASSET_BYTE_BUDGET_EXCEEDED');
    put('settings/resource-budget.json',{
      version:'project-resource-budget/3', projectScale:'medium', targetDevice:'integrated',
      limits:{animationSourceEntries:20,presentationFrameBytes:16*1024*1024,catalogSourceBytes:1024*1024*1024},
    });
    const expandedCatalog = captureChangeSetAssetSource(root);
    assert.equal(expandedCatalog.fingerprint,await fingerprintChangeSetAssetSourceAsync(root));
    put('settings/asset-authoring.json',{version:'studio-asset-authoring/22'});
    await rejected('CHANGESET_ASSET_BYTE_BUDGET_EXCEEDED');
    rmSync(join(root,'settings/resource-budget.json'));
    rmSync(join(root,costumes.path));
    rmSync(join(root,shoreline.path));
    rmSync(join(root,survey.path));
    rmSync(join(root,surface.path));
    rmSync(join(root,venuePath));
    put('settings/asset-authoring.json', {version:'studio-asset-authoring/15'});
    catalog([]);
    add();
    await rejected('CHANGESET_ASSET_BYTE_BUDGET_EXCEEDED');
    put('settings/asset-authoring.json', {version:'studio-asset-authoring/14'});
    await rejected('CHANGESET_ASSET_BYTE_BUDGET_EXCEEDED');
  } finally {
    rmSync(root,{recursive:true,force:true});
  }
});

await test('history /14 fits seasonal model revisions and keeps native catalog limits', async () => {
  const root = mkdtempSync(join(tmpdir(), 'studio-seasonal-history-'));
  const put = (path: string, value: unknown) => writeFileSync(join(root, path), JSON.stringify(value));
  const sha256 = createHash('sha256').update('x').digest('hex');
  try {
    for (const dir of ['assets', 'scripts', 'settings']) mkdirSync(join(root, dir));
    const entries = Array.from({length:1665}, (_, i) => ({
      path:`assets/source-${i}.glb`, kind:'mesh', status:'ready', bytes:1, sha256,
    }));
    for (const row of entries) writeFileSync(join(root, row.path), 'x');
    put('scripts/runtime.json', {version:'game-project/10', resource_catalog:'assets/runtime.json'});
    const catalog = (resources: object[]) => put('assets/runtime.json', {version:'native-resource-catalog/3', resources});
    const history = (n: number) => put('assets/asset-manifest.json', {schemaVersion:'1.0.0', assets:entries.slice(0,n)});
    catalog([]); history(1664);
    put('settings/asset-authoring.json', {version:'studio-asset-authoring/13'});
    assert.throws(() => captureChangeSetAssetSource(root), {code:'CHANGESET_ASSET_METADATA_INVALID'});
    put('settings/asset-authoring.json', {version:'studio-asset-authoring/14'});
    const snapshot = captureChangeSetAssetSource(root);
    assert.equal(snapshot.resourcePaths.size,1664);
    assert.equal(snapshot.fingerprint,await fingerprintChangeSetAssetSourceAsync(root));
    history(1665);
    await assert.rejects(fingerprintChangeSetAssetSourceAsync(root),{code:'CHANGESET_ASSET_METADATA_INVALID'});
    put('settings/asset-authoring.json', {version:'studio-asset-authoring/15'});
    await assert.rejects(fingerprintChangeSetAssetSourceAsync(root),{code:'CHANGESET_ASSET_METADATA_INVALID'});
    history(1025);
    catalog(entries.slice(0,1025).map((e,i)=>({id:`mesh:source-${i}`,kind:'mesh',projectPath:e.path,sourceHash:sha256})));
    assert.throws(() => captureChangeSetAssetSource(root),{code:'NATIVE_RESOURCE_CATALOG'});
  } finally { rmSync(root,{recursive:true,force:true}); }
});

await test('history /18 admits 1792 retained assets with the existing native catalog', async () => {
  const root = mkdtempSync(join(tmpdir(), 'studio-art-history-'));
  const put = (path: string, value: unknown) => writeFileSync(join(root, path), JSON.stringify(value));
  const sha256 = createHash('sha256').update('x').digest('hex');
  const catalog = (resources: unknown[]) => put('assets/native-resources.json', {version:'native-resource-catalog/3',resources});
  try {
    for (const dir of ['assets','scripts','settings']) mkdirSync(join(root,dir));
    const entries = Array.from({length:1793}, (_, i) => ({
      path:`assets/retained-${i}.glb`, kind:'mesh',status:'ready',bytes:1,sha256,
    }));
    for (const item of entries) writeFileSync(join(root,item.path),'x');
    put('scripts/runtime.json',{version:'game-project/10',resource_catalog:'assets/native-resources.json'});
    const history = (n:number) => put('assets/asset-manifest.json',{schemaVersion:'1.0.0',assets:entries.slice(0,n)});
    catalog([]);history(1792);
    put('settings/asset-authoring.json',{version:'studio-asset-authoring/17'});
    assert.throws(()=>captureChangeSetAssetSource(root),{code:'CHANGESET_ASSET_METADATA_INVALID'});
    put('settings/asset-authoring.json',{version:'studio-asset-authoring/18'});
    const retained=captureChangeSetAssetSource(root);
    assert.equal(retained.resourcePaths.size,1792);
    assert.equal(retained.fingerprint,await fingerprintChangeSetAssetSourceAsync(root));
    history(1793);
    assert.throws(()=>captureChangeSetAssetSource(root),{code:'CHANGESET_ASSET_METADATA_INVALID'});
    await assert.rejects(fingerprintChangeSetAssetSourceAsync(root),{code:'CHANGESET_ASSET_METADATA_INVALID'});
    history(1025);catalog(entries.slice(0,1025).map((e,i)=>({id:`mesh:retained-${i}`,kind:'mesh',projectPath:e.path,sourceHash:sha256})));
    await assert.rejects(fingerprintChangeSetAssetSourceAsync(root),{code:'NATIVE_RESOURCE_CATALOG'});
  } finally { rmSync(root,{recursive:true,force:true}); }
});

await test('history /25 admits 2304 authoring entries with a pinned isolated upgrade from /24', async () => {
  const root = mkdtempSync(join(tmpdir(), 'studio-history-25-'));
  const profile = 'settings/asset-authoring.json';
  const digest = (data: string) => createHash('sha256').update(data).digest('hex');
  const encode = (version: number) => JSON.stringify({version: 'studio-asset-authoring/' + version});
  const error = {code: 'CHANGESET_ASSET_METADATA_INVALID'};
  try {
    for (const dir of ['assets', 'scripts', 'settings']) mkdirSync(join(root, dir));
    const entries = Array.from({length: 2305}, (_, i) => {
      const path = 'assets/specimen-' + i + '.glb';
      writeFileSync(join(root, path), 'x');
      return {path, kind: 'mesh', status: 'ready', bytes: 1, sha256: digest('x')};
    });
    const manifest = (count: number) => writeFileSync(join(root, 'assets/asset-manifest.json'),
      JSON.stringify({schemaVersion: '1.0.0', assets: entries.slice(0, count)}));
    writeFileSync(join(root, 'scripts/runtime.json'), JSON.stringify({version: 'game-project/10', resource_catalog: 'assets/runtime.json'}));
    writeFileSync(join(root, 'assets/runtime.json'), JSON.stringify({version: 'native-resource-catalog/3', resources: []}));
    writeFileSync(join(root, profile), encode(24));
    const input = {path: profile, content: encode(25), baseHash: digest(encode(24))};
    const operation = {command: 'project.file.write', input};
    const pin = assetHistoryUpgradeBase([operation]);
    assert.ok(pin);
    manifest(2052);
    await assert.rejects(fingerprintChangeSetAssetSourceAsync(root), error);
    assert.equal(assetHistoryUpgradeBase([operation, operation]), undefined);
    assert.equal(captureChangeSetAssetSource(root, undefined, pin).resourcePaths.size, 2052);
    await assert.rejects(fingerprintChangeSetAssetSourceAsync(root, undefined,
      assetHistoryUpgradeBase([{...operation, input: {...input, baseHash: digest('stale')}}])), error);
    writeFileSync(join(root, profile), encode(23));
    await assert.rejects(fingerprintChangeSetAssetSourceAsync(root, undefined, pin), error);
    writeFileSync(join(root, profile), encode(25));
    manifest(2304);
    const full = captureChangeSetAssetSource(root);
    assert.equal(full.resourcePaths.size, 2304);
    assert.equal(full.fingerprint, await fingerprintChangeSetAssetSourceAsync(root));
    manifest(2305);
    assert.throws(() => captureChangeSetAssetSource(root), error);
    await assert.rejects(fingerprintChangeSetAssetSourceAsync(root), error);
    manifest(1025);
    writeFileSync(join(root, 'assets/runtime.json'), JSON.stringify({version: 'native-resource-catalog/3',
      resources: entries.slice(0,1025).map((r,i) => ({id:'mesh:sample-'+i,kind:'mesh',projectPath:r.path,sourceHash:r.sha256}))}));
    assert.throws(() => captureChangeSetAssetSource(root), {code: 'NATIVE_RESOURCE_CATALOG'});
  } finally { rmSync(root, {recursive: true, force: true}); }
});
