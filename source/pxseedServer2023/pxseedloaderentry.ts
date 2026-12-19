import { assert, GetCurrentTime, requirejs, sleep, Task } from 'partic2/jsutils1/base';
import { RpcExtendClient1, TableSerializer } from 'pxprpc/extend';
import {PxprpcRtbIo,__inited__ as tjsenvinited} from 'partic2/tjshelper/tjsenv'
import { Client,Server as PxprpcBaseServer, Serializer } from 'pxprpc/base';
import { rpcWorkerInitModule } from 'partic2/pxprpcClient/registry';
import { getRpcFunctionOn } from 'partic2/pxprpcBinding/utils';
import {inited as jseiorpcserverinited} from 'partic2/tjshelper/jseiorpcserver'
import { HttpServer, SimpleFileServer, SimpleHttpServerRouter, WebSocketServerConnection } from 'partic2/tjshelper/httpprot'
import { buildTjs } from 'partic2/tjshelper/tjsbuilder';
import { DirAsRootFS, TjsSfs } from 'partic2/CodeRunner/JsEnviron';
import { GetPersistentConfig, GetUrlQueryVariable2, getWWWRoot, path } from 'partic2/jsutils1/webutils';
import {Invoker as rtbridgeInvoker} from 'partic2/pxprpcBinding/pxprpc_rtbridge'
import * as pxseedhttpserver from './pxseedhttpserver';
import { WebSocketIo } from 'pxprpc/backend';
import {openUrlInBrowser} from 'partic2/packageManager/misc'
import { getRpc4RuntimeBridge0 } from 'partic2/pxprpcBinding/rpcregistry';
import { utf8conv } from 'partic2/CodeRunner/jsutils2';

let __name__=requirejs.getLocalRequireModule(require);

export let pxprpcRuntimeBridgeClient:RpcExtendClient1|null=null;
export let pxprpcJavaRtbClient:RpcExtendClient1|null=null

let cachedLoaderInfo:({pxseedLoaderDataDir:string,processTag:string,hostFlags:string,releasePseedLoaderFlagsFile:Record<string,string>})|null=null;

function parseFlagsFileContent(text:string){
    let t2:Record<string,string>={};
    for(let t1 of text.split(/\n/)){
        let sep=t1.indexOf('=');
        if(sep>=0){
            t2[t1.substring(0,sep).trim()]=t1.substring(sep+1);
        }else{
            t2[t1.trim()]='';
        }
    }
    return t2;
}

function joinPath(base:string,...parts:string[]){
    let sep=base.includes('\\')?'\\':'/';
    let result=base;
    for(let part of parts){
        if(result.endsWith('/')||result.endsWith('\\')){
            result+=part;
        }else{
            result+=sep+part;
        }
    }
    return result;
}

function getBundleResDir(){
    let wwwroot=getWWWRoot();
    let sep=wwwroot.includes('\\')?'\\':'/';
    let parts=wwwroot.split(sep);
    return [...parts.slice(0,parts.length-3),'res'].join(sep);
}

async function copyTreeTo(tjs:Awaited<ReturnType<typeof buildTjs>>,source:string,destination:string){
    let srcFile=await tjs.stat(source);
    if(srcFile.isDirectory){
        await tjs.makeDir(destination,{recursive:true});
            for await(let entry of await tjs.readDir(source)){
            let sourcePath=joinPath(source,entry.name);
            let destinationPath=joinPath(destination,entry.name);
            if(entry.isDirectory){
                await copyTreeTo(tjs,sourcePath,destinationPath);
            }else if(entry.isFile){
                await tjs.copyFile(sourcePath,destinationPath);
            }
        }
    }else{
        await tjs.copyFile(source,destination);
    }
}

