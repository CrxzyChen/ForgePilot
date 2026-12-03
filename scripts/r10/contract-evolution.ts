import { schemaPredecessor, typedPredecessor } from './current-contract-evolution.ts';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { digest } from './architecture-inventory.ts';
import evolution from '../../docs/design/ENGINE-CONTRACT-EVOLUTION.json' with { type: 'json' };
import ts from 'typescript';

function tokens(source: string) {
  // A raw scanner requires template-token rescans. Use the actual TypeScript
  // parser so `${...}` in existing semantic ID types cannot swallow later
  // declarations or turn a documentation comment into a string token.
  const tree = ts.createSourceFile(
    'contract.ts',
    source,
    ts.ScriptTarget.Latest,
    true,
  );
  const visit = (node: ts.Node): unknown => {
    const children: unknown[] = [];
    ts.forEachChild(node, (child) => {
      children.push(visit(child));
    });
    const text = (node as ts.Node & { text?: string }).text;
    return [
      node.kind,
      typeof text === 'string' && !ts.isSourceFile(node) ? text : null,
      ts.isVariableDeclarationList(node)
        ? node.flags & ts.NodeFlags.BlockScoped
        : null,
      ...children,
    ];
  };
  return visit(tree);
}

/** Compare the precise new light branches while retaining the original R10
 * predecessor for its historical declaration comparison. No wildcard waiver:
 * the exact source hash and every unchanged token/function are checked first. */
