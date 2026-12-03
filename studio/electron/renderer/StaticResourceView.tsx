import { useState } from 'react';
import type { UploadResourceDocument } from './static-resource-document.ts';
import './static-resource-view.css';

export function StaticResourceView({ document }: { document: UploadResourceDocument }) {
  const [failed, setFailed] = useState(false);
  const controller='resolved' in document;
  const path=controller?document.resolved.path:document.target.resource.path;
  const animation='inputs' in document;
  const category = animation ? (document.target.role==='animation'?'动画源文件':'动画网格依赖') : controller ? {image:'UI 图片',controller:'控制器文件',base:'形变基准',animation:'动画文件',mesh:'控制器模型依赖'}[document.target.role] : 'category' in document.target ? { 'static-texture': '独立纹理', 'static-mesh-texture': '网格内嵌纹理', 'static-mesh-vertices': '网格顶点', 'static-mesh-material-settings': '导入材质参数' }[document.target.category] : {mesh:'共享绑定网格依赖',normal:'共享绑定法线贴图',metallicRoughness:'共享绑定金属度/粗糙度贴图'}[document.target.role];
  return <section className="static-resource-view" data-static-resource-view data-path={path} data-hash={document.contentSha256} aria-label="已校验资源只读视图">
    <header><strong>{path}</strong><span>只读 · 已校验读取字节</span></header>
    <dl><dt>上传类别</dt><dd>{category}</dd><dt>SHA-256</dt><dd>{document.contentSha256}</dd><dt>文件大小</dt><dd>{document.bytes} 字节</dd>{document.display === 'image' && <><dt>图片尺寸</dt><dd>{document.width} × {document.height}</dd></>}</dl>
    <p>显示本次读取并核对的文件内容。文件随后仍可能变化；资源可能有多个场景引用者。</p>
    {document.display === 'image' ? failed ? <p role="alert">图片无法显示；字节校验不代表浏览器解码成功。</p> : <div className="static-resource-image">{/* oxlint-disable-next-line next/no-img-element */}<img src={document.preview} alt={path} onError={() => setFailed(true)} /></div> : <>
      <p>{document.display === 'text' ? controller&&document.target.role!=='mesh'?'JSON 原始文本':'OBJ 原始文本' : '原始二进制字节'} · {animation?'仅核验源身份与文件字节，未解码模型':controller&&document.target.role!=='mesh'?'未进行内容结构校验':'未解码模型'}{document.truncated ? document.display === 'text' ? ' · 仅显示前 64 KiB 文本' : ' · 仅显示前 256 字节' : ''}</p>
      <textarea readOnly aria-label="资源原始内容" value={document.preview || '空文件'} />
    </>}
  </section>;
}
