
//Some function to process source 

import * as acorn from './prebuilt/acorn'
import * as acornWalk from './prebuilt/acorn-walk'
import { Task, assert, requirejs, throwIfAbortError } from 'partic2/jsutils1/base';
import type { PxseedStatus } from 'pxseedBuildScript/buildlib';
import {console} from 'pxseedBuildScript/util'

const __name__=requirejs.getLocalRequireModule(require);

export class JsSourceReplacePlan{
    plan:{start:number,end:number,newString:string,priority?:number}[]=[];
    parsedAst?:acorn.Program
    constructor(public source:string){
    }
    ast(){
        if(this.parsedAst==undefined){
            this.parsedAst=acorn.parse(this.source,acorn.defaultOptions);
        }
        return this.parsedAst;
    }
    apply():string{
        let modified:string[]=[];
        let start=0;
        this.plan.sort((a,b)=>{
            if(a.start===b.start && a.end===b.end){
                //Same range (normally two insertions at the same position): order by priority first,
                //and keep the push order when the priority is equal. A larger priority is emitted
                //later, so that a closing text can stay outside of an earlier insertion.
                return (a.priority??0)-(b.priority??0);
            }else if(a.end<=b.start){
                return -1;
            }else if(a.start>=b.end){
                return 1;
            }else{
                throw new Error('Invaid params:plan');
            }
        });
        this.plan.forEach(plan=>{
            modified.push(this.source.substring(start,plan.start));
            modified.push(plan.newString);
            start=plan.end
        });
        modified.push(this.source.substring(start));
        return modified.join('');
    }
}


//XXX:Support top most await?

//Skip whitespace and comments, used to locate the real start/end of an expression body.
function skipWhitespaceAndComments(source:string,pos:number){
    while(pos<source.length){
        let c=source[pos];
        if(c===' '||c==='\t'||c==='\r'||c==='\n'||c==='\f'||c==='\v'||c==='\u00a0'||c==='\ufeff'){
            pos++;
        }else if(c==='/' && source[pos+1]==='/'){
            let end=source.indexOf('\n',pos+2);
            pos=(end<0)?source.length:end+1;
        }else if(c==='/' && source[pos+1]==='*'){
            let end=source.indexOf('*/',pos+2);
            pos=(end<0)?source.length:end+2;
        }else{
            break;
        }
    }
    return pos;
}

//'async () => expr' has no block statement, but it still needs enter/exit hook.
//Returns the range that covers the expression body together with the parentheses wrapping it
//(e.g. '({a:1})'), or null if the range can not be determined safely.
function getExpressionBodyRange(source:string,bodyStart:number,bodyEnd:number){
    //The '=>' right before the body is the arrow's own one. Any '=>' inside params is before it.
    let arrowPos=source.lastIndexOf('=>',bodyStart-1);
    if(arrowPos<0)return null;
    let p=skipWhitespaceAndComments(source,arrowPos+2);
    let start=p;
    let openCount=0;
    while(p!==bodyStart && source[p]==='('){
        openCount++;
        p=skipWhitespaceAndComments(source,p+1);
    }
    if(p!==bodyStart)return null;
    if(openCount===0)return {start:bodyStart,end:bodyEnd};
    //The wrapping parentheses must not be closed inside the body. Otherwise the '(' before the body
    //belongs to the body itself (e.g. '(foo)(x)') and can not be used as wrapper.
    let depth=0;
    for(let i=bodyStart;i<bodyEnd;i++){
        if(source[i]==='('){
            depth++;
        }else if(source[i]===')'){
            depth--;
            if(depth<0)return null;
        }
    }
    let end=bodyEnd;
    for(let n=0;n<openCount;n++){
        end=skipWhitespaceAndComments(source,end);
        if(source[end]!==')')return null;
        end++;
    }
    return {start,end};
}

function addAsyncEnterExitHook(node:acorn.FunctionDeclaration|acorn.FunctionExpression|acorn.ArrowFunctionExpression|
        acorn.AnonymousFunctionDeclaration,
    replacePlan:JsSourceReplacePlan){
    if(node.async!==true)return;
    let enterHook=`Promise.__onAsyncEnter();try{`;
    if(node.body.type==='BlockStatement'){
        if(!(replacePlan.source.substring(node.body.start+1,node.body.start+1+enterHook.length)===enterHook)){
            replacePlan.plan.push({
                start:node.body.start+1,
                end:node.body.start+1,
                newString:enterHook
            });
            replacePlan.plan.push({
                start:node.body.end-1,
                end:node.body.end-1,
                newString:`}finally{Promise.__onAsyncExit();}`
            })
        }
    }else if(node.type==='ArrowFunctionExpression'){
        //Wrap the expression body into a block, otherwise the await inside it is hooked by
        //'Promise.__onAwait' without a matching enter/exit, and the async stack depth is unbalanced.
        let range=getExpressionBodyRange(replacePlan.source,node.body.start,node.body.end);
        if(range==null)return;
        replacePlan.plan.push({
            start:range.start,
            end:range.start,
            newString:`{${enterHook}return (`
        });
        replacePlan.plan.push({
            start:range.end,
            end:range.end,
            newString:`);}finally{Promise.__onAsyncExit();}}`,
            //Must be emitted after the await hook's ')', because both are inserted at the same offset.
            priority:1
        });
    }
}


