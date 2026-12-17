
import {PxseedConfig, PxseedStatus, cleanBuildStatus, getWWWLastBuildTime, processDirectory, sourceDir} from 'pxseedBuildScript/buildlib'
import {defaultHttpClient, getWWWRoot, kvStore, lifecycle, path} from 'partic2/jsutils1/webutils'
import {ArrayBufferConcat, ArrayWrap2, GenerateRandomString, GetCurrentTime, Task, assert, future, logger, requirejs, sleep, throwIfAbortError} from 'partic2/jsutils1/base'
import { getNodeCompatApi, __internal__ as utilsi, withConsole } from 'pxseedBuildScript/util';
import { defaultFileSystem, ensureDefaultFileSystem, getSimpleFileSysteNormalizedWWWRoot } from 'partic2/CodeRunner/JsEnviron';
import { NotebookFileData, runNotebook } from 'partic2/JsNotebook/workerinit';
import { easyCallRemoteJsonFunction, getPersistentRegistered, ServerHostRpcName, ServerHostWorker1RpcName } from 'partic2/pxprpcClient/registry';
import {defaultGitClient, fetchPackage, __internal__ as pkgfetcheri} from './pkgfetcher'
import { newCodeCellListData } from 'partic2/CodeRunner/CodeContext';

export let __name__=requirejs.getLocalRequireModule(require);

let log=logger.getLogger(__name__);

export let listener={
    onBuild:new Array<{module:string,func:string}>(),
    onInstall:new Array<{module:string,func:string}>(),
    onUninstall:new Array<{module:string,func:string}>(),
}

declare let define:any

define('buffer',['partic2/packageManager/prebuilt/buffer'],function(buffer:any){return buffer;})


async function copyFilesNewer(destDir:string,srcDir:string,ignore?:(name:string,path:string)=>boolean,maxDepth?:number){
    if(maxDepth==undefined){
        maxDepth=20;
    }
    if(maxDepth==0){
        return;
    }
    const {fs,path}=await getNodeCompatApi()
    await fs.mkdir(destDir,{recursive:true});
    let children=await fs.readdir(srcDir,{withFileTypes:true});
    try{
        await fs.access(destDir)
    }catch(e){
        await fs.mkdir(destDir,{recursive:true});
    }
    for(let t1 of children){
        if(ignore!=undefined && ignore(t1.name,srcDir+'/'+t1.name)){
            continue;
        }
        if(t1.isDirectory()){
            await copyFilesNewer(path.join(destDir,t1.name),path.join(srcDir,t1.name),ignore,maxDepth-1);
        }else{
            let dest=path.join(destDir,t1.name);
            let src=path.join(srcDir,t1.name);
            let needCopy=false;
            try{
                let dfile=await fs.stat(dest);
                let sfile2=await fs.stat(src);
                if(dfile.mtimeMs<sfile2.mtimeMs){
                    needCopy=true;
                }
            }catch(e){
                needCopy=true;
            }
            if(needCopy){
                await fs.mkdir(path.dirname(dest),{recursive:true});
                await fs.copyFile(src,dest);
            }
        }
    }
}

export let pxseedCorePackagesNames=new Set([
    "pxprpc","pxseedBuildScript","pxseedServer2023","partic2/CodeRunner","partic2/JsNotebook","partic2/jsutils1","partic2/nodehelper",
    "partic2/pComponentUi","partic2/packageManager","partic2/pxprpcBinding","partic2/pxprpcClient",
    "partic2/pxseedMedia1","partic2/tjshelper"
]);

let corePackFiles=[
    ['copysource'],
    ['npmdeps'],
    ['pxseed-cli'],
    ['script'],
    ['source','.gitignore'],
    ['source','tsconfig.base.json'],
    ...Array.from(pxseedCorePackagesNames).map(t1=>['source',...t1.split('/')])
];