export async function ensurePxprpcJavaRtbClient(){
    if(pxprpcJavaRtbClient!==null)return pxprpcJavaRtbClient;
    let io1=await PxprpcRtbIo.connect('/pxprpc/runtime_bridge/java/0')
    assert(io1!=null,'/pxprpc/runtime_bridge/java/0 connect failed.');
    pxprpcJavaRtbClient=await new RpcExtendClient1(new Client(io1)).init();
    return pxprpcJavaRtbClient
}
export async function getLoaderInfo() {
    if(cachedLoaderInfo==null){
        let __v1 = await getRpcFunctionOn(pxprpcRuntimeBridgeClient!,'pxprpc_PxseedLoader.getLoaderInfo', '->b');
        let __v2 = await __v1!.call();
        let loaderInfo=new TableSerializer().load(__v2).toMapArray()[0];
        let isAndroid=loaderInfo.hostFlags.includes(' __ANDROID__ ');
        if(isAndroid){
            let readApkAssetAsText=await getRpcFunctionOn(await ensurePxprpcJavaRtbClient(),'AndroidHelper.Sysbase.readApkAssetAsText','s->s');
            let flagsFile=await readApkAssetAsText!.call('res/pxseedloader-flags.txt');
            loaderInfo.releasePseedLoaderFlagsFile=parseFlagsFileContent(flagsFile);
        }else{
            let tjs=await buildTjs();
            let flagsFile=utf8conv(await tjs.readFile(joinPath(getBundleResDir(),'pxseedloader-flags.txt')));
            loaderInfo.releasePseedLoaderFlagsFile=parseFlagsFileContent(flagsFile);
        }
        cachedLoaderInfo=loaderInfo;
    }
    return cachedLoaderInfo;
}

export async function updateLoaderDataFromBundlePath(path:string){
    let loaderInfo=await getLoaderInfo();
    let isAndroid=loaderInfo!.hostFlags.includes(' __ANDROID__ ');
    let dataDir=loaderInfo!.pxseedLoaderDataDir;
    if(isAndroid){
        let copyAssets=await getRpcFunctionOn(await ensurePxprpcJavaRtbClient(),'AndroidHelper.Sysbase.copyAssets','ss->s');
        await copyAssets!.call(['res',path].join('/'),[dataDir,path].join('/'));
    }else{
        let sep=getWWWRoot().includes('\\')?'\\':'/';
        await copyTreeTo(tjs,[getBundleResDir(),path].join(sep),[dataDir,path].join(sep));
    }
    cachedLoaderInfo=null;
    console.warn('pxseedloader data directory updated from bundle, restart to apply all changes.');
    return true;
}

let bundleUpdateFiles=['tjs-initialize','pxseedloader-flags.txt','boot0.js'];

async function updateLoaderDataFromBundle(){
    let loaderInfo=await getLoaderInfo();
    let dataDir=loaderInfo!.pxseedLoaderDataDir;
    let bundleBuildTime=Number.parseInt(loaderInfo!.releasePseedLoaderFlagsFile['buildTime']??'',10);
    if(!Number.isFinite(bundleBuildTime)){
        return false;
    }
    let tjs=await buildTjs();
    let dataBuildTime=-1;
    try{
        let dataFlags=parseFlagsFileContent(utf8conv(await tjs.readFile(joinPath(dataDir,'pxseedloader-flags.txt'))));
        let parsed=Number.parseInt(dataFlags['buildTime']??'',10);
        if(Number.isFinite(parsed)){
            dataBuildTime=parsed;
        }
    }catch(err){
    }
    if(bundleBuildTime<=dataBuildTime){
        return false;
    }
    console.warn(`pxseedloader bundle(${bundleBuildTime}) is newer than data directory(${dataBuildTime}), updating...`);
    for(let path of bundleUpdateFiles){
        await updateLoaderDataFromBundlePath(path);
    }
    cachedLoaderInfo=null;
    console.warn('pxseedloader data directory updated from bundle, restart to apply all changes.');
    return true;
}

export async function getReleasePseedLoaderFlagsFile(){
    let loaderInfo=await getLoaderInfo();
    if(loaderInfo!.hostFlags.includes(' __ANDROID__ ')){
        return loaderInfo!.hostFlags;
    }
    return '';
}

export interface PxseedLoaderEntryConfig{
    openWebviewForEntryHandler?:{
        module:string,
        func:string
    },
    startupScript?:Array<{
        module:string,
        func:string
    }>
}