export function preservedTypedContractSource(
  path: string,
  content = readFileSync(path, 'utf8'),
  predecessor = false,
  reviewedPredecessor = false,
): {content:string;evolved:boolean;contract?:string;exactCurrentSha256?:string} {
  const actualSha = digest(Buffer.from(content));
  if (!predecessor && !reviewedPredecessor) {
    const prior = typedPredecessor(path, content);
    if (prior !== undefined) {
      const preceding = preservedTypedContractSource(path, prior, false, true);
      return { ...preceding, evolved: true, contract: 'docs/design/ADR0029-CURRENT-EVOLUTION.json', exactCurrentSha256: actualSha };
    }
  }
  const controller = !predecessor && evolution.entries.find(row => row.path === path && row.kind === 'ADD_NATIVE_CONTROLLER_RENDER_TYPE');
  if (controller) {
    assert.equal(actualSha, controller.afterSha256);
    assert.equal(digest(readFileSync(controller.beforeSnapshot)), controller.beforeSha256);
    const contract = JSON.parse(readFileSync(controller.contract, 'utf8'));
    assert.equal(contract.frozen, true);
    assert.deepEqual(contract.remainingDecisions, []);
    assert.equal(contract.typeAlias, 'RuntimeRenderSnapshot');
    assert.equal(contract.property, 'controller');
    const tree = ts.createSourceFile(path, content, ts.ScriptTarget.Latest, true);
    const aliases = tree.statements.filter((node): node is ts.TypeAliasDeclaration =>
      ts.isTypeAliasDeclaration(node) && node.name.text === contract.typeAlias);
    assert.equal(aliases.length, 1);
    const type = aliases[0]!.type;
    assert(ts.isTypeReferenceNode(type));
    assert.equal(type.typeName.getText(tree), 'RuntimeEnvelope');
    assert.equal(type.typeArguments?.length, 2);
    const literal = type.typeArguments![1]!;
    assert(ts.isTypeLiteralNode(literal));
    const members = literal.members.filter(member => member.name?.getText(tree) === contract.property);
    assert.equal(members.length, 1);
    const member = members[0]!;
    assert(ts.isPropertySignature(member));
    assert.equal(member.questionToken?.kind, ts.SyntaxKind.QuestionToken);
    assert(member.type);
    assert.deepEqual(tokens(member.type.getText(tree)), tokens(contract.propertyType));
    const prior = readFileSync(controller.beforeSnapshot, 'utf8');
    assert.deepEqual(tokens(content.slice(0,member.getStart(tree))+content.slice(member.end)), tokens(prior),
      'Only the explicit optional controller render payload is authorized');
    const preceding = preservedTypedContractSource(path, prior, true);
    return {...preceding,evolved:true,contract:controller.contract,exactCurrentSha256:actualSha};
  }
  const resident = evolution.entries.find(row => row.path === path
    && row.kind === 'ADD_SELECTED_ANIMATION_RESIDENT_BINDING_TYPE');
  if (resident) {
    assert.equal(actualSha,resident.afterSha256);
    assert.equal(digest(readFileSync(resident.beforeSnapshot)),resident.beforeSha256);
    const contract=JSON.parse(readFileSync(resident.contract,'utf8'));
    assert.equal(contract.frozen,true);
    assert.deepEqual(contract.remainingDecisions,[]);
    assert.equal(contract.typeAlias,'AnimationSceneBinding');
    assert.equal(contract.schemaVersion,'1.9.0');
    const tree=ts.createSourceFile(path,content,ts.ScriptTarget.Latest,true);
    const aliases=tree.statements.filter((node):node is ts.TypeAliasDeclaration=>
      ts.isTypeAliasDeclaration(node) && node.name.text===contract.typeAlias);
    assert.equal(aliases.length,1);
    const type=aliases[0]!.type;
    assert(ts.isIntersectionTypeNode(type));
    assert.equal(type.types.length,2);
    const wrapped=type.types[1]!;
    assert(ts.isParenthesizedTypeNode(wrapped));
    const union=wrapped.type;
    assert(ts.isUnionTypeNode(union));
    const selected=union.types.filter(branch=>ts.isTypeLiteralNode(branch) && branch.members.some(member=>
      ts.isPropertySignature(member) && member.name.getText(tree)==='schemaVersion'
      && member.type && ts.isLiteralTypeNode(member.type)
      && ts.isStringLiteral(member.type.literal) && member.type.literal.text==='1.9.0'));
    assert.equal(selected.length,1);
    assert.deepEqual(tokens(selected[0]!.getText(tree)),tokens(contract.branchType));
    const normalized=content.slice(0,union.getStart(tree))
      +union.types.filter(branch=>branch!==selected[0]).map(branch=>branch.getText(tree)).join(' | ')
      +content.slice(union.end);
    const prior=readFileSync(resident.beforeSnapshot,'utf8');
    assert.deepEqual(tokens(normalized),tokens(prior),
      'Only the exact1.9 immutable presenter branch is authorized; all preceding DTOs stay exact');
    return {content:prior,evolved:true,contract:resident.contract,exactCurrentSha256:actualSha};
  }
  const material = evolution.entries.find(
    (row) =>
      row.path === path && row.kind === 'ADD_NATIVE_MATERIAL_BINDING_TYPE',
  );
  if (material) {
    assert.equal(actualSha, material.afterSha256);
    assert.equal(
      digest(readFileSync(material.beforeSnapshot)),
      material.beforeSha256,
    );
    const contract = JSON.parse(readFileSync(material.contract, 'utf8'));
    assert.equal(contract.frozen, true);
    assert.deepEqual(contract.remainingDecisions, []);
    assert.equal(contract.typeAlias, 'RuntimeDrawableProjection');
    assert.equal(contract.property, 'materialBinding');
    assert.equal(contract.optional, true);
    assert.equal(
      contract.propertyType,
      "import('./native-material-binding.ts').NativeMaterialBinding",
    );
    const tree = ts.createSourceFile(
      path,
      content,
      ts.ScriptTarget.Latest,
      true,
    );
    const aliases = tree.statements.filter(
      (node): node is ts.TypeAliasDeclaration =>
        ts.isTypeAliasDeclaration(node) &&
        node.name.text === contract.typeAlias,
    );
    assert.equal(aliases.length, 1);
    const type = aliases[0]!.type;
    assert(ts.isTypeReferenceNode(type));
    assert.equal(type.typeName.getText(tree), 'Readonly');
    assert.equal(type.typeArguments?.length, 1);
    const literal = type.typeArguments![0]!;
    assert(ts.isTypeLiteralNode(literal));
    const members = literal.members.filter(
      (member) => member.name?.getText(tree) === contract.property,
    );
    assert.equal(members.length, 1);
    const member = members[0]!;
    assert(ts.isPropertySignature(member));
    assert.equal(member.questionToken?.kind, ts.SyntaxKind.QuestionToken);
    assert(member.type);
    assert.deepEqual(
      tokens(member.type.getText(tree)),
      tokens(contract.propertyType),
    );
    const normalized =
      content.slice(0, member.getStart(tree)) + content.slice(member.end);
    const prior = readFileSync(material.beforeSnapshot, 'utf8');
    assert.deepEqual(
      tokens(normalized),
      tokens(prior),
      'Only explicit optional material binding property is authorized',
    );
    content = prior;
  }
  const sprite = evolution.entries.find(
    (row) =>
      row.path === path && row.kind === 'ADD_NATIVE_SPRITE_ATLAS_UNITS_TYPE',
  );
  if (sprite) {
    assert.equal(digest(Buffer.from(content)), sprite.afterSha256);
    assert.equal(
      digest(readFileSync(sprite.beforeSnapshot)),
      sprite.beforeSha256,
    );
    const contract = JSON.parse(readFileSync(sprite.contract, 'utf8'));
    assert.equal(contract.frozen, true);
    assert.deepEqual(contract.remainingDecisions, []);
    assert.equal(contract.typeAlias, 'RuntimeDrawableProjection');
    assert.equal(contract.property, 'atlasRegionUnits');
    const tree = ts.createSourceFile(
      path,
      content,
      ts.ScriptTarget.Latest,
      true,
    );
    const aliases = tree.statements.filter(
      (node): node is ts.TypeAliasDeclaration =>
        ts.isTypeAliasDeclaration(node) &&
        node.name.text === contract.typeAlias,
    );
    assert.equal(aliases.length, 1);
    const type = aliases[0]!.type;
    assert(ts.isTypeReferenceNode(type));
    assert.equal(type.typeName.getText(tree), 'Readonly');
    assert.equal(type.typeArguments?.length, 1);
    const literal = type.typeArguments![0]!;
    assert(ts.isTypeLiteralNode(literal));
    const members = literal.members.filter(
      (member) => member.name?.getText(tree) === contract.property,
    );
    assert.equal(members.length, 1);
    const member = members[0]!;
    assert(ts.isPropertySignature(member));
    assert.equal(member.questionToken?.kind, ts.SyntaxKind.QuestionToken);
    assert.equal(contract.optional, true);
    assert.equal(contract.propertyType, "'pixels'");
    assert(member.type);
    assert.deepEqual(
      tokens(member.type.getText(tree)),
      tokens(contract.propertyType),
    );
    const normalized =
      content.slice(0, member.getStart(tree)) + content.slice(member.end);
    const prior = readFileSync(sprite.beforeSnapshot, 'utf8');
    assert.deepEqual(
      tokens(normalized),
      tokens(prior),
      'Only explicit optional sprite pixel-units property is authorized',
    );
    content = prior;
  }
  const entry = evolution.entries.find(
    (row) => row.path === path && row.kind === 'ADD_NATIVE_POINT_LIGHT_TYPE',
  );
  if (!entry) return { content, evolved: false };
  assert.equal(digest(Buffer.from(content)), entry.afterSha256);
  assert.equal(digest(readFileSync(entry.beforeSnapshot)), entry.beforeSha256);
  const contract = JSON.parse(readFileSync(entry.contract, 'utf8'));
  assert.equal(contract.frozen, true);
  assert.deepEqual(contract.remainingDecisions, []);
  const prior = readFileSync(entry.beforeSnapshot, 'utf8');
  const tree = ts.createSourceFile(path, content, ts.ScriptTarget.Latest, true);
  const beforeTree = ts.createSourceFile(
    path,
    prior,
    ts.ScriptTarget.Latest,
    true,
  );
  const alias = (source: ts.SourceFile, name: string) => {
    const matches = source.statements.filter(
      (node): node is ts.TypeAliasDeclaration =>
        ts.isTypeAliasDeclaration(node) && node.name.text === name,
    );
    assert.equal(matches.length, 1, name);
    return matches[0]!;
  };
  const old = alias(beforeTree, 'RuntimeLightProjection');
  const directional = alias(tree, 'RuntimeDirectionalLightProjection');
  const point = alias(tree, 'RuntimePointLightProjection');
  const union = alias(tree, 'RuntimeLightProjection');
  assert.deepEqual(
    tokens(directional.type.getText(tree)),
    tokens(old.type.getText(beforeTree)),
  );
  assert.deepEqual(
    tokens(point.type.getText(tree)),
    tokens(contract.pointType),
  );
  assert(ts.isUnionTypeNode(union.type));
  assert.deepEqual(
    union.type.types.map((type) => type.getText(tree)),
    ['RuntimeDirectionalLightProjection', 'RuntimePointLightProjection'],
  );
  let normalized = content;
  const replacements = [
    {
      start: directional.getStart(tree),
      end: directional.end,
      value: old.getText(beforeTree),
    },
    { start: point.getStart(tree), end: point.end, value: '' },
    { start: union.getStart(tree), end: union.end, value: '' },
  ].sort((a, b) => b.start - a.start);
  for (const replacement of replacements)
    normalized =
      normalized.slice(0, replacement.start) +
      replacement.value +
      normalized.slice(replacement.end);
  assert.deepEqual(
    tokens(normalized),
    tokens(prior),
    'Only the explicit point-light type addition is authorized',
  );
  return {
    content: prior,
    evolved: true,
    contract: entry.contract,
    exactCurrentSha256: material || sprite ? actualSha : entry.afterSha256,
  };
}

