import type { AssetGenerationCapability } from '../../../../contracts/commands/asset-jobs.ts';
import type { ProviderModelCatalog, ProviderModelDescriptor } from '../../../../settings/provider-model-catalog-service.ts';
export type GenerationToolId =
  | 'image'
  | 'video'
  | 'soundEffect'
  | 'music'
  | 'speechRecognition'
  | 'speechGeneration'
  | 'threeD';

export type GenerationToolDefinition = {
  id: GenerationToolId;
  label: string;
  description: string;
  modelKind: AssetGenerationCapability | null;
};

export const generationTools: GenerationToolDefinition[] = [
  {
    id: 'threeD',
    label: '3D 模型生成',
    description: '文字／单图生成模型，审核后导入。',
    modelKind: 'threeD',
  },
  {
    id: 'image',
    label: '图片生成',
    description: '角色、场景、贴图与 UI 素材。',
    modelKind: 'image',
  },
  {
    id: 'video',
    label: '视频生成',
    description: '过场动画、宣传片段与动态素材。',
    modelKind: null,
  },
  {
    id: 'soundEffect',
    label: '音效生成',
    description: '射击、碰撞、爆炸、UI 与环境音效。',
    modelKind: 'soundEffect',
  },
  {
    id: 'music',
    label: '音乐生成',
    description: '背景音乐、循环乐段与氛围音乐。',
    modelKind: 'music',
  },
  {
    id: 'speechRecognition',
    label: '语音识别',
    description: '将语音转为文本或时间轴。',
    modelKind: null,
  },
  {
    id: 'speechGeneration',
    label: '语音生成',
    description: '角色台词、旁白与系统播报。',
    modelKind: 'speechGeneration',
  },
];

export function providerDisplayName(providerId: string): string {
  if (providerId === 'tripo') return 'Tripo';
  if (providerId === 'openai') return 'OpenAI';
  if (providerId === 'aliyun-bailian') return '阿里云百炼';
  if (providerId === 'elevenlabs') return 'ElevenLabs';
  if (providerId === 'local-placeholder') return '本地测试';
  return providerId;
}

export function providerCatalogModels(
  catalog: ProviderModelCatalog | undefined,
  providerId: string,
  credentialId: string,
  capability: GenerationToolId,
): ProviderModelDescriptor[] {
  if (
    !catalog ||
    !['provider-api', 'documented-catalog'].includes(catalog.source) ||
    catalog.providerId !== providerId ||
    catalog.credentialId !== credentialId
  )
    return [];
  return catalog.models.filter((model) =>
    model.capabilities.includes(capability),
  );
}

export function providerCatalogTime(fetchedAt: string): string {
  const value = new Date(fetchedAt);
  return Number.isNaN(value.valueOf())
    ? fetchedAt
    : value.toLocaleString('zh-CN', {
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
      });
}
