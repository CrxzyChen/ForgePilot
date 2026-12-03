import {createHash} from 'node:crypto';
import type ts from 'typescript';
import {getInstalledTypeScript} from './installed-typescript.ts';
import {ProjectError} from '../contracts/project.ts';
import type {ScriptModuleMap,ScriptSite} from '../contracts/script-debug.ts';

const hook = '__aigameSourceDebugPoint';
const digest = (s:string)=>createHash('sha256').update(s).digest('hex');
/** Instrument source statements, never evaluated watch expressions or reconstructed execution. */
export function compileScriptDebug(source:string,content:string):{code:string;map:ScriptModuleMap}{
 const t=getInstalledTypeScript(),sites:ScriptSite[]=[];
 const fail=(message:string):never=>{throw new ProjectError('SCRIPT_DEBUG_SOURCE',message,{source});};
 const bindingNames=(name:ts.BindingName):string[]=>t.isIdentifier(name)?[name.text]:name.elements.flatMap(e=>t.isOmittedExpression(e)?[]:bindingNames(e.name));
 const namesAt=(node:ts.Node)=>{
  const found=new Set<string>();
  const add=(name:ts.BindingName)=>bindingNames(name).forEach(n=>found.add(n));
  for(let p:ts.Node|undefined=node.parent;p&&!t.isSourceFile(p);p=p.parent){
   if(t.isBlock(p)||t.isCaseClause(p)||t.isDefaultClause(p))for(const s of p.statements){
    if(t.isVariableStatement(s))s.declarationList.declarations.forEach(d=>add(d.name));
    if(t.isFunctionDeclaration(s)&&s.name)found.add(s.name.text);
   }
   if(t.isFunctionLike(p)){
    p.parameters.forEach(v=>add(v.name));
    // var is function-scoped even when its declaration is in a nested block.
    const vars=(n:ts.Node)=>{if(n!==p&&t.isFunctionLike(n))return;if(t.isVariableDeclarationList(n)&&!(n.flags&t.NodeFlags.BlockScoped))n.declarations.forEach(d=>add(d.name));t.forEachChild(n,vars);};vars(p);
   }
   if(t.isForStatement(p)&&p.initializer&&t.isVariableDeclarationList(p.initializer))p.initializer.declarations.forEach(d=>add(d.name));
   if((t.isForOfStatement(p)||t.isForInStatement(p))&&t.isVariableDeclarationList(p.initializer))p.initializer.declarations.forEach(d=>add(d.name));
   if(t.isCatchClause(p)&&p.variableDeclaration)add(p.variableDeclaration.name);
  }
  if(found.size>64||[...found].some(n=>Buffer.byteLength(n)>128))fail('Visible bindings exceed the debug contract.');
  return [...found].sort();
 };
 const output=t.transpileModule(content,{fileName:source,reportDiagnostics:true,compilerOptions:{target:t.ScriptTarget.ES2022,module:t.ModuleKind.CommonJS,strict:true},transformers:{before:[context=>file=>{
  const check=(n:ts.Node)=>{if(t.isIdentifier(n)&&n.text===hook)fail('Reserved debugger binding in authored source.');t.forEachChild(n,check);};check(file);
  let functionDepth=0;
  const point=(n:ts.Node):ts.Statement=>{
   if(sites.length>=16384)fail('Debug site limit exceeded.');
   const pos=file.getLineAndCharacterOfPosition(n.getStart(file));
   let fn:ts.Node|undefined=n.parent;while(fn&&!t.isFunctionLike(fn))fn=fn.parent;
   const name=fn&&'name'in fn?(fn.name as ts.Node|undefined):undefined;const variables=namesAt(n);
   const site={id:sites.length+1,line:pos.line+1,column:pos.character+1,functionName:name?.getText(file)??'<anonymous>',variables};sites.push(site);
   if(Buffer.byteLength(site.functionName)>256)fail('Debug function name exceeds capacity.');
   const entries=variables.map(v=>t.factory.createArrayLiteralExpression([t.factory.createStringLiteral(v),t.factory.createArrowFunction(undefined,undefined,[],undefined,t.factory.createToken(t.SyntaxKind.EqualsGreaterThanToken),t.factory.createIdentifier(v))]));
   const values=t.factory.createArrowFunction(undefined,undefined,[],undefined,t.factory.createToken(t.SyntaxKind.EqualsGreaterThanToken),t.factory.createArrayLiteralExpression(entries));
   return t.factory.createExpressionStatement(t.factory.createCallExpression(t.factory.createIdentifier(hook),undefined,[t.factory.createStringLiteral(source),t.factory.createNumericLiteral(site.id),values]));
  };
  const isPosition=(s:ts.Statement)=>!t.isFunctionDeclaration(s)&&!t.isClassDeclaration(s)&&!t.isInterfaceDeclaration(s)&&!t.isTypeAliasDeclaration(s)&&!t.isEmptyStatement(s)&&!(t.isExpressionStatement(s)&&t.isStringLiteral(s.expression));
  const list=(items:ts.NodeArray<ts.Statement>)=>items.flatMap(s=>{const prefix=functionDepth&&isPosition(s)?[point(s)]:[];return [...prefix,t.visitNode(s,visit) as ts.Statement];});
  const body=(s:ts.Statement)=>t.isBlock(s)?t.visitNode(s,visit) as ts.Statement:t.factory.createBlock([point(s),t.visitNode(s,visit) as ts.Statement],true);
  const visit:ts.Visitor=(n)=>{
   if(t.isFunctionLike(n)&&'body'in n&&n.body){
    functionDepth++;
    const updated=t.isArrowFunction(n)&&!t.isBlock(n.body)
      ?t.factory.updateArrowFunction(n,n.modifiers,n.typeParameters,n.parameters,n.type,n.equalsGreaterThanToken,t.factory.createBlock([point(n.body),t.factory.createReturnStatement(t.visitNode(n.body,visit) as ts.Expression)],true))
      :t.visitEachChild(n,visit,context);
    functionDepth--;return updated;
   }
   if(t.isBlock(n))return t.factory.updateBlock(n,list(n.statements));
   if(t.isCaseClause(n))return t.factory.updateCaseClause(n,n.expression,list(n.statements));
   if(t.isDefaultClause(n))return t.factory.updateDefaultClause(n,list(n.statements));
   if(functionDepth&&t.isIfStatement(n))return t.factory.updateIfStatement(n,t.visitNode(n.expression,visit) as ts.Expression,body(n.thenStatement),n.elseStatement?body(n.elseStatement):undefined);
   if(functionDepth&&t.isForStatement(n))return t.factory.updateForStatement(n,t.visitNode(n.initializer,visit) as ts.ForInitializer|undefined,t.visitNode(n.condition,visit) as ts.Expression|undefined,t.visitNode(n.incrementor,visit) as ts.Expression|undefined,body(n.statement));
   if(functionDepth&&t.isForOfStatement(n))return t.factory.updateForOfStatement(n,n.awaitModifier,t.visitNode(n.initializer,visit) as ts.ForInitializer,t.visitNode(n.expression,visit) as ts.Expression,body(n.statement));
   if(functionDepth&&t.isForInStatement(n))return t.factory.updateForInStatement(n,t.visitNode(n.initializer,visit) as ts.ForInitializer,t.visitNode(n.expression,visit) as ts.Expression,body(n.statement));
   if(functionDepth&&t.isWhileStatement(n))return t.factory.updateWhileStatement(n,t.visitNode(n.expression,visit) as ts.Expression,body(n.statement));
   if(functionDepth&&t.isDoStatement(n))return t.factory.updateDoStatement(n,body(n.statement),t.visitNode(n.expression,visit) as ts.Expression);
   return t.visitEachChild(n,visit,context);
  };
  return t.visitNode(file,visit) as ts.SourceFile;
 }]}});
 if(output.diagnostics?.some(d=>d.category===t.DiagnosticCategory.Error))fail('TypeScript emission failed; use ordinary source diagnostics.');
 return {code:output.outputText,map:{source,sourceHash:digest(content),codeHash:digest(output.outputText),sites}};
}