export async function defaultOpenWebviewForEntry(entryUrl:string){
    try{
        let loaderInfo=await getLoaderInfo();
        if(loaderInfo!.hostFlags.includes(' __ANDROID__ ')){
            let openHttpUrl=await getRpcFunctionOn(await ensurePxprpcJavaRtbClient(),'AndroidHelper.Intent.openHttpUrl','ss->')
            let openFlag='';
            if(loaderInfo!.releasePseedLoaderFlagsFile['androidEnableGeckoView']=='true'){
                openFlag+=' use-gecko ';
            }
            openHttpUrl!.call(entryUrl,openFlag);
        }else{
            let flags=loaderInfo!.releasePseedLoaderFlagsFile;
            if(flags['bundleElectron']==='true'){
                try{
                    let electronClient=await import('partic2/electron4pxseed/client');
                    await electronClient.openElectron4PxseedWebview(entryUrl,{version:flags['electron4pxseedVersion']});
                }catch(err){
                    console.error('open electron4pxseed webview failed, fallback to system browser.');
                    console.error(err);
                    await openUrlInBrowser(entryUrl,{appMode:true});
                }
            }else{
                await openUrlInBrowser(entryUrl,{appMode:true});
            }
        }
    }catch(err){
        console.error(err);
    }
}

async function openWebviewForEntry(entryUrl:string){
    let config=await GetPersistentConfig(__name__) as PxseedLoaderEntryConfig;
    if(config.openWebviewForEntryHandler!=undefined){
        try{
            await (await import(config.openWebviewForEntryHandler.module))[config.openWebviewForEntryHandler.func](entryUrl);
        }catch(err){
            console.error(err);
            await defaultOpenWebviewForEntry(entryUrl);
        }
    }else{
        await defaultOpenWebviewForEntry(entryUrl);
    }
}

async function startListening(){
    let http=new HttpServer();
    http.onfetch=pxseedhttpserver.defaultRouter.onfetch;
    http.onwebsocket=pxseedhttpserver.defaultRouter.onwebsocket;

    let ssoc:tjs.Listener|null=null;
    let port1=pxseedhttpserver.config.listenOn!.port;
    for(;port1<20000;port1+=2048){
        try{
            ssoc=await tjs.listen('tcp',pxseedhttpserver.config.listenOn!.host,port1) as tjs.Listener;
            break;
        }catch(err){}
    }
    if(ssoc==null){
        console.error('No available tcp port to bind');
        tjs.exit(0);
        return {port:0};
    }
    pxseedhttpserver.config.listenOn!.port=port1;
    
    Task.fork(http.serveTjs(ssoc!)).run();

    pxseedhttpserver.serverCommandRegistry.restartListener=async ()=>{
        await ssoc.close();
        await sleep(100);
        startListening();
    }
    return {port:port1};
}