/** Exact narrow structural delta; no wildcard, baseline rewriting or PASS waiver. */
export function preservedSchemaSource(path: string, beforeSha: string, source?: Buffer, controllerPredecessor = false, partitionPredecessor = false, discoveryPredecessor = false, audioPredecessor = false, reviewedPredecessor = false): {source:string;evolved:boolean;contract?:string;exactCurrentSha256?:string} {
  const actual = source ?? readFileSync(path);
  if (!source) {
    const prior = schemaPredecessor(path, actual);
    if (prior) {
      const preceding = preservedSchemaSource(path, beforeSha, prior.bytes, false, false, false, false, true);
      return { ...preceding, source: prior.sha256 === beforeSha ? prior.path : preceding.source, evolved: true, contract: 'docs/design/ADR0029-CURRENT-EVOLUTION.json', exactCurrentSha256: digest(actual) };
    }
  }
  const scene = (!source || reviewedPredecessor) && evolution.entries.find(row => row.path === path && row.kind === 'ADD_SCENE_BEHAVIOR_DISCOVERY');
  if (scene) {
    assert.equal(path, 'schemas/game-sdk-description.schema.json');
    assert.equal(digest(actual), scene.afterSha256);
    const priorBytes = readFileSync(scene.beforeSnapshot);
    assert.equal(digest(priorBytes), scene.beforeSha256);
    const contract = JSON.parse(readFileSync(scene.contract, 'utf8'));
    assert.equal(contract.identity, 'n11-scene-behavior-discovery/1');
    assert.equal(contract.frozen, true);
    assert.deepEqual(contract.remainingDecisions, []);
    assert.deepEqual(scene.added, ['native-scene-composition/1', 'native-object-behavior/1']);
    assert.deepEqual(contract.capabilities, scene.added);
    assert.equal(scene.pointer, '/properties/operations/items/properties/requiredCapability/enum');
    const current = JSON.parse(actual.toString()), prior = JSON.parse(priorBytes.toString());
    const values = current.properties.operations.items.properties.requiredCapability.enum;
    for (const capability of scene.added!) {
      assert.equal(values.filter((value: string) => value === capability).length, 1);
      assert(!prior.properties.operations.items.properties.requiredCapability.enum.includes(capability));
    }
    current.properties.operations.items.properties.requiredCapability.enum = values.filter((value: string) => !scene.added!.includes(value));
    assert.deepEqual(current, prior, 'Only the two explicit N11 Scene/Behavior discovery capabilities may evolve');
    const preceding = preservedSchemaSource(path, beforeSha, priorBytes, false, false, false, true);
    return { ...preceding, evolved: true, contract: scene.contract, exactCurrentSha256: digest(actual) };
  }
  const audio = (!source || audioPredecessor) && evolution.entries.find(row => row.path === path && row.kind === 'ADD_PROJECT10_AUDIO2_DISCOVERY');
  if (audio) {
    assert.equal(path, 'schemas/game-sdk-description.schema.json');
    assert.equal(digest(actual), audio.afterSha256);
    const priorBytes = readFileSync(audio.beforeSnapshot);
    assert.equal(digest(priorBytes), audio.beforeSha256);
    const contract = JSON.parse(readFileSync(audio.contract, 'utf8'));
    assert.equal(contract.identity, 'r16-game-ui-audio/1');
    assert.equal(contract.frozen, true);
    assert.equal(contract.sdk.targetSelection.manifest, 'game-project/10');
    assert.equal(contract.sdk.targetSelection.audio, 'native-scene-audio/2');
    assert.equal(typeof audio.deliveryContract, 'string');
    const delivery = JSON.parse(readFileSync(audio.deliveryContract!, 'utf8'));
    assert.equal(delivery.identity, 'r16-ui-audio-delivery/1');
    assert.equal(delivery.frozen, true);
    assert.equal(delivery.versions.manifest, 'game-project/10');
    assert.equal(audio.manifestPointer, '/allOf/0/then/properties/manifestVersion/enum');
    assert.equal(audio.capabilityPointer, '/properties/operations/items/properties/requiredCapability/enum');
    assert.deepEqual(audio.added, ['game-project/10', 'native-scene-audio/2']);
    const current = JSON.parse(actual.toString()), prior = JSON.parse(priorBytes.toString());
    const manifests = current.allOf[0].then.properties.manifestVersion.enum;
    const capabilities = current.properties.operations.items.properties.requiredCapability.enum;
    assert.equal(manifests.filter((v: string) => v === 'game-project/10').length, 1);
    assert.equal(capabilities.filter((v: string) => v === 'native-scene-audio/2').length, 1);
    assert(!prior.allOf[0].then.properties.manifestVersion.enum.includes('game-project/10'));
    assert(!prior.properties.operations.items.properties.requiredCapability.enum.includes('native-scene-audio/2'));
    current.allOf[0].then.properties.manifestVersion.enum = manifests.filter((v: string) => v !== 'game-project/10');
    current.properties.operations.items.properties.requiredCapability.enum = capabilities.filter((v: string) => v !== 'native-scene-audio/2');
    assert.deepEqual(current, prior, 'Only the explicit R16 project10/audio2 discovery additions may evolve');
    const preceding = preservedSchemaSource(path, beforeSha, priorBytes, false, false, true);
    return { ...preceding, evolved: true, contract: audio.contract, exactCurrentSha256: digest(actual) };
  }
  const discovery = (!source || discoveryPredecessor) && evolution.entries.find(row=>row.path===path&&row.kind==='ADD_PROJECT9_DISCOVERY_MANIFEST');
  if(discovery){
    assert.equal(digest(actual),discovery.afterSha256);
    const priorBytes=readFileSync(discovery.beforeSnapshot);assert.equal(digest(priorBytes),discovery.beforeSha256);
    const contract=JSON.parse(readFileSync(discovery.contract,'utf8'));assert.equal(contract.identity,'r15-integration/1');
    assert.deepEqual(discovery.added,['game-project/9']);assert.equal(discovery.pointer,'/allOf/0/then/properties/manifestVersion/enum');
    const current=JSON.parse(actual.toString()),prior=JSON.parse(priorBytes.toString());
    const values=current.allOf[0].then.properties.manifestVersion.enum;
    assert.equal(values.filter((v:string)=>v==='game-project/9').length,1);
    assert(!prior.allOf[0].then.properties.manifestVersion.enum.includes('game-project/9'));
    current.allOf[0].then.properties.manifestVersion.enum=values.filter((v:string)=>v!=='game-project/9');
    assert.deepEqual(current,prior,'Only the explicit project9 discovery manifest admission may evolve');
    const preceding=preservedSchemaSource(path,beforeSha,priorBytes);
    return{...preceding,evolved:true,contract:discovery.contract,exactCurrentSha256:digest(actual)};
  }
  const partition = (!source || reviewedPredecessor) && evolution.entries.find(row => row.path === path && row.kind === 'ADD_NATIVE_CONTROLLER_PARTITION_SCHEMA');
  if(partition){
    assert.equal(digest(actual),partition.afterSha256);
    const priorBytes=readFileSync(partition.beforeSnapshot);assert.equal(digest(priorBytes),partition.beforeSha256);
    const contract=JSON.parse(readFileSync(partition.contract,'utf8'));assert.equal(contract.frozen,true);assert.equal(contract.identity,'r15-controller-partition/1');
    const current=JSON.parse(actual.toString()),prior=JSON.parse(priorBytes.toString());let count=0;
    const visit=(x:any)=>{if(!x||typeof x!=='object')return;
      if(x.properties?.version?.enum?.[0]==='native-controller-resources/1'&&x.properties.parts){
        assert.deepEqual(x.properties.version,{enum:['native-controller-resources/1','native-controller-resources/2']});
        const p=x.properties.parts;assert.equal(p.minItems,1);assert.equal(p.maxItems,4);assert.deepEqual(p.items.properties.cornerCount,{enum:[384,1536]});
        const four={properties:{parts:{minItems:4,maxItems:4,items:{properties:{cornerCount:{const:384}}},prefixItems:[0,384,768,1152].map(firstCorner=>({properties:{firstCorner:{const:firstCorner},cornerCount:{const:384}}}))}}};
        const one={properties:{parts:{minItems:1,maxItems:1,items:{properties:{firstCorner:{const:0},cornerCount:{const:1536}}}}}};
        assert.deepEqual(x.allOf,[{if:{properties:{version:{const:'native-controller-resources/1'}}},then:four,else:{oneOf:[one,four]}}]);
        x.properties.version={const:'native-controller-resources/1'};p.minItems=4;p.maxItems=4;p.items.properties.cornerCount={const:384};delete x.allOf;count++;
      }for(const v of Object.values(x))visit(v);
    };visit(current);assert.equal(count,1);assert.deepEqual(current,prior,'Only explicit1/4 controller partition catalog schema may evolve');
    const preceding=preservedSchemaSource(path,beforeSha,priorBytes,false,true);
    return{...preceding,evolved:true,contract:partition.contract,exactCurrentSha256:digest(actual)};
  }
  const carrier = (!source||partitionPredecessor) && evolution.entries.find(row => row.path === path && row.kind === 'ADD_SELECTED_ANIMATION_CARRIER_SCHEMA');
  if (carrier) {
    assert.equal(digest(actual),carrier.afterSha256);
    const priorBytes=readFileSync(carrier.beforeSnapshot);assert.equal(digest(priorBytes),carrier.beforeSha256);
    const contract=JSON.parse(readFileSync(carrier.contract,'utf8'));
    assert.equal(contract.frozen,true);assert.deepEqual(contract.remainingDecisions,[]);
    assert.equal(contract.schemaPointer,'/$defs/Drawable/properties/animation');
    const current=JSON.parse(actual.toString()),prior=JSON.parse(priorBytes.toString());
    assert.deepEqual(current.$defs.Drawable.properties.animation,contract.schemaProperty);
    assert.equal(current.$defs.Drawable.required.includes('animation'),false);
    delete current.$defs.Drawable.properties.animation;
    assert.deepEqual(current,prior,'Only explicit selected1.9 animation carrier schema is authorized');
    const preceding=preservedSchemaSource(path,beforeSha,priorBytes);
    return {...preceding,evolved:true,contract:carrier.contract,exactCurrentSha256:digest(actual)};
  }
  const controller = !controllerPredecessor && evolution.entries.find(row => row.path === path && row.kind === 'ADD_NATIVE_CONTROLLER_RENDER_SCHEMA');
  if (controller) {
    assert.equal(digest(actual),controller.afterSha256);
    const priorBytes=readFileSync(controller.beforeSnapshot);
    assert.equal(digest(priorBytes),controller.beforeSha256);
    const contract=JSON.parse(readFileSync(controller.contract,'utf8'));
    assert.equal(contract.frozen,true);assert.deepEqual(contract.remainingDecisions,[]);
    assert.equal(contract.schemaPointer,'/$defs/RenderSnapshot/allOf/1/properties/payload/properties/controller');
    const current=JSON.parse(actual.toString()),prior=JSON.parse(priorBytes.toString());
    const payload=current.$defs.RenderSnapshot.allOf[1].properties.payload;
    assert.deepEqual(payload.properties.controller,contract.schemaProperty);
    assert.equal(payload.required.includes('controller'),false);
    delete payload.properties.controller;
    assert.deepEqual(current,prior,'Only explicit optional controller payload schema is authorized');
    const preceding=preservedSchemaSource(path,beforeSha,priorBytes,true);
    return {...preceding,evolved:true,contract:controller.contract,exactCurrentSha256:digest(actual)};
  }
  let working = actual;
  const material = evolution.entries.find(
    (row) =>
      row.path === path && row.kind === 'ADD_NATIVE_MATERIAL_BINDING_SCHEMA',
  );
  if (material) {
    assert.equal(digest(actual), material.afterSha256);
    assert.equal(
      digest(readFileSync(material.beforeSnapshot)),
      material.beforeSha256,
    );
    const contract = JSON.parse(readFileSync(material.contract, 'utf8'));
    assert.equal(contract.frozen, true);
    assert.deepEqual(contract.remainingDecisions, []);
    assert.equal(path, 'schemas/runtime-projection.schema.json');
    assert.equal(
      contract.schemaPointer,
      '/$defs/Drawable/properties/materialBinding',
    );
    const current = JSON.parse(working.toString()),
      prior = JSON.parse(readFileSync(material.beforeSnapshot, 'utf8'));
    assert.deepEqual(
      current.$defs.Drawable.properties.materialBinding,
      contract.schemaProperty,
    );
    assert.deepEqual(contract.schemaProperty.required, [
      'mode',
      'alpha',
      'cutoff',
      'metallic',
      'roughness',
      'doubleSided',
    ]);
    assert.equal(contract.schemaProperty.additionalProperties, false);
    delete current.$defs.Drawable.properties.materialBinding;
    assert.deepEqual(
      current,
      prior,
      'Only explicit semantic material binding schema property is authorized',
    );
    working = readFileSync(material.beforeSnapshot);
  }
  const sprite = evolution.entries.find(
    (row) =>
      row.path === path && row.kind === 'ADD_NATIVE_SPRITE_ATLAS_UNITS_SCHEMA',
  );
  if (sprite) {
    assert.equal(digest(working), sprite.afterSha256);
    assert.equal(
      digest(readFileSync(sprite.beforeSnapshot)),
      sprite.beforeSha256,
    );
    const contract = JSON.parse(readFileSync(sprite.contract, 'utf8'));
    assert.equal(contract.frozen, true);
    assert.deepEqual(contract.remainingDecisions, []);
    assert.equal(path, 'schemas/runtime-projection.schema.json');
    assert.equal(
      contract.schemaPointer,
      '/$defs/Drawable/properties/atlasRegionUnits',
    );
    const current = JSON.parse(working.toString()),
      prior = JSON.parse(readFileSync(sprite.beforeSnapshot, 'utf8'));
    assert.deepEqual(
      current.$defs.Drawable.properties.atlasRegionUnits,
      contract.schemaProperty,
    );
    assert.deepEqual(contract.schemaProperty, { const: 'pixels' });
    delete current.$defs.Drawable.properties.atlasRegionUnits;
    assert.deepEqual(
      current,
      prior,
      'Only explicit sprite pixel-units schema property is authorized',
    );
    working = readFileSync(sprite.beforeSnapshot);
  }
  if (digest(working) === beforeSha)
    return sprite
      ? {
          source: sprite.beforeSnapshot,
          evolved: true,
          contract: sprite.contract,
          exactCurrentSha256: digest(actual),
        }
      : { source: path, evolved: false };
  const entry = evolution.entries.find((entry) => entry.path === path);
  assert(entry, `Unregistered schema change: ${path}`);
  assert.equal(entry.beforeSha256, beforeSha);
  assert.equal(digest(working), entry.afterSha256);
  assert.equal(digest(readFileSync(entry.beforeSnapshot)), beforeSha);
  if (entry.kind === 'ADD_NATIVE_POINT_LIGHT_PROJECTION') {
    const contract = JSON.parse(readFileSync(entry.contract, 'utf8'));
    assert.equal(contract.frozen, true);
    assert.deepEqual(contract.remainingDecisions, []);
    assert.equal(path, 'schemas/runtime-projection.schema.json');
    const prior = JSON.parse(readFileSync(entry.beforeSnapshot, 'utf8'));
    const current = JSON.parse(working.toString());
    assert.deepEqual(current.$defs.DirectionalLight, prior.$defs.Light);
    assert.deepEqual(current.$defs.PointLight, contract.pointSchema);
    assert.deepEqual(current.$defs.Light, {
      oneOf: [
        { $ref: '#/$defs/DirectionalLight' },
        { $ref: '#/$defs/PointLight' },
      ],
    });
    current.$defs.Light = prior.$defs.Light;
    delete current.$defs.DirectionalLight;
    delete current.$defs.PointLight;
    assert.deepEqual(
      current,
      prior,
      'Only the explicit point-light projection branch is authorized',
    );
    return {
      source: entry.beforeSnapshot,
      evolved: true,
      contract: entry.contract,
      exactCurrentSha256:
        material || sprite ? digest(actual) : entry.afterSha256,
    };
  }
  assert.equal(entry.kind, 'ADD_SELECTED_CAPABILITY_ENUM');
  assert.equal(
    entry.pointer,
    '/properties/operations/items/properties/requiredCapability/enum',
  );
  const contract = JSON.parse(readFileSync(entry.contract, 'utf8'));
  assert.equal(contract.frozen, true);
  assert.deepEqual(contract.remainingDecisions, []);
  const added = entry.added;
  assert(Array.isArray(added));
  assert.deepEqual(added, [contract.selection]);
  const prior = JSON.parse(readFileSync(entry.beforeSnapshot, 'utf8'));
  const current = JSON.parse(working.toString());
  const enumeration: string[] =
    current.properties.operations.items.properties.requiredCapability.enum;
  for (const value of added) {
    assert.equal(enumeration.filter((item) => item === value).length, 1);
    assert(
      !prior.properties.operations.items.properties.requiredCapability.enum.includes(
        value,
      ),
    );
  }
  current.properties.operations.items.properties.requiredCapability.enum =
    enumeration.filter((value) => !added.includes(value));
  assert.deepEqual(
    current,
    prior,
    'Only the explicit selected-capability enum addition is authorized',
  );
  return {
    source: entry.beforeSnapshot,
    evolved: true,
    contract: entry.contract,
    exactCurrentSha256: entry.afterSha256,
  };
}
