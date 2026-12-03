export const MATERIAL_GENERATION_CHANNELS = {
  baseColorTexture: '底色',
  emissiveTexture: '自发光',
  normalTexture: '法线',
  metallicRoughnessTexture: '金属度/粗糙度',
  occlusionTexture: '遮蔽',
} as const;
export type MaterialGenerationChannel =
  keyof typeof MATERIAL_GENERATION_CHANNELS;
export function materialGenerationRequest(
  path: string,
  name: string,
  channel: MaterialGenerationChannel,
) {
  const specification = {
    baseColorTexture: '生成纯底色纹理，不烘焙定向光、高光或投影。',
    emissiveTexture: '生成自发光颜色纹理；不发光区域用黑色，不烘焙泛光。',
    normalTexture:
      '生成切线空间法线纹理，遵循 glTF/OpenGL +Y 约定；平面为 RGB(128,128,255)。不要输出带光照的外观图。需检查方向与数值，生成图不能视为可靠的几何烘焙结果。',
    metallicRoughnessTexture:
      '生成打包数据纹理：G=粗糙度、B=金属度，R 不参与本通道采样；不是可见颜色图。需逐通道检查，不能将普通灰度外观直接当打包结果。',
    occlusionTexture:
      '生成遮蔽数据纹理：R=遮蔽，白色无遮挡，黑色全遮挡；不要加入定向光或高光。需检查与实际模型几何是否一致。',
  }[channel];
  if (!specification) throw new Error('不支持的材质贴图通道。');
  const stem =
    path
      .split('/')
      .at(-1)!
      .replace(/\.material\.json$/i, '')
      .replace(/[^a-zA-Z0-9_-]/g, '-')
      .replace(/^[^a-zA-Z0-9]+/, '')
      .slice(0, 60) || 'material';
  return {
    kind: 'image' as const,
    outputName: `${stem}-${channel}.png`.toLowerCase(),
    prompt: `为项目材质「${name}」（${path}）制作${MATERIAL_GENERATION_CHANNELS[channel]}贴图。\n${specification}\n输出单张 PNG 纹理，不要文字、边框、拼贴或展示场景。遵循项目美术规范；如果需要 UV 定位，应先提供 UV 布局参考，不要臆造部件分区。\n完成后在 Studio 审阅候选，应用资源导入 ChangeSet，再回到该材质选择注册后的图片并保存。`,
  };
}