export async function UpgradeCorePackages(){
    const {fs,path,wwwroot}=await getNodeCompatApi()
    let pxseedCorePath=path.join(wwwroot,'..');
    let err:Error|null=null;
    try{
        await pkgfetcheri.upgradeGitPackage(pxseedCorePath);
    }catch(e:any){
        log.info('UpgradeCorePackages:git pull failed with '+e.toString());
        err=e;
    }
    if(err!=null){
        err=null;
        let gitcache=path.join(wwwroot,__name__,'/corepkg-gitcache');
        try{
            await fs.rm(gitcache,{recursive:true});
        }catch(err){};
        let repoInfos=await getRepoInfoFromPkgName('partic2/CorePackages');
        let fetchDone=false;
        for(let url of repoInfos.urls){
            try{
                await pkgfetcheri.fetchGitPackageFromUrl(url,gitcache);
                fetchDone=true;
                break
            }catch(e:any){
                log.info('UpgradeCorePackages:Fetch failed for url '+url+','+e.toString())
            }
        }
        log.info('UpgradeCorePackages:Fetch successfully.');
        if(fetchDone){
            try{
                await fs.rm(path.join(pxseedCorePath,'.git'),{recursive:true});
            }catch(err){};
            await copyFilesNewer(path.join(pxseedCorePath,'.git'),path.join(gitcache,'.git'),undefined,30);
            let git=await import('./prebuilt/isomorphic-git');
            await git.checkout({...await defaultGitClient.get(),dir:pxseedCorePath,force:true});
            await fs.rm(gitcache,{recursive:true});
        }else{
            log.error('Fetch failed for all url.');
            throw new Error('UpgradeCorePackages:Fetch failed for all url');
        }
    }
    if(err===null){
        await copyFilesNewer(path.join(pxseedCorePath,'www'),path.join(pxseedCorePath,'copysource'),undefined,30);
        for(let t1 of corePackFiles){
            if(t1[0]==='source'){
                let joinedPath=path.join(pxseedCorePath,...t1);
                let t2=await fs.stat(joinedPath);
                if(t2.isDirectory()){
                    try{
                        await processDirectory(joinedPath)
                    }catch(err:any){
                        log.error('processDirectory failed with '+err.toString());
                    }
                }
            }
        }
        try{
            await RepositoriesRegistry.updateScopeRepo('partic2',builtinPartic2Repos)
        }catch(err:any){
            log.error('UpgradeCorePackages:updateScopeRepo failed with '+err.toString());
        }
        
    }
    try{
        await updatePackagesDatabase();
    }catch(err){}
}

export interface PackageManagerConfig{
    //provide webui entry
    webui?:{
        entry:string,
        icon?:string,
        label:string
    },
    onInstalled?:{
        module:string,
        //type installHandlerFunc=(moduleName:string)=>void
        func:string
    },
    onServerStartup?:{
        module:string,
        //type serverStartupHandler=()=>void
        func:string
    },
    onWebuiStartup?:{
        module:string,
        //type webuiStartupHandler=()=>void, this function will run in web scope.
        func:string
    },
    dependencies?:string[],
    repositories?:{
        [name:string]:string[]
    }
}



let pkgdbName=__name__+'/pkgdb';

function getPMConfigFromPcfg(config:PxseedConfig):PackageManagerConfig|null{
    if(config.extra && (__name__ in config.extra)){
        return config.extra[__name__];
    }else{
        return null;
    }
}

interface RepoConfig{
    version:number
    repositories?:{
        scope?:{[name:string]:string[]}
    }
};

let builtinPartic2Repos=[
    'https://gitee.com/partic/pxseed-${subname}.git',
    'https://cnb.cool/partic2/pxseed-${subname}.git',
    'https://github.com/partic2/pxseed-${subname}.git'
];
let initRepoConfig:RepoConfig={
    version:1,
    repositories:{scope:{
        'partic2':builtinPartic2Repos
    }}
}
export let RepositoriesRegistry={
    ensureRepoCfg:async function(){
        let pkgdb=await kvStore(pkgdbName);
        let repoCfg=await pkgdb.getItem('repo') as RepoConfig|null;
        if(repoCfg==null){
            repoCfg=initRepoConfig;
            await pkgdb.setItem('repo',repoCfg);
        }
        assert(repoCfg.version<=1,'version not support');
        if(repoCfg.repositories==undefined){
            repoCfg.repositories=initRepoConfig.repositories
        }
        if(repoCfg.repositories!.scope==undefined){
            repoCfg.repositories!.scope=initRepoConfig.repositories?.scope;
        }
        await pkgdb.setItem('repo',repoCfg);
        return repoCfg;
    },
    getScopeRepo:async function(scopeName:string){
        let repoCfg=await this.ensureRepoCfg();
        return await repoCfg.repositories?.scope?.[scopeName]
    },
    setScopeRepo:async function(scopeName:string,repos:string[]){
        let repoCfg=await this.ensureRepoCfg();
        repoCfg.repositories!.scope![scopeName]=repos;
        let pkgdb=await kvStore(pkgdbName);
        await pkgdb.setItem('repo',repoCfg);
    },
    updateScopeRepo:async function(scopeName:string,repos:string[]){
        //!repo remove from repos
        let cur=new Set(await RepositoriesRegistry.getScopeRepo(scopeName)??[]);
        for(let t1 of repos){
            let repoFlags=t1.charAt(0);
            if(!['!'].includes(repoFlags)){
                repoFlags=''
            }else{
                t1=t1.substring(1);
            }
            if(repoFlags==='!'){
                cur.delete(t1);
            }else{
                cur.add(t1);
            }
        }
        await RepositoriesRegistry.setScopeRepo(scopeName,Array.from(cur));
    },
    upgradeFromPkgConfig:async function(pkgConfig:PackageManagerConfig|null){
        if(pkgConfig?.repositories !=undefined){
            for(let scopeName in pkgConfig.repositories){
                let toMerge=pkgConfig.repositories![scopeName];
                assert(toMerge instanceof Array);
                await RepositoriesRegistry.updateScopeRepo(scopeName,toMerge);
            }
        }
    }
}

