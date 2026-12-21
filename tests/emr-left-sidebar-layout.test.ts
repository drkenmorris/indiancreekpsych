import {expect,test} from 'vitest';
import {readFileSync} from 'node:fs';
// @ts-expect-error The repository's DOM fixtures do not include @types/jsdom.
import {JSDOM} from 'jsdom';

// Exercise the actual stylesheet cascade at the reported app-panel width and
// both sides of the breakpoint. This checks CSS rules, not rendered geometry.
function screenStyle(css:string,selector:string,width:number){
 const dom=new JSDOM('<!doctype html><style></style><div></div>');
 dom.window.document.querySelector('style')!.textContent=css;
 const declarations:Record<string,string>={};
 function applies(condition:string){
  if(/print/.test(condition))return false;
  const max=condition.match(/max-width\s*:\s*(\d+)px/),min=condition.match(/min-width\s*:\s*(\d+)px/);
  return (!max||width<=Number(max[1]))&&(!min||width>=Number(min[1]));
 }
 function visit(rules:any){for(const rule of Array.from(rules) as any[]){
  if(rule.media){if(applies(rule.conditionText))visit(rule.cssRules);}
  else if(rule.selectorText?.split(',').map((s:string)=>s.trim()).includes(selector)){
   for(const name of Array.from(rule.style) as string[])declarations[name]=rule.style.getPropertyValue(name);
  }
 }}
 visit(dom.window.document.styleSheets[0].cssRules);dom.window.close();return declarations;
}
const cases=[
 ['original workspace','public/emr-assets/style.css','.shell','.sidebar','.main'],
 ['shared EMR pages','app/emr/navigation/navigation.css','.emrPageBody','.emrPageSidebar','.emrPageContent'],
] as const;
for(const [name,file,body,sidebar,content] of cases){
 for(const width of [390,634,720,721,1280])test(`${name}: navigation remains a separate left column at ${width}px`,()=>{
  const css=readFileSync(file,'utf8'),layout=screenStyle(css,body,width),nav=screenStyle(css,sidebar,width),workspace=screenStyle(css,content,width);
  expect(layout.display).toBe('grid');
  expect(layout['grid-template-columns']).toMatch(/minmax\(0,\s*1fr\)/);
  expect(nav['overflow-y']).toBe('auto');
  expect(nav['max-height']||'none').toBe('none');
  expect(workspace.overflow||workspace['overflow-y']).toBe('auto');
 });
}