export function addAsyncHook(replacePlan:JsSourceReplacePlan){
    let result=replacePlan.ast();
    acornWalk.ancestor(result,{
        FunctionDeclaration(node,state,ancestors){
            addAsyncEnterExitHook(node,replacePlan);
        },
        ArrowFunctionExpression(node,state,ancestors){
            addAsyncEnterExitHook(node,replacePlan);
        },
        FunctionExpression(node,state,ancestors){
            addAsyncEnterExitHook(node,replacePlan);
        },
        AwaitExpression(node,state,ancestors){
            let awaitHook='Promise.__onAwait(';
            if(!(replacePlan.source.substring(node.argument.start,node.argument.start+awaitHook.length)===awaitHook)){
                replacePlan.plan.push({
                    start:node.argument.start,
                    end:node.argument.start,
                    newString:' '+awaitHook
                });
                replacePlan.plan.push({
                    start:node.argument.end,
                    end:node.argument.end,
                    newString:')'
                });
            }
        },
        ForOfStatement(node,state,ancestor){
            if(node.await===true){
                //The implicit await of 'for await' happens on every 'next' call. Wrap the iterable
                //so that each of them goes through '__onAwait'.
                replacePlan.plan.push({
                    start:node.right.start,
                    end:node.right.start,
                    newString:'Promise.__onAsyncIter('
                });
                replacePlan.plan.push({
                    start:node.right.end,
                    end:node.right.end,
                    newString:')',
                    //Must stay outside of the await hook inside the iterable expression.
                    priority:1
                })
            }
        }
    });
}

import {setupAsyncHook} from './jsutils2'


export {setupAsyncHook}

export async function ensureModuleImported(replacePlan:JsSourceReplacePlan,moduleName:string){
    //Only support top most AMD declare
    for(let t1 of replacePlan.ast().body){
        if(t1.type==='ExpressionStatement' && t1.expression.type==='CallExpression' &&
            t1.expression.callee.type==='Identifier' && t1.expression.callee.name==='define'
        ){
            let t2=t1.expression.arguments;
            let t3=t2[0].type==='ArrayExpression'?t2[0]:t2[1];
            let deps=JSON.parse(replacePlan.source.substring(t3.start,t3.end)) as string[];
            if(!deps.includes(moduleName)){
                deps.push(moduleName)
                replacePlan.plan.push({start:t3.start,end:t3.end,newString:JSON.stringify(deps)});
            }
        }
    }
}

//Insert 'async' before the key of an object/class method. A method's function node starts at its
//'(' instead of the key, so inserting at node.start would produce illegal syntax like
//'foo async (){}'. Computed keys and generator methods need the '[' / '*' position instead.
function addAsyncToMethodKey(node:acorn.Property|acorn.MethodDefinition,replacePlan:JsSourceReplacePlan){
    let source=replacePlan.source;
    let pos=node.key.start;
    if(node.computed){
        //The '[' wrapping a computed key is before key.start.
        let p=pos-1;
        while(p>=node.start && source[p]!=='[')p--;
        if(p>=node.start)pos=p;
    }
    //A generator method like '*foo(){}' has the '*' before the key.
    let p=pos-1;
    while(p>=node.start && /\s/.test(source[p]))p--;
    if(p>=node.start && source[p]==='*')pos=p;
    replacePlan.plan.push({
        start:pos,
        end:pos,
        newString:'async '
    });
}

