import ts from 'typescript';
import assert from 'node:assert/strict';

/** Preserve Ajv control flow while emitting lint-clean static JavaScript.
 * Hoist its function-scoped vars before changing declarations, retain unused
 * context property reads via aliases, and never compile schemas at runtime. */
export function staticValidatorCode(code) {
 const ownMethods=[...code.matchAll(/const (\w+) = Object\.prototype\.hasOwnProperty;/gu)].map(match=>match[1]);
 for(const name of ownMethods){code=code.replace('const '+name+' = Object.prototype.hasOwnProperty;','const '+name+' = Object.hasOwn;').replaceAll(name+'.call(',name+'(');}
 const file=ts.createSourceFile('validator.js',code,ts.ScriptTarget.Latest,true,ts.ScriptKind.JS);
 const counts=new Map(),writes=new Set(),hoists=new Map(),bodyNames=new Map();
 const walk=(node,fn)=>{fn(node);ts.forEachChild(node,child=>walk(child,fn));};
 walk(file,node=>{
  if(ts.isFunctionDeclaration(node)){
   const names=new Set();walk(node.body,part=>{if(ts.isIdentifier(part)&&!(ts.isPropertyAssignment(part.parent)&&part.parent.name===part)&&!(ts.isPropertyAccessExpression(part.parent)&&part.parent.name===part))names.add(part.text);});bodyNames.set(node,names);
  }
  if(ts.isIdentifier(node)){
   const name=node.text;counts.set(name,(counts.get(name)??0)+1);
   const parent=node.parent;
   if((ts.isBinaryExpression(parent)&&parent.left===node&&parent.operatorToken.kind>=ts.SyntaxKind.FirstAssignment&&parent.operatorToken.kind<=ts.SyntaxKind.LastAssignment)
    ||((ts.isPrefixUnaryExpression(parent)||ts.isPostfixUnaryExpression(parent))&&(parent.operator===ts.SyntaxKind.PlusPlusToken||parent.operator===ts.SyntaxKind.MinusMinusToken)))writes.add(name);
  }
  if(ts.isVariableStatement(node)&&!(node.declarationList.flags&ts.NodeFlags.BlockScoped)){
   let owner=node.parent;while(owner&&!ts.isFunctionDeclaration(owner))owner=owner.parent;
   assert(owner,'Unexpected top-level var in static validator');
   const names=hoists.get(owner)??new Set();
   for(const declaration of node.declarationList.declarations){assert(ts.isIdentifier(declaration.name)&&declaration.initializer);names.add(declaration.name.text);}
   hoists.set(owner,names);
  }
 });
 const transformed=ts.transform(file,[context=>{
  const f=context.factory;
  const visit=node=>{
   if(ts.isExpressionStatement(node)&&ts.isStringLiteral(node.expression)&&node.expression.text==='use strict')return undefined; // ESM is already strict.
   if(ts.isFunctionDeclaration(node)){
    let body=ts.visitNode(node.body,visit);
    const names=hoists.get(node);
    if(names)body=f.updateBlock(body,[f.createVariableStatement(undefined,f.createVariableDeclarationList([...names].map(name=>f.createVariableDeclaration(name)),ts.NodeFlags.Let)),...body.statements]);
    return f.updateFunctionDeclaration(node,node.modifiers,node.asteriskToken,node.name,node.typeParameters,node.parameters.map(p=>ts.visitNode(p,visit)),node.type,body);
   }
   if(ts.isBindingElement(node)&&ts.isIdentifier(node.name)){
    let owner=node.parent;while(owner&&!ts.isFunctionDeclaration(owner))owner=owner.parent;
    if(!owner||bodyNames.get(owner).has(node.name.text))return ts.visitEachChild(node,visit,context);
    return f.updateBindingElement(node,node.dotDotDotToken,node.propertyName??node.name,f.createIdentifier('_'+node.name.text),node.initializer);
   }
   if(ts.isVariableStatement(node)){
    const declarations=node.declarationList.declarations;
    if(!(node.declarationList.flags&ts.NodeFlags.BlockScoped))return declarations.map(d=>f.createExpressionStatement(f.createAssignment(d.name,ts.visitNode(d.initializer,visit))));
    return declarations.map(d=>{
     assert(ts.isIdentifier(d.name),'Unexpected destructuring in static validator');
     const exported=node.modifiers?.some(m=>m.kind===ts.SyntaxKind.ExportKeyword);
     const name=!exported&&counts.get(d.name.text)===1?'_'+d.name.text:d.name.text;
     const declaration=f.updateVariableDeclaration(d,f.createIdentifier(name),d.exclamationToken,d.type,ts.visitNode(d.initializer,visit));
     return f.updateVariableStatement(node,node.modifiers,f.createVariableDeclarationList([declaration],d.initializer&&!writes.has(d.name.text)?ts.NodeFlags.Const:ts.NodeFlags.Let));
    });
   }
   return ts.visitEachChild(node,visit,context);
  };
  return root=>ts.visitNode(root,visit);
 }]);
 try{return ts.createPrinter({newLine:ts.NewLineKind.LineFeed}).printFile(transformed.transformed[0]);}
 finally{transformed.dispose();}
}
