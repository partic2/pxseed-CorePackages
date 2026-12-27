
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
    onInstalled:new Array<{module:string,func:string}>(),
    onUninstalled:new Array<{module:string,func:string}>(),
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
            await PackageDatabases.updateScopeRepo('partic2',builtinPartic2Repos)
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
    onInstalled?:{
        module:string,
        //type installHandlerFunc=(moduleName:string)=>void
        func:string
    },
    onUninstalled?:{
        module:string,
        //type uninstallHandlerFunc=(moduleName:string)=>void
        func:string
    },
    dependencies?:string[],
    repositories?:{
        [name:string]:string[]
    }
}


function getPMConfigFromPcfg(config:PxseedConfig):PackageManagerConfig|null{
    if(config.extra && (__name__ in config.extra)){
        return config.extra[__name__];
    }else{
        return null;
    }
}

export interface PackageArchiveFileEntry{
    path:string,
    size:number
}

export interface PackageArchivePackageInfo{
    name:string,
    sourcePath:string,
    dependencies:string[],
    selected?:boolean
}

export interface PackageArchiveMetadata{
    format:'pxseed-package-archive',
    version:number,
    createdAt:number,
    packages:PackageArchivePackageInfo[],
    files:PackageArchiveFileEntry[]
}

export interface ExportPackagesArchiveResult{
    fileName:string,
    data:Uint8Array,
    packages:string[]
}

export interface ExportPackagesArchiveToFileResult{
    filePath:string,
    size:number,
    packages:string[]
}

export interface ImportPackagesArchiveResult{
    installed:string[],
    failed:Array<{name:string,error:string}>
}

let builtinPartic2Repos=[
    'https://gitee.com/partic/pxseed-${subname}.git',
    'https://cnb.cool/partic2/pxseed-${subname}.git',
    'https://github.com/partic2/pxseed-${subname}.git'
];
let defaultScopeRepos:{[scopeName:string]:string[]}={
    'partic2':builtinPartic2Repos
}
type PackageListenerEventType='onServerStartup'|'onWebuiStartup'|'onInstalled'|'onUninstalled';
interface PackageListenerEntry{
    module:string,
    func:string
}
type PackageListenerMap=Record<PackageListenerEventType,PackageListenerEntry[]>;
const packageListenerEventTypes:PackageListenerEventType[]=['onServerStartup','onWebuiStartup','onInstalled','onUninstalled'];