export async function updatePackagesDatabase(pkgNameOrPxseedConfig?:string|PxseedConfig){
    const {fs,path,wwwroot}=await getNodeCompatApi();
    if(pkgNameOrPxseedConfig==undefined){
        for(let pkg of await listPackagesArray('')){
            try{
                await updatePackagesDatabase(pkg);
            }catch(err:any){
                log.error(err.toString()+err.stack)
            }
        }
    }else{
        let pxseedConfig:PxseedConfig;
        if(typeof pkgNameOrPxseedConfig==='string'){
            pxseedConfig=(await getPxseedConfigForPackage(pkgNameOrPxseedConfig))!;
        }else{
            pxseedConfig=pkgNameOrPxseedConfig;
        }
        let pkgConfig=getPMConfigFromPcfg(pxseedConfig);
        await RepositoriesRegistry.upgradeFromPkgConfig(pkgConfig);
    }
}

async function getSourceDirForPackage(pkgname:string){
    const {fs,path,wwwroot}=await getNodeCompatApi();
    return path.join(wwwroot,'..','source',...pkgname.split('/'))
}

async function getOutputDirForPakcage(pkgname:string){
    const {fs,path,wwwroot}=await getNodeCompatApi();
    return path.join(wwwroot,...pkgname.split('/'))
}

let pendingInstallingTask=new Map<string,future<void>>();

export async function installLocalPackage(path2:string){
    const {fs,path,wwwroot}=await getNodeCompatApi();
    let pxseedConfig=await utilsi.readJson(path.join(path2,"pxseed.config.json")) as PxseedConfig;
    let pkgname=pxseedConfig.name as string;
    if(pendingInstallingTask.get(pkgname)!=undefined){
        log.warn(`Package '${pkgname}' is already being installed. This may indicate a circular dependency or a concurrent installation attempt.`);
        return;
    }
    pendingInstallingTask.set(pkgname,new future())
    try{
        let destDir=await getSourceDirForPackage(pkgname);
        await fs.mkdir(destDir,{recursive:true});
        if(path2!=destDir){
            await copyFilesNewer(destDir,path2);
        }
        //add repositories before dependencies resolving.
        let pkgConfig=getPMConfigFromPcfg(pxseedConfig);
        await RepositoriesRegistry.upgradeFromPkgConfig(pkgConfig);
        if(pkgConfig?.dependencies!=undefined){
            for(let dep of pkgConfig.dependencies){
                let config=await getPxseedConfigForPackage(dep);
                if(config==null){
                    try{
                        await installPackage(dep);
                    }catch(e:any){
                        throwIfAbortError(e);
                        log.error(e.toString()+e.stack)
                    }
                }else{
                    try{
                        await upgradePackage(dep);
                    }catch(e:any){
                        throwIfAbortError(e);
                        log.error(e.toString()+e.stack);
                    }
                }
            }
        }
        try{
            await buildPackageAndNotfiy(pkgname);
        }catch(err:any){
            throwIfAbortError(err);
            log.error(err+err.stack);
        }
        listener.onInstall.forEach((l)=>import(l.module).then(m=>m[l.func](pkgname)).catch(()=>{}));
        await Promise.allSettled((await getPackageListeners('onInstalled')).map(t1=>import(t1.module).then(t2=>t2[t1.func]())));
    }finally{
        pendingInstallingTask.get(pkgname)?.setResult();
        pendingInstallingTask.delete(pkgname);
    }
}



