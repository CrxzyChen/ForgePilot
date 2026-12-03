import {useEffect,useRef,useState} from 'react';
import {Download, FolderOpen, Package, RefreshCw, Save, Settings2} from 'lucide-react';
import {androidMinimumCompileSdk, androidPlayerMinimumSdk, androidSdkLevels, androidVulkanMinimumSdk, resolveAndroidSdkVersions, type AndroidBuildResult, type AndroidBuildStatus, type AndroidSdkVersions, type AndroidTool} from '../../contracts/android-build.ts';
import type {CommandResult} from '../../contracts/commands/result.ts';

const titles:Record<AndroidTool,string> = {
  androidSdk:'Android SDK', javaHome:'JDK', nativeBuildReceipt:'Android Player · ARM64',
};
const sdkFields = [
  ['compileSdk', '编译 SDK'], ['targetSdk', '目标 SDK'], ['minSdk', '最低 Android 版本'],
] as const;
const lowestAndroid=androidSdkLevels.find(level=>level.api===androidPlayerMinimumSdk)?.version;
function packageLabel(id:string) {
  return id.replace(/^platforms;android-/,'SDK Platform ').replace(/^build-tools;/,'Build Tools ').replace(/^ndk;/,'NDK ');
}
function read<T>(reply:CommandResult<T>):T {
  if (!reply.ok) throw Error(reply.error.message);
  return reply.value;
}
function AndroidToolButtons({status,disabled,onChoose}:{
  status:AndroidBuildStatus; disabled:boolean; onChoose:(tool:AndroidTool)=>void;
}) {
  return <>{(Object.keys(titles) as AndroidTool[]).map(tool=>{
    const entry=status.tools[tool];
    return <button key={tool} data-android-tool={tool} className="android-build-tool" disabled={disabled}
      title={entry.path+'\n'+(entry.missing.length?'缺少 '+entry.missing.join('、'):'已找到；点击更改位置')}
      onClick={()=>onChoose(tool)}>
      <span>{titles[tool]}</span><small data-ready={!entry.missing.length}>{entry.missing.length?
        (tool==='androidSdk' && status.sdkManagerAvailable?'缺少组件':'选择位置'):'已找到'}</small>
    </button>;
  })}</>;
}
type Props = {
  disabled:boolean;
  saveVersions:(versions:AndroidSdkVersions,configHash:string|null)=>Promise<AndroidBuildStatus | void>;
  installPackages:(configHash:string|null)=>Promise<AndroidBuildStatus | void>;
  run:(configHash:string|null)=>Promise<AndroidBuildResult | undefined | void>;
  showReport:(report:AndroidBuildResult)=>void;
};
export function AndroidBuildPanel({disabled,saveVersions,installPackages,run,showReport}:Props) {
  const [status,setStatus] = useState<AndroidBuildStatus>();
  const [draft,setDraft] = useState<AndroidSdkVersions>();
  const [result,setResult] = useState<AndroidBuildResult | null>(null);
  const [busy,setBusy] = useState('');
  const [error,setError] = useState('');
  const active = useRef(true);
  const api = window.aiGameStudio.workspace.builds;
  function update(value:AndroidBuildStatus) {
    setStatus(value);
    setDraft(resolveAndroidSdkVersions(value.app));
    setResult(value.latest || null);
  }
  useEffect(()=>{
    active.current=true;
    let current=true;
    api.androidStatus().then(reply=>{if(current)update(read(reply));}).catch(err=>{if(current)setError(String(err));});
    return ()=>{current=false;active.current=false;};
  },[api]);
  async function act(message:string,operation:()=>Promise<void>,recheckPackages=false) {
    setBusy(message);setError('');
    try {await operation();} catch(err) {
      if(recheckPackages && active.current) {
        // Completed downloads are still present if a subsequent package fails.
        const snapshot=await api.androidStatus().catch(()=>null);
        if(active.current && snapshot?.ok)update(snapshot.value);
      }
      if(active.current)setError(err instanceof Error?err.message:String(err));
    }
    finally {if(active.current)setBusy('');}
  }
  function chooseTool(tool:AndroidTool) {
    void act('正在选择工具…',async()=>{
      const value=read(await api.androidChooseTool(tool));
      if(active.current)update(value);
    });
  }
  function selectVersion(field:keyof AndroidSdkVersions,value:number) {
    if (!draft) return;
    const next = {...draft,[field]:value};
    if (field === 'compileSdk') {
      next.targetSdk = Math.min(next.targetSdk,value);
      next.minSdk = Math.min(next.minSdk,next.targetSdk);
    }
    setDraft(next);
    setError('');
  }
  const locked=disabled || !!busy;
  const saved=status && resolveAndroidSdkVersions(status.app);
  const dirty=!!draft && !!saved && sdkFields.some(([field])=>draft[field]!==saved[field]);
  const missing=status?.sdkPackages.filter(pkg=>pkg.missing.length) ?? [];
  const canInstall=!!status && !status.tools.javaHome.missing.length;
  const ready=!!status && Object.values(status.tools).every(tool=>!tool.missing.length);
  const buildWithDownload=!!status && !!missing.length && canInstall && !status.tools.nativeBuildReceipt.missing.length;
  return <>
    {status && <div className="android-build-identity"><strong>{status.app.label}</strong>
      <code>{status.app.applicationId}</code><small>arm64-v8a · {draft && draft.minSdk<androidVulkanMinimumSdk?'OpenGL ES 3.0':'Vulkan 1.1'}</small></div>}
    {draft && status && <>
      <div className="android-sdk-versions">
        {sdkFields.map(([field,title])=><label key={field} className="build-platform-select">{title}
          <select data-android-sdk-version={field} value={draft[field]} disabled={locked}
            onChange={event=>selectVersion(field,Number(event.target.value))}>
            {androidSdkLevels.filter(({api})=>field!=='compileSdk' || api>=androidMinimumCompileSdk).map(({api:level,version})=><option key={level} value={level} disabled={
              (field==='targetSdk' && (level<draft.minSdk || level>draft.compileSdk)) ||
              (field==='minSdk' && level>draft.targetSdk)
            }>{'API '+level+' · Android '+version}</option>)}
          </select>
        </label>)}
      </div>
      <small className="android-sdk-note">按编译 SDK 下载平台包。移动 2D、移动 3D 项目最低可选 Android {lowestAndroid}（API {androidPlayerMinimumSdk}）。</small>
      {dirty && <button data-android-sdk-save disabled={locked} onClick={()=>void act('正在保存 SDK 设置…',async()=>{
        const updated=await saveVersions(draft,status.configHash);
        if (active.current && updated) { update(updated);setResult(null); }
      })}><Save/>保存 SDK 设置</button>}
      {!dirty && <ul className="android-sdk-packages" aria-label="所需 SDK 组件">
        {status.sdkPackages.map(pkg=><li key={pkg.id} data-android-package={pkg.id}>
          <span title={pkg.id}>{packageLabel(pkg.id)}</span><small data-ready={!pkg.missing.length}>{pkg.missing.length?'待下载':'已安装'}</small>
        </li>)}
      </ul>}
      {!dirty && !!missing.length && <>
        <button data-android-sdk-download disabled={locked || !canInstall}
          onClick={()=>void act('正在下载并安装 SDK 组件…',async()=>{
            const updated=await installPackages(status.configHash);
            if(active.current && updated)update(updated);
          },true)}><Download/>下载缺少的组件（{missing.length}）</button>
        {!status.sdkManagerAvailable && <small className="android-sdk-note">首次安装会先下载 Android SDK 命令行工具。</small>}
      </>}
    </>}
    <button data-build-android disabled={locked || dirty || !(ready || buildWithDownload)} onClick={()=>void act(buildWithDownload?'正在下载组件并构建 APK…':'正在构建并签名 APK…',async()=>{
      if(!status)return;
      const built=await run(status.configHash);
      if (built && active.current) {
        if (buildWithDownload) {
          const refreshed=read(await api.androidStatus());
          if(!active.current)return;
          update(refreshed);
        }
        setResult(built);showReport(built);
      }
    },buildWithDownload)}><Package/>{buildWithDownload?'下载并生成 APK':'生成开发版 APK'}</button>
    {result && !dirty && <button data-reveal-apk disabled={locked} title={result.artifact}
      onClick={()=>void act('正在定位 APK…',async()=>{read(await api.androidReveal(result.buildId));})}>
      <FolderOpen/>在文件夹中显示 APK</button>}
    <p><Settings2/>本机工具链</p>
    {status && <AndroidToolButtons status={status} disabled={locked || dirty} onChoose={chooseTool}/>}
    <button disabled={locked} onClick={()=>void act('正在检查环境…',async()=>{const value=read(await api.androidStatus());if(active.current)update(value);})}><RefreshCw/>{dirty?'重新读取配置':'重新检查'}</button>
    <output aria-live="polite" className="package-verification-feedback" data-status={error?'failed':busy?'running':result && !dirty?'passed':'idle'}>
      {error || busy || (dirty?'保存设置后检查所选组件。':result?'签名与对齐校验通过 · '+(result.bytes/1048576).toFixed(1)+' MiB':
        !status?'正在读取构建环境…':ready?'工具链已就绪。':status.tools.javaHome.missing.length?
          '请选择含 java、javac、jar 和 keytool 的 JDK。':status.tools.nativeBuildReceipt.missing.length?
            '请选择有效的 Android Player · ARM64 构建清单。':'')}
    </output>
  </>;
}