class CPackageDatabases{
    dbpath=__name__+'/pkgdb';
    protected scopeKeyPrefix='scopeRepo:';
    protected migration:Promise<void>|null=null;
    protected listenerCacheKey='listenerCache';
    protected listenerCacheVersion=1;
    protected cachedPackageListeners:Record<string,PackageListenerMap>={};
    protected cachedListenersLastBuildTime=-1;
    protected listenerCacheLoaded=false;
    protected listenerCacheLoading:Promise<void>|null=null;
    protected scopeKey(scopeName:string){
        return this.scopeKeyPrefix+scopeName;
    }
    protected async getDb(){
        return await kvStore(this.dbpath);
    }
    protected ensureMigrated(){
        if(this.migration==null){
            this.migration=this.migrate().catch((err)=>{
                this.migration=null;
                throw err;
            });
        }
        return this.migration;
    }
    //Migrate the legacy single-entry config into one key per scope.
    protected async migrate(){
        let pkgdb=await this.getDb();
        let oldCfg=await pkgdb.getItem('repo') as {
            version?:number,
            repositories?:{scope?:{[name:string]:string[]}}
        }|null;
        if(oldCfg!=null){
            assert((oldCfg.version??1)<=1,'version not support');
            let scopes=oldCfg.repositories?.scope??defaultScopeRepos;
            for(let scopeName in scopes){
                if(await pkgdb.getItem(this.scopeKey(scopeName))==null){
                    await pkgdb.setItem(this.scopeKey(scopeName),scopes[scopeName].slice());
                }
            }
            await pkgdb.delete('repo');
            return;
        }
        let keys=await pkgdb.getAllKeysArray();
        if(!keys.some(t1=>t1.startsWith(this.scopeKeyPrefix))){
            for(let scopeName in defaultScopeRepos){
                await pkgdb.setItem(this.scopeKey(scopeName),defaultScopeRepos[scopeName].slice());
            }
        }
    }
    async listScopeNames(){
        await this.ensureMigrated();
        let pkgdb=await this.getDb();
        let keys=await pkgdb.getAllKeysArray();
        return keys.filter(t1=>t1.startsWith(this.scopeKeyPrefix))
            .map(t1=>t1.substring(this.scopeKeyPrefix.length)).sort();
    }
    async *iterateScopes(){
        let scopeNames=await this.listScopeNames();
        for(let scopeName of scopeNames){
            let repos=await this.getScopeRepo(scopeName);
            if(repos!=undefined){
                yield {scope:scopeName,repos:repos.slice()};
            }
        }
    }
    async getScopeRepo(scopeName:string){
        await this.ensureMigrated();
        let pkgdb=await this.getDb();
        let repos=await pkgdb.getItem(this.scopeKey(scopeName));
        return Array.isArray(repos)?(repos as string[]).slice():undefined;
    }
    async setScopeRepo(scopeName:string,repos:string[]){
        await this.ensureMigrated();
        let pkgdb=await this.getDb();
        await pkgdb.setItem(this.scopeKey(scopeName),repos.slice());
    }
    async updateScopeRepo(scopeName:string,repos:string[]){
        //!repo remove from repos
        let cur=new Set(await this.getScopeRepo(scopeName)??[]);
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
        await this.setScopeRepo(scopeName,Array.from(cur));
    }
    async upgradeFromPkgConfig(pkgConfig:PackageManagerConfig|null){
        if(pkgConfig?.repositories !=undefined){
            for(let scopeName in pkgConfig.repositories){
                let toMerge=pkgConfig.repositories![scopeName];
                assert(toMerge instanceof Array);
                await this.updateScopeRepo(scopeName,toMerge);
            }
        }
    }

    protected createEmptyListenerMap():PackageListenerMap{
        return {onServerStartup:[],onWebuiStartup:[],onInstalled:[],onUninstalled:[]};
    }

    protected extractPackageListeners(pkgName:string,pkgConfig:PxseedConfig):PackageListenerMap{
        let result=this.createEmptyListenerMap();
        let pmcfg=getPMConfigFromPcfg(pkgConfig);
        if(pmcfg==null)return result;
        for(let eventType of packageListenerEventTypes){
            if(pmcfg[eventType]!=null){
                try{
                    let t1={...pmcfg[eventType]};
                    if(/^\.\.?\//.test(t1.module)){
                        t1.module=path.join(pkgName,t1.module);
                    }
                    result[eventType].push(t1);
                }catch(err){}
            }
        }
        return result;
    }

    protected normalizePackageListenerMap(raw:any):Record<string,PackageListenerMap>|null{
        if(raw==null || typeof raw!=='object'){
            return null;
        }
        let result:Record<string,PackageListenerMap>={};
        for(let pkgName in raw){
            let entry=raw[pkgName];
            let normalized=this.createEmptyListenerMap();
            for(let eventType of packageListenerEventTypes){
                let list=entry?.[eventType];
                if(Array.isArray(list)){
                    for(let item of list){
                        if(item!=null && typeof item.module==='string' && typeof item.func==='string'){
                            normalized[eventType].push({module:item.module,func:item.func});
                        }
                    }
                }
            }
            result[pkgName]=normalized;
        }
        return result;
    }

