# Original two-joint continuous strip

Generator: `scripts/fixtures/animation-chain-glb.ts` (`animationChainGlb`).
Created in this repository as an original mathematical test asset on 2026-09-15;
no downloaded geometry, textures, motion data or third-party license dependency.
Generation uses explicit constants, no wall clock, randomness or external input.

The indexed strip has ten control vertices at x = ±0.2 and y = 0, 0.75, 1,
1.25, 2 meters, eight triangles, UV0 and authored +Z normals. Root and elbow
form a parent-child skeleton. Elbow rests at (0,1,0), with inverse bind offset
(0,-1,0). Elbow weight is clamp((y-0.75)/0.5,0,1); root gets the remainder.
The middle row therefore exercises genuine 50/50 weighted continuous deformation.

A one-second clip translates root by (1,0.5,0), rotates elbow -60 degrees about Z
and scales elbow to (1.2,0.8,1). `animationChainPoint` independently evaluates the
closed-form weighted deformation, rather than calling production sampling or
skinning code. The GPU comparison covers all expanded draw vertices at ticks
0, 30, 60 with a 60 Hz clock. This is an analytic fixture, not a humanoid/art asset.

Reproduce:

- `node scripts/check-p48-animation-resource.ts --chain`
- Use its printed project directory with
  `node scripts/check-p48-viewport-animation.ts <project> --native`.
- Use its `packet.json` with `node scripts/check-p48-webgl-skinning.ts <packet>`.
- `node scripts/check-p48-animation-workbench.ts --chain`

These checks cover import/retained source and mapping, revision-bound preparation,
worker cancellation, current-source/publication rejection, actual GPU deformation,
Studio/native frame comparison and the real Studio import/binding UI. They do not
prove complex character rig coverage, skin authoring, retargeting, IK, morphs,
dynamic normal-map/outline/shadow parity or large-scale performance.


## 封闭体变体（2026-09-15）

`animationChainGlb(true)` 在每个原有 y 层创建矩形环：x=±0.2、z=±0.15，
五层共 20 个顶点，连接侧面并封闭两端。使用径向单位法线 (x/0.25,0,z/0.25)
作为确定性测试法线；端面也保留这组人工法线，不声称是美术生产法线。
骨架、逆绑定、混合权重和动作与平面版本相同；解析变形只改变 x/y，z 不变。
该变体用于验证具有背面的反向外壳描边；几何和材质均为原创程序生成，无外部资产。


法线图片变体：`animationChainGlb(false, modelPng(1,255,1,[218,128,218]))`
嵌入原创 1x1 RGBA8 PNG，以 GLB bufferView 图片和 normalTexture(scale=1)
引用。图片由既有独立 PNG 写入器生成；无外部版权或网络依赖。