export let __inited__=(async ()=>{
    //preinit
    await tjsenvinited;
        
    assert(globalThis.__pxprpc4tjs__!=undefined);;
    pxprpcRuntimeBridgeClient=await getRpc4RuntimeBridge0();

    await jseiorpcserverinited;

    rpcWorkerInitModule.push('partic2/tjshelper/jseiorpcserver');

    let pxseedBase='/pxseed'

    
    let wwwroot=getWWWRoot().replace(/\\/g,'/');

    let tjs=await buildTjs();

    await pxseedhttpserver.loadConfig();
    if(pxseedhttpserver.config.pxseedBase!=undefined){
        pxseedBase=pxseedhttpserver.config.pxseedBase
    }

    //load startup script
    let config=await GetPersistentConfig(__name__) as PxseedLoaderEntryConfig;
    if(config.startupScript!=undefined){
        for(let script of config.startupScript){
            await (await import(script.module))[script.func]();
        }
    }

    //init
    try{
        let tjsState=JSON.parse(new TextDecoder().decode(await tjs.readFile(path.join(wwwroot,__name__,'..','state','pxseedloader.json')))) as pxseedhttpserver.PxseedServer2023StartupConfig;
        console.warn('pxseedloader state detecting...');
        if(tjsState.listenOn!=undefined){
            console.warn('try to connect pxseedloader instance '+`ws://${tjsState.listenOn.host}:${tjsState.listenOn.port}${tjsState.pxseedBase}/pxprpc/runtime_bridge`);
            let wsio1=await new WebSocketIo().connect(`ws://${tjsState.listenOn.host}:${tjsState.listenOn.port}${tjsState.pxseedBase}/pxprpc/runtime_bridge?key=${tjsState.pxprpcKey}`)
            console.warn(`connected...`);
            try{
                await wsio1.send([utf8conv('/pxprpc/runtime_bridge/0')]);
                let result=utf8conv(await wsio1.receive());
                assert(result=='connected');
                let client1=await new RpcExtendClient1(new Client(wsio1)).init();
                let invoker1=new rtbridgeInvoker();
                await invoker1.useClient(client1);
                console.warn('pxseedloader instance detected, send request_ui event.')
                await invoker1.variable_set('pxseedloader.event.request_ui',String(GetCurrentTime().getTime()));
                tjs.exit(0);
            }finally{
                wsio1.close();
            }
            
        }
    }catch(err){
        console.warn(err)
        console.warn('No pxseedloader instance detected, create a new one.')
    }

    try{
        await updateLoaderDataFromBundle();
    }catch(err){
        console.error('update pxseedloader data from bundle failed.');
        console.error(err);
    }

    let rtbtunnel=async function(ws: WebSocketServerConnection){
        let rtbc:PxprpcRtbIo|null=null;
        try{
            let target=new TextDecoder().decode(await ws.receive() as Uint8Array);
            rtbc=await PxprpcRtbIo.connect(target);
            if(rtbc==null){
                await ws.send(utf8conv('not found'));
                ws.close();
            }else{
                ws.send(utf8conv('connected'));
                await Promise.race([(async ()=>{
                    while(true){
                        ws.send(await rtbc!.receive());
                    }
                })(),(async ()=>{
                    while(true){
                        rtbc!.send([await ws.receive() as Uint8Array])
                    }
                })()])
            }
        }catch(err){
            console.error(err);
        }finally{
            ws.close()
            if(rtbc!=null){rtbc.close()}
        }
    }
    pxseedhttpserver.defaultRouter.setHandler(pxseedBase+'/pxprpc/runtime_bridge',{
        websocket:async (ctl)=>{
            if((pxseedhttpserver.config.pxprpcKey==null) || (decodeURIComponent(GetUrlQueryVariable2(ctl.request.url??'','key')??'')===pxseedhttpserver.config.pxprpcKey)){
                let ws=await ctl.accept();
                rtbtunnel(ws);
            }
        }
    })
    let listening=await startListening();
    
    await tjs.makeDir(path.join(wwwroot,__name__,'..','state'),{recursive:true});
    let pxseedloaderStateFile=await tjs.open(path.join(wwwroot,__name__,'..','state','pxseedloader.json'),'w');
    try{
        await pxseedloaderStateFile.write(new TextEncoder().encode(JSON.stringify(pxseedhttpserver.config)))
    }catch(err:any){console.error(err.toString())}
    
    console.warn('serving on :'+listening.port);
    let webuientry='partic2/packageManager/webui';
    let entryUrl=`http://127.0.0.1:${listening.port}${pxseedBase}/www/index.html?__jsentry=pxseedServer2023%2fwebentry&__redirectjsentry=${encodeURIComponent(webuientry)}&__pxprpcKey=${pxseedhttpserver.config.pxprpcKey}`;
    console.warn('entry url:'+entryUrl)
    
    await pxseedhttpserver.setupHttpServerHandler()
    pxseedhttpserver.pxseedRunStartupModules();
    try{
        let invoker1=new rtbridgeInvoker();
        await invoker1.useClient(pxprpcRuntimeBridgeClient);

        let onChange=await invoker1.variable_on_change();
        onChange.poll((err,result)=>{
            if(err!==null)return;
            if(result==='pxseedloader.event.request_ui'){
                openWebviewForEntry(entryUrl);
            }
        });
        await invoker1.variable_set('pxseedloader.event.request_ui',String(GetCurrentTime().getTime()))
    }finally{
    }
    
})();