    protected async ensureListenerCacheLoaded(){
        if(this.listenerCacheLoaded)return;
        if(this.listenerCacheLoading==null){
            this.listenerCacheLoading=(async()=>{
                try{
                    let db=await this.getDb();
                    let raw=await db.getItem(this.listenerCacheKey) as any;
                    if(raw!=null && raw.version===this.listenerCacheVersion && typeof raw.lastBuildTime==='number'){
                        let packages=this.normalizePackageListenerMap(raw.packages);
                        if(packages!=null){
                            this.cachedPackageListeners=packages;
                            this.cachedListenersLastBuildTime=raw.lastBuildTime;
                            this.listenerCacheLoaded=true;
                            return;
                        }
                    }
                    this.cachedPackageListeners={};
                    this.cachedListenersLastBuildTime=-1;
                    this.listenerCacheLoaded=true;
                }catch(err:any){
                    log.warn('load package listener cache failed:'+err);
                    this.cachedPackageListeners={};
                    this.cachedListenersLastBuildTime=-1;
                    this.listenerCacheLoaded=true;
                }finally{
                    this.listenerCacheLoading=null;
                }
            })();
        }
        await this.listenerCacheLoading;
    }

    protected async saveListenerCache(){
        try{
            let db=await this.getDb();
            await db.setItem(this.listenerCacheKey,{
                version:this.listenerCacheVersion,
                lastBuildTime:this.cachedListenersLastBuildTime,
                packages:this.cachedPackageListeners
            });
        }catch(err:any){
            log.warn('save package listener cache failed:'+err);
        }
    }

    protected async rebuildListenerCache(){
        let packages:Record<string,PackageListenerMap>={};
        for(let pkg of await listPackagesArray('')){
            packages[pkg.name]=this.extractPackageListeners(pkg.name,pkg);
        }
        this.cachedPackageListeners=packages;
        this.cachedListenersLastBuildTime=await getWWWLastBuildTime();
        await this.saveListenerCache();
    }

    protected async updateListenerCacheForPackage(pkgName:string,buildTime?:number){
        await this.ensureListenerCacheLoaded();
        let pkgConfig=await getPxseedConfigForPackage(pkgName);
        if(pkgConfig==null){
            delete this.cachedPackageListeners[pkgName];
        }else{
            this.cachedPackageListeners[pkgName]=this.extractPackageListeners(pkgName,pkgConfig);
        }
        let syncedTime=buildTime??await getWWWLastBuildTime();
        this.cachedListenersLastBuildTime=Math.max(this.cachedListenersLastBuildTime,syncedTime);
        await this.saveListenerCache();
    }

    async removeListenerCacheForPackage(pkgName:string){
        await this.ensureListenerCacheLoaded();
        if(this.cachedPackageListeners[pkgName]!=undefined){
            delete this.cachedPackageListeners[pkgName];
            await this.saveListenerCache();
        }
    }

    async handleBuildNotification(pkgName:string,context?:{previousBuildTime?:number,buildTime?:number}){
        await this.ensureListenerCacheLoaded();
        let previousBuildTime=context?.previousBuildTime;
        let cacheSyncedBeforeBuild=previousBuildTime!=undefined && this.cachedListenersLastBuildTime>=previousBuildTime;
        if(cacheSyncedBeforeBuild){
            await this.updateListenerCacheForPackage(pkgName,context?.buildTime);
        }else{
            await this.rebuildListenerCache();
        }
    }

    async getPackageListeners(eventType:PackageListenerEventType):Promise<PackageListenerEntry[]>{
        await this.ensureListenerCacheLoaded();
        let lastBuildTime=await getWWWLastBuildTime();
        if(lastBuildTime>this.cachedListenersLastBuildTime){
            await this.rebuildListenerCache();
        }
        let result=new Array<PackageListenerEntry>();
        for(let pkgName in this.cachedPackageListeners){
            let list=this.cachedPackageListeners[pkgName][eventType];
            if(list!=undefined){
                result.push(...list);
            }
        }
        return result;
    }
}
export let PackageDatabases=new CPackageDatabases();