export async function addAutoAsyncAwait(replacePlan:JsSourceReplacePlan,initDirective?:any){
    let sast=replacePlan.ast();
    function ensureFunctionAsync(node:acorn.FunctionDeclaration|acorn.FunctionExpression|acorn.ArrowFunctionExpression|
        acorn.AnonymousFunctionDeclaration,
    ancestors:acorn.AnyNode[],replacePlan:JsSourceReplacePlan){
        if(node.async)return;
        let parent=ancestors.at(-2);
        if(node.type==='FunctionExpression' && parent!=undefined){
            if(parent.type==='Property'){
                if(parent.kind!=='init'){
                    //Getter/setter can not be async.
                    return;
                }
                if(parent.method){
                    //Object method shorthand: 'foo(){}' -> 'async foo(){}'.
                    addAsyncToMethodKey(parent,replacePlan);
                    return;
                }
            }else if(parent.type==='MethodDefinition'){
                if(parent.kind!=='method'){
                    //Constructor/getter/setter can not be async.
                    return;
                }
                //Class method: 'foo(){}' -> 'async foo(){}'.
                addAsyncToMethodKey(parent,replacePlan);
                return;
            }
        }
        replacePlan.plan.push({
            start:node.start,
            end:node.start,
            newString:' async '
        })
    }
    function ensureFunctionCallAwait(node:acorn.CallExpression|acorn.ImportExpression,ancestors:acorn.Node[],
    replacePlan:JsSourceReplacePlan){
        if(ancestors.at(-2)?.type!=='AwaitExpression'){
            replacePlan.plan.push({
                start:node.start,
                end:node.start,
                newString:'(await '
            });
            replacePlan.plan.push({
                start:node.end,
                end:node.end,
                newString:')'
            });
        }
    }
    acornWalk.ancestor(sast,{
        FunctionDeclaration(node,state,ancestors){
            if(state.at(-1).autoAsync===true){
                ensureFunctionAsync(node,ancestors,replacePlan);
            }
        },
        ArrowFunctionExpression(node,state,ancestors){
            if(state.at(-1).autoAsync===true){
                ensureFunctionAsync(node,ancestors,replacePlan);
            }
        },
        FunctionExpression(node,state,ancestors){
            if(state.at(-1).autoAsync===true){
                ensureFunctionAsync(node,ancestors,replacePlan);
            }
        },
        CallExpression(node,state,ancestors){
            if(node.callee.type=='Identifier' && node.callee.name==='__transpile__' && node.arguments.length===2){
                //skip
            }else if(state.at(-1).autoAsync===true){
                ensureFunctionCallAwait(node,ancestors,replacePlan)
            }
        },
        ImportExpression(node,state,ancestors){
            if(state.at(-1).autoAsync===true){
                ensureFunctionCallAwait(node,ancestors,replacePlan)
            }
        },
        ForOfStatement(node,state,ancestors){
            if(state.at(-1).autoAsync===true){
                if(!node.await){
                    replacePlan.plan.push({
                        start:node.start+3,
                        end:node.start+3,
                        newString:' await'
                    })
                }
            }
        }
    },{
        ...acornWalk.base,
        CallExpression:(node,state,walk)=>{
            if(node.callee.type=='Identifier' && node.callee.name==='__transpile__' && node.arguments.length===2){
                let directive={...state.at(-1),...(new Function('return '+replacePlan.source.substring(node.arguments[0].start,node.arguments[0].end))())};
                state.push(directive);
                walk(node.arguments[1],state);
                state.pop();
            }else{
                acornWalk.base.CallExpression?.(node,state,walk);
            }
        }
    },[initDirective??{}])
}

type OutputFileState={
    //mtime of the file version which has been processed.
    mtime:number,
    //Loaders which have already processed this file version.
    loaders:string[]
};

//Shared incremental state of the output files. All loaders write into it, so a file written by one
//loader will not be treated as 'changed' by the other one on the next build.
const outputFileStateKey=__name__+'.outputFileState';

async function processOutputFiles(dir:string,config:{include?:string[],exclude?:string[]},status:PxseedStatus,
    loaderName:string,transform:(replacePlan:JsSourceReplacePlan)=>void){
    const {sourceDir,outputDir}=await import('pxseedBuildScript/loaders');
    const { getNodeCompatApi,simpleGlob }=await import('pxseedBuildScript/util');
    const {fs,path}=await getNodeCompatApi();
    let packageOutput=outputDir+'/'+dir.substring(sourceDir.length+1);
    let include=config.include??['**/*.js'];
    let fileStates:Record<string,OutputFileState>=status.loadersData[outputFileStateKey]??{};
    for(let file1 of await simpleGlob(include,{cwd:packageOutput,exclude:config.exclude})){
        let fpath=path.join(packageOutput,file1);
        let mtime=(await fs.stat(fpath)).mtime.getTime();
        let state=fileStates[file1];
        if(state!=undefined && state.mtime===mtime && state.loaders.includes(loaderName)){
            //Unchanged, and this loader has already processed this version of the file.
            continue;
        }
        console.info(loaderName+':',file1);
        let source=new TextDecoder().decode(await fs.readFile(fpath));
        let replacePlan=new JsSourceReplacePlan(source);
        replacePlan.parsedAst=acorn.parse(source,{allowAwaitOutsideFunction:true,ecmaVersion:'latest',allowReturnOutsideFunction:true});
        transform(replacePlan);
        let modified=replacePlan.apply();
        //Keep the loaders of the same file version, so that a file written by another loader
        //will not make this loader process it again.
        let processedBy=(state!=undefined && state.mtime===mtime)?state.loaders.slice():[];
        if(!processedBy.includes(loaderName)){
            processedBy.push(loaderName);
        }
        if(modified===source){
            //Nothing changed, keep mtime to avoid triggering other loaders.
            fileStates[file1]={mtime,loaders:processedBy};
        }else{
            await fs.writeFile(fpath,new TextEncoder().encode(modified));
            fileStates[file1]={mtime:(await fs.stat(fpath)).mtime.getTime(),loaders:processedBy};
        }
    }
    status.loadersData[outputFileStateKey]=fileStates;
}

export async function addAsyncHookPxseedLoader(dir:string,config:{include?:string[],exclude?:string[]},status:PxseedStatus){
    await processOutputFiles(dir,config,status,'addAsyncHook',replacePlan=>addAsyncHook(replacePlan));
}

export async function addAutoAsyncAwaitPxseedLoader(dir:string,config:{include?:string[],exclude?:string[]},status:PxseedStatus){
    await processOutputFiles(dir,config,status,'addAutoAsyncAwait',replacePlan=>addAutoAsyncAwait(replacePlan));
}