export async function getUrlTemplateFromScopeName(scopeName:string){
    return RepositoriesRegistry.getScopeRepo(scopeName);
}

export async function getRepoInfoFromPkgName(pkgFullName:string){
    let parts=pkgFullName.split('/');
    let [scope,subname]=parts.slice(0,2) as [string,string?];
    let path=parts.slice(2);
    subname=subname??'';
    let repos=await RepositoriesRegistry.getScopeRepo(scope);
    function *iterUrl(){
        if(repos==undefined){
            return
        }
        for(let t1 of repos){
            try{
                let url:string=new Function('fullname','subname','scope','return `'+t1+'`')(pkgFullName,subname,scope);
                yield url;
            }catch(e){
            }
        }
    }
    return {
        scope:scope,subname:subname,path:path,urls:Array.from(iterUrl())
    }
}


export async function buildPackageAndNotfiy(pkgName:string){
    let { processDirectory } =await import('pxseedBuildScript/buildlib');
    let {path,wwwroot}=await getNodeCompatApi();
    let wrapConsole={...globalThis.console};
    let curTask=Task.currentTask;
    wrapConsole.debug=(...msg:any[])=>{curTask?.fork(function*(){log.debug(...msg)}).run();}
    wrapConsole.info=(...msg:any[])=>{curTask?.fork(function*(){log.info(...msg)}).run();};
    wrapConsole.warn=(...msg:any[])=>{curTask?.fork(function*(){log.warn(...msg)}).run();};
    wrapConsole.error=(...msg:any[])=>{curTask?.fork(function*(){log.error(...msg)}).run();};
    let buildPath=await getSourceDirForPackage(pkgName);
    await withConsole(wrapConsole,()=>processDirectory(buildPath));
    listener.onBuild.forEach((l)=>{import(l.module).then(m=>m[l.func](pkgName)).catch(()=>{})});
    try{
        await updatePackagesDatabase(pkgName);
    }catch(err){}
}

export async function uninstallPackage(pkgname:string){
    const {fs}=await getNodeCompatApi();
    let dir1=await getSourceDirForPackage(pkgname);
    await fs.rm(dir1,{recursive:true}).catch(_=>{})
    dir1=await getOutputDirForPakcage(pkgname);
    await cleanBuildStatus(dir1).catch(_=>{})
    listener.onUninstall.forEach((l)=>import(l.module).then(m=>m[l.func](pkgname)));
}

export async function getPxseedConfigForPackage(pkgname:string):Promise<PxseedConfig | null>{
    const {fs,path,wwwroot}=await getNodeCompatApi();
    let statusFile=path.join(await getOutputDirForPakcage(pkgname),'.pxseed.status.json');
    try{
        await fs.access(statusFile);
        return (await utilsi.readJson(statusFile) as PxseedStatus).pxseedConfig;
    }catch(e){
        return null;
    }
}

async function listPackagesInDirectoryArray(dir:string,filter?:(a:{path:string,config:PxseedConfig})=>Promise<boolean>):Promise<Array<{path:string,config:PxseedConfig}>>{
    const {fs,path,wwwroot}=await getNodeCompatApi();
    let children=await fs.readdir(dir,{withFileTypes:true});
    let result=new Array<{path:string,config:PxseedConfig}>();
    if(children.find(t1=>t1.name=='.pxseed.status.json')){
        let t1={path:dir,config:(await utilsi.readJson(path.join(dir,'.pxseed.status.json'))).pxseedConfig};
        if(filter==undefined || await filter(t1)){
            result.push(t1);
        }
    }else{
        for(let t1 of children){
            if(t1.isDirectory()){
                result.push(...await listPackagesInDirectoryArray(path.join(dir,t1.name),filter));
            }
        }
    }
    return result;
}

export async function listPackagesArray(filterString:string){
    let filterFunc:(name:string,config:PxseedConfig,pmcfg:PackageManagerConfig|undefined)=>boolean;
    if(filterString.startsWith('javascript:')){
        filterFunc=new Function('name','config','pmcfg',filterString.substring('javascript:'.length+1)) as any;
    }else{
        filterFunc=(()=>{
            let keywords=filterString.split(/\s+/);
            return (name,config,pmcfg)=>{
                for(let kw of keywords){
                    if(name.includes(kw)){
                        return true;
                    }
                    if(config.description!=undefined && config.description.includes(kw)){
                        return true;
                    }
                    if(pmcfg!=undefined && kw in pmcfg){
                        return true;
                    }
                }
                return false;
            }
        })()
    }
    const {fs,path,wwwroot}=await getNodeCompatApi();
    return (await listPackagesInDirectoryArray(wwwroot,async ({path,config})=>{
        let t1=config;
        let t2=filterFunc(t1.name,t1,t1.extra?.[__name__]);
        return t2;
    })).map(t1=>t1.config);
}