export async function __packageDatabasesOnBuild(pkgName:string,context?:{previousBuildTime?:number,buildTime?:number}){
    await PackageDatabases.handleBuildNotification(pkgName,context);
}
if(listener.onBuild.find(t1=>t1.module===__name__ && t1.func==='__packageDatabasesOnBuild')==undefined){
    listener.onBuild.push({module:__name__,func:'__packageDatabasesOnBuild'});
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
        await PackageDatabases.upgradeFromPkgConfig(pkgConfig);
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

export async function installLocalPackage(path2:string,options?:{offline?:boolean}){
    const {fs,path}=await getNodeCompatApi();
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
        await PackageDatabases.upgradeFromPkgConfig(pkgConfig);
        if(pkgConfig?.dependencies!=undefined && options?.offline!==true){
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
        await Promise.allSettled(
            [
                ...listener.onInstalled.map((l)=>import(l.module).then(m=>m[l.func](pkgname)).catch((err)=>{log.warn(err+err.stack)})),
                ...(await getPackageListeners('onInstalled')).map(t1=>import(t1.module).then(t2=>t2[t1.func](pkgname)).catch((err)=>{log.warn(err+err.stack)}))
            ]);
    }finally{
        pendingInstallingTask.get(pkgname)?.setResult();
        pendingInstallingTask.delete(pkgname);
    }
}



export async function getUrlTemplateFromScopeName(scopeName:string){
    return PackageDatabases.getScopeRepo(scopeName);
}

export async function getRepoInfoFromPkgName(pkgFullName:string){
    let parts=pkgFullName.split('/');
    let [scope,subname]=parts.slice(0,2) as [string,string?];
    let path=parts.slice(2);
    subname=subname??'';
    let repos=await PackageDatabases.getScopeRepo(scope);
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
    let buildPath=await getSourceDirForPackage(pkgName);
    let { processDirectory } =await import('pxseedBuildScript/buildlib');
    let wrapConsole={...globalThis.console};
    let curTask=Task.currentTask;
    wrapConsole.debug=(...msg:any[])=>{curTask?.fork(function*(){log.debug(...msg)}).run();}
    wrapConsole.info=(...msg:any[])=>{curTask?.fork(function*(){log.info(...msg)}).run();};
    wrapConsole.warn=(...msg:any[])=>{curTask?.fork(function*(){log.warn(...msg)}).run();};
    wrapConsole.error=(...msg:any[])=>{curTask?.fork(function*(){log.error(...msg)}).run();};
    let previousBuildTime=await getWWWLastBuildTime();
    await withConsole(wrapConsole,()=>processDirectory(buildPath));
    let buildTime=await getWWWLastBuildTime();
    await Promise.allSettled(
        [
            ...listener.onBuild.map((l)=>import(l.module).then(m=>m[l.func](pkgName,{previousBuildTime,buildTime})).catch((err)=>{log.warn(err+err.stack)}))
        ]);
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
    await PackageDatabases.removeListenerCacheForPackage(pkgname);
    await Promise.allSettled(
        [
            ...listener.onUninstalled.map((l)=>import(l.module).then(m=>m[l.func](pkgname)).catch((err)=>{log.warn(err+err.stack)})),
            ...(await getPackageListeners('onUninstalled')).map(t1=>import(t1.module).then(t2=>t2[t1.func](pkgname)).catch((err)=>{log.warn(err+err.stack)}))
        ]);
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


const packageArchiveMagic=new TextEncoder().encode('PXSEEDPK');
const packageArchiveVersion=1;

function getPackageDependenciesFromConfig(config:PxseedConfig){
    let pmcfg=getPMConfigFromPcfg(config);
    if(pmcfg?.dependencies==undefined)return [];
    return pmcfg.dependencies.filter(t1=>typeof t1==='string' && t1!=='' && !t1.startsWith('npm:'));
}

async function scanSourcePackages():Promise<Map<string,{sourceDir:string,sourcePath:string,config:PxseedConfig}>>{
    const {fs,path,wwwroot}=await getNodeCompatApi();
    let sourceRoot=path.join(wwwroot,'..','source');
    let result=new Map<string,{sourceDir:string,sourcePath:string,config:PxseedConfig}>();
    async function walk(dir:string,depth:number){
        if(depth<=0)return;
        let entries:any[];
        try{
            entries=await fs.readdir(dir,{withFileTypes:true});
        }catch(err){
            return;
        }
        if(entries.some(t1=>t1.isFile() && t1.name==='pxseed.config.json')){
            try{
                let config=await utilsi.readJson(path.join(dir,'pxseed.config.json')) as PxseedConfig;
                if(config!=null && typeof config.name==='string' && config.name!==''){
                    let rel=dir.substring(sourceRoot.length).replace(/^[\\/]+/,'').replace(/\\/g,'/');
                    result.set(config.name,{sourceDir:dir,sourcePath:'source/'+rel,config});
                }
            }catch(err){}
        }
        for(let entry of entries){
            if(!entry.isDirectory())continue;
            if(entry.name==='.git'||entry.name==='node_modules')continue;
            await walk(path.join(dir,entry.name),depth-1);
        }
    }
    await walk(sourceRoot,20);
    return result;
}

async function collectPackageFiles(fs:any,path:any,dir:string,archiveDir:string,fileMap:Map<string,Uint8Array>,maxDepth=30){
    if(maxDepth<=0)return;
    let entries:any[];
    try{
        entries=await fs.readdir(dir,{withFileTypes:true});
    }catch(err){
        return;
    }
    entries.sort((a:any,b:any)=>String(a.name).localeCompare(String(b.name)));
    for(let entry of entries){
        if(entry.name==='.git'||entry.name==='node_modules')continue;
        let full=path.join(dir,entry.name);
        if(entry.isDirectory()){
            await collectPackageFiles(fs,path,full,archiveDir+'/'+entry.name,fileMap,maxDepth-1);
        }else if(entry.isFile()){
            let archivePath=archiveDir+'/'+entry.name;
            if(fileMap.has(archivePath))continue;
            let data=await fs.readFile(full);
            fileMap.set(archivePath,new Uint8Array(data));
        }
    }
}

function sortPackageInfosByDependency(infos:PackageArchivePackageInfo[]){
    let byName=new Map<string,PackageArchivePackageInfo>();
    for(let info of infos)byName.set(info.name,info);
    let result=new Array<PackageArchivePackageInfo>();
    let visiting=new Set<string>();
    let visited=new Set<string>();
    function visit(name:string){
        if(visited.has(name)||visiting.has(name))return;
        let info=byName.get(name);
        if(info==null)return;
        visiting.add(name);
        for(let dep of info.dependencies??[])visit(dep);
        visiting.delete(name);
        visited.add(name);
        result.push(info);
    }
    for(let info of infos)visit(info.name);
    return result;
}

function validateArchivePath(p:string){
    if(typeof p!=='string'||p===''||p.includes('\0')){
        throw new Error('Invalid package archive file path.');
    }
    let normalized=p.replace(/\\/g,'/');
    if(normalized.startsWith('/')||/^[a-zA-Z]:/.test(normalized)){
        throw new Error('Invalid package archive file path: '+p);
    }
    let parts=normalized.split('/').filter(t1=>t1!=='' && t1!=='.');
    if(parts.length===0 || parts.some(t1=>t1==='..')){
        throw new Error('Invalid package archive file path: '+p);
    }
    return parts.join('/');
}

function parsePackageArchive(data:Uint8Array){
    if(data.byteLength<packageArchiveMagic.length+4){
        throw new Error('Invalid package archive: file is too small.');
    }
    for(let i=0;i<packageArchiveMagic.length;i++){
        if(data[i]!==packageArchiveMagic[i]){
            throw new Error('Invalid package archive: bad magic.');
        }
    }
    let dv=new DataView(data.buffer,data.byteOffset,data.byteLength);
    let headerLength=dv.getUint32(packageArchiveMagic.length,true);
    let headerStart=packageArchiveMagic.length+4;
    if(headerLength===0 || headerStart+headerLength>data.byteLength){
        throw new Error('Invalid package archive: bad header length.');
    }
    let metadata=JSON.parse(new TextDecoder().decode(data.subarray(headerStart,headerStart+headerLength))) as PackageArchiveMetadata;
    if(metadata==null || metadata.format!=='pxseed-package-archive'){
        throw new Error('Invalid package archive: unknown format.');
    }
    if(metadata.version!==packageArchiveVersion){
        throw new Error(`Unsupported package archive version: ${metadata.version}`);
    }
    if(!Array.isArray(metadata.files)||!Array.isArray(metadata.packages)){
        throw new Error('Invalid package archive: missing file table.');
    }
    let pos=headerStart+headerLength;
    let files=new Array<{path:string,data:Uint8Array}>();
    for(let entry of metadata.files){
        if(entry==null || typeof entry.path!=='string' || typeof entry.size!=='number'
            || !Number.isFinite(entry.size) || entry.size<0 || Math.floor(entry.size)!==entry.size){
            throw new Error('Invalid package archive: bad file entry.');
        }
        let safePath=validateArchivePath(entry.path);
        if(pos+entry.size>data.byteLength){
            throw new Error('Invalid package archive: truncated file data.');
        }
        files.push({path:safePath,data:data.subarray(pos,pos+entry.size)});
        pos+=entry.size;
    }
    return {metadata,files};
}

async function buildPackagesArchive(packageNames?:string[]):Promise<ExportPackagesArchiveResult>{
    const {fs,path,wwwroot}=await getNodeCompatApi();
    let sourcePackages=await scanSourcePackages();
    let selectedNames=(packageNames==null?Array.from(sourcePackages.keys()):packageNames)
        .filter(t1=>typeof t1==='string' && t1!=='');
    let selectedSet=new Set(selectedNames);
    let queue=Array.from(selectedSet);
    let included=new Map<string,PackageArchivePackageInfo>();
    for(let idx=0;idx<queue.length;idx++){
        let name=queue[idx];
        if(included.has(name))continue;
        let info=sourcePackages.get(name);
        if(info==null){
            throw new Error(`Source package not found: ${name}`);
        }
        let deps=getPackageDependenciesFromConfig(info.config);
        included.set(name,{
            name,
            sourcePath:info.sourcePath,
            dependencies:deps,
            selected:selectedSet.has(name)?true:undefined,
        });
        for(let dep of deps){
            if(!included.has(dep))queue.push(dep);
        }
    }
    let orderedPackages=sortPackageInfosByDependency(Array.from(included.values()));
    let rootDir=path.join(wwwroot,'..');
    let fileMap=new Map<string,Uint8Array>();
    for(let pkg of orderedPackages){
        let sourceDir=path.join(rootDir,...pkg.sourcePath.split('/'));
        await collectPackageFiles(fs,path,sourceDir,pkg.sourcePath,fileMap);
    }
    try{
        let data=await fs.readFile(path.join(rootDir,'source','tsconfig.base.json'));
        if(!fileMap.has('source/tsconfig.base.json')){
            fileMap.set('source/tsconfig.base.json',new Uint8Array(data));
        }
    }catch(err){}
    let fileEntries=Array.from(fileMap.entries()).map(([p,data])=>({path:p,data}));
    let metadata:PackageArchiveMetadata={
        format:'pxseed-package-archive',
        version:packageArchiveVersion,
        createdAt:GetCurrentTime().getTime(),
        packages:orderedPackages,
        files:fileEntries.map(t1=>({path:t1.path,size:t1.data.byteLength})),
    };
    let headerBytes=new TextEncoder().encode(JSON.stringify(metadata));
    let totalSize=packageArchiveMagic.length+4+headerBytes.length;
    for(let file of fileEntries)totalSize+=file.data.byteLength;
    let out=new Uint8Array(totalSize);
    out.set(packageArchiveMagic,0);
    new DataView(out.buffer,out.byteOffset,out.byteLength).setUint32(packageArchiveMagic.length,headerBytes.length,true);
    out.set(headerBytes,packageArchiveMagic.length+4);
    let pos=packageArchiveMagic.length+4+headerBytes.length;
    for(let file of fileEntries){
        out.set(file.data,pos);
        pos+=file.data.byteLength;
    }
    let createdAt=new Date(metadata.createdAt);
    let pad=(v:number)=>String(v).padStart(2,'0');
    let fileName=`pxseed-packages-${createdAt.getFullYear()}${pad(createdAt.getMonth()+1)}${pad(createdAt.getDate())}`
        +`-${pad(createdAt.getHours())}${pad(createdAt.getMinutes())}${pad(createdAt.getSeconds())}.pxpack`;
    return {fileName,data:out,packages:orderedPackages.map(t1=>t1.name)};
}


export async function exportPackagesArchive(packageNames?:string[]):Promise<ExportPackagesArchiveResult>{
    return await buildPackagesArchive(packageNames);
}

export async function exportPackagesArchiveToFile(packageNames:string[]|undefined,filePath:string):Promise<ExportPackagesArchiveToFileResult>{
    let target=filePath;
    let result=await buildPackagesArchive(packageNames);
    await ensureDefaultFileSystem();
    assert(defaultFileSystem!=null,'defaultFileSystem is not available.');
    if(await defaultFileSystem.filetype(target)==='dir'){
        target=path.join(target,result.fileName);
    }
    await defaultFileSystem.writeAll(target,result.data);
    return {filePath:target,size:result.data.byteLength,packages:result.packages};
}

export async function importPackagesArchive(archive:Uint8Array|ArrayBuffer):Promise<ImportPackagesArchiveResult>{
    if(archive==null){
        throw new Error('Invalid package archive.');
    }
    let archiveBytes=archive instanceof Uint8Array?archive:new Uint8Array(archive);
    let {metadata,files}=parsePackageArchive(archiveBytes);
    const {fs,path,wwwroot}=await getNodeCompatApi();
    let rootDir=path.join(wwwroot,'..');
    for(let file of files){
        let target=path.join(rootDir,...file.path.split('/'));
        await fs.mkdir(path.dirname(target),{recursive:true});
        await fs.writeFile(target,file.data);
    }
    let ordered=sortPackageInfosByDependency(metadata.packages);
    let installed=new Array<string>();
    let failed=new Array<{name:string,error:string}>();
    for(let pkg of ordered){
        try{
            let sourcePath=validateArchivePath(pkg.sourcePath);
            let sourceDir=path.join(rootDir,...sourcePath.split('/'));
            await installLocalPackage(sourceDir,{offline:true});
            installed.push(pkg.name);
        }catch(err:any){
            throwIfAbortError(err);
            log.error(`importPackagesArchive install package ${pkg.name} failed.`+err.toString());
            failed.push({name:pkg.name,error:err?.message??String(err)});
        }
    }
    return {installed,failed};
}

export async function importPackagesArchiveFromFile(filePath:string):Promise<ImportPackagesArchiveResult>{
    let source=filePath;
    await ensureDefaultFileSystem();
    assert(defaultFileSystem!=null,'defaultFileSystem is not available.');
    let data=await defaultFileSystem.readAll(source);
    if(data==null){
        throw new Error(`File not found: ${source}`);
    }
    return await importPackagesArchive(data);
}

export async function cleanPackageInstallCache(){
    const {fs,path,wwwroot}=await getNodeCompatApi();
    await fs.rm(path.join(wwwroot,...__name__.split('/'),'..','__temp'),{recursive:true});
}

export async function getPackageListeners(eventType:PackageListenerEventType):Promise<Array<{module:string,func:string}>>{
    return await PackageDatabases.getPackageListeners(eventType);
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