export async function upgradePackage(pkgname:string){
    const {fs,path,wwwroot}=await getNodeCompatApi();
    let pkgdir=await getSourceDirForPackage(pkgname)
    let pxseedConfig=await utilsi.readJson(path.join(pkgdir,'pxseed.config.json')) as PxseedConfig;
    await fs.access(path.join(pkgdir,'.git'));
    await pkgfetcheri.upgradeGitPackage(pkgdir);
    await installLocalPackage(pkgdir);
}

export async function upgradeAllNonCorePackages(){
    for(let t1 of await listPackagesArray('')){
        if(!pxseedCorePackagesNames.has(t1.name)){
            try{
                await upgradePackage(t1.name);
                log.info(`upgradeAllNonCorePackages success to upgrade ${t1.name}`);
            }catch(err:any){
                log.warn(`upgradeAllNonCorePackages failed when upgrade ${t1.name}, message:${err.toString()} stack:${err.stack}`);
            }
        }
    }
}

export async function installPackage(source:string){
    log.info('install request for:'+source)
    const {fs,path,wwwroot}=await getNodeCompatApi();
    let installProcessed=false;
    let sourceDir=path.join(wwwroot,'..','source');
    {
        let existed=false;
        try{
            await fs.access(path.join(sourceDir,source,'pxseed.config.json'));
            existed=true;
        }catch(e){existed=false;}
        if(existed){
            log.info(`package ${source} existed,upgrade it.`);
            try{
                await upgradePackage(source)
                installProcessed=true;
            }catch(err){
                log.info('upgrade failed.'+err);
            }
        }
        if(!installProcessed){
            try{
                log.info(`Try to fetch package ${source}.`);
                let fetchResult=await fetchPackage(source);
                await installLocalPackage!(fetchResult.localPath);
                installProcessed=true;
            }catch(err){
                log.info('install failed.'+err)
            };
        }
    }
    if(!installProcessed){
        throw new Error(`Can not handle url:${source}`)
    }
}


export async function createPackageTemplate1(pxseedConfig:PxseedConfig){
    const {fs,path,wwwroot}=await getNodeCompatApi();
    let pkgloc=path.join(sourceDir,pxseedConfig.name);
    try{
        await fs.access(pkgloc);
        throw new Error('package is existed.')
    }catch(e:any){
    }
    await fs.mkdir(pkgloc,{recursive:true});
    await fs.mkdir(path.join(pkgloc,'assets'));
    await utilsi.writeJson(path.join(pkgloc,'pxseed.config.json'),pxseedConfig);
    await fs.writeFile(path.join(pkgloc,'.gitignore'),
`.*
!.gitignore
tsconfig.json
`);
    if(pxseedConfig.extra?.[__name__]!=undefined){
        let cfg=pxseedConfig.extra[__name__] as PackageManagerConfig;
        if(cfg.webui?.entry!=undefined && cfg.webui.entry!=''){
            let entryMod=cfg.webui.entry;
            if(entryMod.startsWith(pxseedConfig.name+'/')){
                let entModPath=path.join(sourceDir,...entryMod.split('/'))+'.tsx';
                await fs.mkdir(path.dirname(entModPath),{recursive:true});
                await fs.writeFile(entModPath,`
import * as React from 'preact'
import { openNewWindow } from 'partic2/pComponentUi/workspace'
import { requirejs } from 'partic2/jsutils1/base';
import { GetJsEntry } from 'partic2/jsutils1/webutils';
import { setBaseWindowView } from 'partic2/pComponentUi/workspace';

const __name__=requirejs.getLocalRequireModule(require);

//Open from packageManager.
export function main(args:string){
    if(args=='webui'){
        openNewWindow(<div>WebUI Demo</div>);
    }
}

//Optinal support when module is open from url directly. like http://xxxx/pxseed/index.html?__jsentry=<moduleName>
(async ()=>{
    if(__name__==GetJsEntry()){
        setBaseWindowView(<div>WebUI Demo</div>);
    }
})();
`)}
        }
    }
    await installLocalPackage(pkgloc);
    await pkgfetcheri.initGitPackage(pkgloc);
}

export async function unloadPackageModules(pkg:string){
    for(let mid in await requirejs.getDefined()){
        if(mid.startsWith(pkg+'/')){
            await requirejs.undef(mid);
        }
    }
}


export async function exportPackagesInstallation(){
    let repos=await RepositoriesRegistry.ensureRepoCfg();   
    let pkgs=[];
    for(let t1 of await listPackagesArray('')){
        pkgs.push(t1.name);
    }
    return {repos,pkgs};
}


export async function importPackagesInstallation(installationInfo:{repos:RepoConfig,pkgs:string[]}){
    const {fs,path,wwwroot}=await getNodeCompatApi();
    let {repos,pkgs}=installationInfo;
    for(let name in repos.repositories!.scope){
        let repoUrls=repos.repositories!.scope[name];
        await RepositoriesRegistry.setScopeRepo(name,repoUrls);
    }
    for(let pkg of pkgs){
        try{
            let existed=false;
            try{
                await fs.access(path.join(sourceDir,...pkg.split('/')));
                existed=true;
            }catch(e){}
            if(!existed){
                let fetchResult=await fetchPackage(pkg);
                assert(fetchResult!=null);
                await installLocalPackage(fetchResult.localPath!);
            }
        }catch(e:any){
            log.warn(`importPackagesInstallation install package ${pkg} failed.`+e.toString())
        };
    }
}

export async function cleanPackageInstallCache(){
    const {fs,path,wwwroot}=await getNodeCompatApi();
    await fs.rm(path.join(wwwroot,...__name__.split('/'),'..','__temp'),{recursive:true});
}

let cachedListenersList=new Map<string,{listeners:Array<{module:string,func:string}>}>();
let cachedListenersUpdateTime=0;
export async function getPackageListeners(eventType:'onServerStartup'|'onWebuiStartup'|'onInstalled'):Promise<Array<{module:string,func:string}>>{
    let lastBuildTime=await getWWWLastBuildTime();
    if(lastBuildTime>cachedListenersUpdateTime){
        cachedListenersList.clear();
        cachedListenersUpdateTime=GetCurrentTime().getTime();
    }
    if(cachedListenersList.get(eventType)==undefined){
        let result=new Array<{module:string,func:string}>()
        for(let pkg of await listPackagesArray('')){
            let pmcfg=getPMConfigFromPcfg(pkg);
            if(pmcfg!=null){
                if(pmcfg[eventType]!=null){
                    try{
                        let t1={...pmcfg[eventType]};
                        if(/^\.\.?\//.test(t1.module)){
                            t1.module=path.join(pkg.name,t1.module)
                        }
                        result.push(t1);
                    }catch(err){};
                }
            }
        }
        cachedListenersList.set(eventType,{listeners:result});
    }
    return cachedListenersList.get(eventType)!.listeners;
}

export async function blockHttpAccessToStaticFileInWWW(path2:string){
    await easyCallRemoteJsonFunction(await (await getPersistentRegistered(ServerHostRpcName))!.ensureConnected(),
        path.join(__name__,'..','onServerStartup'),'__blockHttpAccessToStaticFileInWWW',[path2]);
}

export async function serverHostWorker1Restart(){
    easyCallRemoteJsonFunction(await (await getPersistentRegistered(ServerHostRpcName))!.ensureConnected(),
        path.join(__name__,'..','onServerStartup'),'__serverHostRestartServerHostWorker1',[500]).catch(()=>{});
    await sleep(100);
    globalThis.close();
}

export async function sendOnStartupEventForAllPackages(){
    await Promise.allSettled((await getPackageListeners('onServerStartup')).map(t1=>import(t1.module).then(t2=>t2[t1.func]())));
    await ensureDefaultFileSystem();
    let startupNotebook=getSimpleFileSysteNormalizedWWWRoot()+'/'+path.join(__name__,'..','notebook','startup.ijsnb');
    if(await defaultFileSystem!.filetype(startupNotebook)=='none'){
        let nbd=new NotebookFileData();
        let ccld=newCodeCellListData.get()();
        ccld.cellList.push({cellInput:`//All cells in this notebook will be executed when server(and packageManager) started.`,cellOutput:[null,''],key:GenerateRandomString()});
        nbd.setCellsData(ccld);
        nbd.rpc=ServerHostWorker1RpcName;
        await defaultFileSystem!.writeAll(startupNotebook,nbd.dump());
    }else{
        await runNotebook(startupNotebook,'all cells');
    }
}

