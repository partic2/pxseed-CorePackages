import { ArrayBufferConcat, ArrayWrap2, assert, future, requirejs } from "partic2/jsutils1/base";
import { defaultFuncMap, RpcExtendClient1, RpcExtendClientObject, RpcExtendServerCallable } from "pxprpc/extend";

import {defaultHttpHandler, defaultRouter} from './pxseedhttpserver'
import { utf8conv } from "partic2/CodeRunner/jsutils2";
import { getRpcFunctionOn } from "partic2/pxprpcBinding/utils";
import { ExtendHttpResponse, WebSocketServerConnection } from "partic2/tjshelper/httpprot";
import { getPersistentRegistered, importRemoteModule, ServerHostRpcName } from "partic2/pxprpcClient/registry";
import { defaultHttpClient } from "partic2/jsutils1/webutils";

let __name__=requirejs.getLocalRequireModule(require);

interface WsFrame{
    isText:boolean;
    data:Uint8Array;
}

const excludeHeaders=new Set<string>([]);


function headersToRecord(headers:Headers):Record<string,string>{
    let result:Record<string,string>={};
    headers.forEach((v,k)=>{result[k]=v});
    return result;
}

function recordToHeader(headers:Record<string,string>):Headers{
    let result=new Headers();
    for(let k in headers){
        let lk=k.toLowerCase();
        if(excludeHeaders.has(lk))continue;
        try{
            result.append(k,headers[k]);
        }catch(err){
        }
    }
    return result;
}

function joinUrlPath(base:string,rest:string):string{
    let base2=base.endsWith('/')?base.slice(0,-1):base;
    let result=base2+rest;
    return result===''?'/':result;
}

class HttpSession{
    request:Request|null=null;
    response:Response|null=null;
    requestBody=new ArrayWrap2<Uint8Array>();
    responseBody:ReadableStreamDefaultReader<Uint8Array>|null=null;
    closed=false;
    protocol:'http'|'ws'='http';
    websocketSend=new ArrayWrap2<WsFrame>();
    websocketRecv=new ArrayWrap2<WsFrame>();
    websocketAccepted=false;
    //Resolved once remote handler accepted, or handler finished without accepting.
    websocketAcceptedFuture=new future<boolean>();
    async doFetch(){
        this.response=await defaultHttpHandler.onfetch(this.request!);
        this.responseBody=this.response!.body?.getReader()??null;
    }
    async doWebsocket(){
        try{
            await defaultHttpHandler.onwebsocket({
                request:this.request!,
                accept:async ()=>{
                    this.websocketAccepted=true;
                    this.websocketAcceptedFuture.setResult(true);
                    return {
                        send:async (obj: Uint8Array | string | Array<Uint8Array>)=>{
                            if(this.closed)throw new Error('Websocket closed.');
                            if(obj instanceof Array){
                                this.websocketSend.queueSignalPush({isText:false,data:new Uint8Array(ArrayBufferConcat(obj))});
                            }else if(typeof obj==='string'){
                                this.websocketSend.queueSignalPush({isText:true,data:utf8conv(obj)});
                            }else{
                                this.websocketSend.queueSignalPush({isText:false,data:obj});
                            }
                        },
                        receive:async ()=>{
                            if(this.closed)throw new Error('Websocket closed.');
                            let frame=await this.websocketRecv.queueBlockShift();
                            return frame.isText?new TextDecoder().decode(frame.data):frame.data;
                        },
                        close:()=>{
                            this.closed=true;
                            this.websocketRecv.cancelWaiting();
                            this.websocketSend.cancelWaiting();
                        }
                    }
                }
            })
        }catch(err){
            //Ignore handler error, forwarder only need to know whether accepted.
        }finally{
            this.websocketAcceptedFuture.setResult(this.websocketAccepted);
        }
    }
    async close(){
        if(this.closed)return;
        this.closed=true;
        this.websocketRecv.cancelWaiting();
        this.websocketSend.cancelWaiting();
        this.requestBody.cancelWaiting();
        try{
            await this.responseBody?.cancel();
        }catch(err){
        }
    }
}

defaultFuncMap[__name__+'.newHttpSession']=new RpcExtendServerCallable(async (requestInit:Uint8Array)=>{
    let {url,method,headers,protocol,hasBody}=JSON.parse(utf8conv(requestInit));
    let session=new HttpSession();
    session.protocol=protocol;
    let body:ReadableStream|null=null;
    let method2=String(method).toUpperCase();
    if(protocol==='http' && hasBody===true && !['GET','HEAD'].includes(method2)){
        body=new ReadableStream({
            pull:async (controller: ReadableStreamDefaultController)=>{
                try{
                    let chunk=await session.requestBody.queueBlockShift();
                    if(chunk.length>0){
                        controller.enqueue(chunk);
                    }else{
                        controller.close();
                    }
                }catch(err){
                    controller.error(err);
                }
            }
        });
    }
    let req=new Request(url,{headers:recordToHeader(headers),method,body,duplex: 'half'} as RequestInit);
    session.request=req;
    return session
}).typedecl('b->o')
defaultFuncMap[__name__+'.writeHttpRequestBody']=new RpcExtendServerCallable(async (session:HttpSession,data:Uint8Array)=>{
    if(session.closed)throw new Error('Http session closed');
    if(session.protocol!=='http')throw new Error('Not a http session');
    session.requestBody.queueSignalPush(data);
}).typedecl('ob->');
defaultFuncMap[__name__+'.writeWebSocketFrame']=new RpcExtendServerCallable(async (session:HttpSession,isText:boolean,data:Uint8Array)=>{
    if(session.closed)throw new Error('Websocket closed.');
    if(session.protocol!=='ws')throw new Error('Not a websocket session');
    session.websocketRecv.queueSignalPush({isText:isText===true,data});
}).typedecl('ocb->');
defaultFuncMap[__name__+'.readWebSocketFrame']=new RpcExtendServerCallable(async (session:HttpSession)=>{
    if(session.protocol!=='ws')throw new Error('Not a websocket session');
    //Deliver frames queued before close, so 'send' followed by 'close' won't lost data.
    if(session.closed && session.websocketSend.arr().length===0)throw new Error('Websocket closed.');
    let frame=await session.websocketSend.queueBlockShift();
    return [frame.isText,frame.data];
}).typedecl('o->cb');
defaultFuncMap[__name__+'.fetchHttpResponse']=new RpcExtendServerCallable(async (session:HttpSession)=>{
    if(session.protocol==='http'){
        await session.doFetch();
        let {status,statusText,headers:header2}=session.response!
        let respHeaders=header2;
        let headerPairs:Array<[string,string]>=[];
        let getSetCookie=(respHeaders as any).getSetCookie;
        let hasGetSetCookie=typeof getSetCookie==='function';
        if(hasGetSetCookie){
            for(let c of getSetCookie.call(respHeaders)){
                headerPairs.push(['set-cookie',c]);
            }
        }
        respHeaders.forEach((v,k)=>{
            if(hasGetSetCookie && k.toLowerCase()==='set-cookie')return;
            headerPairs.push([k,v]);
        });
        return utf8conv(JSON.stringify({status,statusText,headers:headerPairs}));
    }else if(session.protocol==='ws'){
        //Handler may keep running forever(while receiving frames),So don't await it here.
        session.doWebsocket().catch(()=>{});
        let websocketAccepted=await session.websocketAcceptedFuture.get();
        return utf8conv(JSON.stringify({websocketAccepted}));
    }else{
        throw new Error('Unknown protocol:'+session.protocol)
    }
}).typedecl('o->b');
defaultFuncMap[__name__+'.readHttpResponseBody']=new RpcExtendServerCallable(async (session:HttpSession)=>{
    if(session.closed){
        throw new Error('Http session closed');
    }else if(session.protocol==='http'){
        if(session.responseBody==null){
            return new Uint8Array(0);
        }
        let readResult=await session.responseBody.read();
        if(readResult.done){
            return new Uint8Array(0);
        }else{
            return readResult.value;
        }
    }else{
        throw new Error('Not a http session');
    }
}).typedecl('o->b');

let rpcObjectFree=new FinalizationRegistry((session:RpcExtendClientObject)=>{
    session.free().catch(()=>{});
})

export class HttpRequestForwardOnRpc{
    constructor(public client1:RpcExtendClient1){}
    async fetch(req:Request):Promise<Response>{
        let {url,method,headers:headers2}=req;
        let headers=headersToRecord(headers2);
        let hasBody=req.body!=null && !['GET','HEAD'].includes(method.toUpperCase())
            && headers2.get('content-length')?.trim()!=='0';
        let newHttpSession=await getRpcFunctionOn(this.client1,__name__+'.newHttpSession','b->o');
        let httpSession=await newHttpSession!.call(utf8conv(JSON.stringify({url,method,headers,protocol:'http',hasBody}))) as RpcExtendClientObject;
        let freed=false;
        let freeSession=()=>{
            if(!freed){
                freed=true;
                httpSession.free().catch(()=>{});
            }
        };
        try{
            if(hasBody){
                let writeHttpRequestBody=await getRpcFunctionOn(this.client1,__name__+'.writeHttpRequestBody','ob->');
                (async ()=>{
                    let reader=req.body!.getReader();
                    try{
                        for(let readResult=await reader.read();!readResult.done;readResult=await reader.read()){
                            await writeHttpRequestBody!.call(httpSession,readResult.value);
                        }
                        await writeHttpRequestBody!.call(httpSession,new Uint8Array(0));
                    }catch(err){
                        freeSession();
                        try{await reader.cancel();}catch(err2){}
                    }finally{
                        try{reader.releaseLock();}catch(err){}
                    }
                })();
            }
            let fetchHttpResponse=await getRpcFunctionOn(this.client1,__name__+'.fetchHttpResponse','o->b');
            let readHttpResponseBody=await getRpcFunctionOn(this.client1,__name__+'.readHttpResponseBody','o->b');

            let {status,statusText,headers:respHeaders}=JSON.parse(utf8conv(await fetchHttpResponse!.call(httpSession) as Uint8Array));
            let resp2=new ExtendHttpResponse(new ReadableStream({
                pull:async (controller: ReadableStreamDefaultController)=>{
                    try{
                        let chunk=await readHttpResponseBody!.call(httpSession) as Uint8Array;
                        if(chunk.length>0){
                            controller.enqueue(chunk);
                        }else{
                            controller.close();
                            freeSession();
                        }
                    }catch(err){
                        freeSession();
                        try{controller.error(err);}catch(err2){}
                    }
                },
                cancel:()=>{
                    freeSession();
                }
            }),{status,statusText,headers:respHeaders});
            rpcObjectFree.register(resp2,httpSession);
            return resp2;
        }catch(err:any){
            freeSession();
            return new Response(err.toString(),{status:504})
        }
    }
    async websocket(ctl:{
            request:Request
            accept:()=>Promise<WebSocketServerConnection> //Only accept before 'onwebsocket' resolved.
        }):Promise<void>{
        let {url,method,headers:headers2}=ctl.request;
        let headers=headersToRecord(headers2);
        let httpSession:RpcExtendClientObject|null=null;
        let conn:WebSocketServerConnection|null=null;
        let handedOff=false;
        try{
            let newHttpSession=await getRpcFunctionOn(this.client1,__name__+'.newHttpSession','b->o');
            httpSession=await newHttpSession!.call(utf8conv(JSON.stringify({url,method,headers,protocol:'ws'}))) as RpcExtendClientObject;
            let fetchHttpResponse=await getRpcFunctionOn(this.client1,__name__+'.fetchHttpResponse','o->b');
            let readWebSocketFrame=await getRpcFunctionOn(this.client1,__name__+'.readWebSocketFrame','o->cb');
            let writeWebSocketFrame=await getRpcFunctionOn(this.client1,__name__+'.writeWebSocketFrame','ocb->');
            let {websocketAccepted}=JSON.parse(utf8conv(await fetchHttpResponse!.call(httpSession) as Uint8Array));
            if(!websocketAccepted){
                return;
            }
            conn=await ctl.accept();
            let session=httpSession;
            let connection=conn;
            handedOff=true;
            Promise.race([(async ()=>{
                while(true){
                    let chunk=await connection.receive();
                    let isText=typeof chunk==='string';
                    await writeWebSocketFrame!.call(session,isText,isText?utf8conv(chunk as string):chunk as Uint8Array);
                }
            })(),(async ()=>{
                while(true){
                    let frame=await readWebSocketFrame!.call(session) as [boolean, Uint8Array];
                    await connection.send(frame[0]?new TextDecoder().decode(frame[1]):frame[1]);
                }
            })()]).catch((err)=>{
            }).finally(()=>{
                session.free().catch(()=>{});
                connection.close();
            })
        }catch(err){
            conn?.close();
        }finally{
            if(!handedOff){
                httpSession?.free().catch(()=>{});
            }
        }
    }
}

export async function __serverHostForwardHttpRequestToRpcWorker(prefix:string,rpc:string|null){
    if(rpc==null){
        defaultRouter.setHandler(prefix,null);
    }else{
        let clientInfo=await getPersistentRegistered(rpc);
        if(clientInfo==null){
            throw new Error('RPC client not registered:'+rpc);
        }
        defaultRouter.setHandler(prefix,new HttpRequestForwardOnRpc(await clientInfo.ensureConnected()));
    }
}

export async function __serverHostForwardHttpRequestToNewUrl(prefix:string,newprefix:string){
    assert(prefix!=newprefix);
    defaultRouter.setHandler(prefix,{
        fetch:async (req)=>{
            let url2=new URL(req.url);
            url2.pathname=joinUrlPath(newprefix,url2.pathname.substring(prefix.length));
            let init:RequestInit={method:req.method,headers:req.headers};
            if(req.body!=null && !['GET','HEAD'].includes(req.method.toUpperCase())){
                (init as any).body=req.body;
                (init as any).duplex='half';
            }
            let req2=new Request(url2.toString(),init);
            try{
                return await defaultRouter.onfetch(req2);
            }catch(err:any){
                return new Response(err.toString(),{status:502});
            }
        },
        websocket:async (ws)=>{
            let url2=new URL(ws.request.url);
            url2.pathname=joinUrlPath(newprefix,url2.pathname.substring(prefix.length));
            let init:RequestInit={method:ws.request.method,headers:ws.request.headers};
            if(ws.request.body!=null){
                (init as any).body=ws.request.body;
                (init as any).duplex='half';
            }
            let req2=new Request(url2.toString(),init);
            try{
                await defaultRouter.onwebsocket({request:req2,accept:(...args)=>ws.accept(...args)});
            }catch(err){
            }
        }
    });
}

export async function __serverHostForwardHttpRequestToOtherHost(prefix:string,newhost:string){
    defaultRouter.setHandler(prefix,{
        fetch: async (req) => {
            let url2 = new URL(req.url);
            let newhostURL=new URL(newhost);
            newhostURL.pathname=joinUrlPath(newhostURL.pathname,url2.pathname.substring(prefix.length));
            newhostURL.search=url2.search;
            let hasBody=req.body!=null && !['GET','HEAD'].includes(req.method.toUpperCase());
            const headers = req.headers;
            headers.set('Host', newhostURL.host);
            try{
                let resp=await defaultHttpClient.fetch(newhostURL.toString(), {
                    method: req.method,
                    headers: headers,
                    body: hasBody?req.body:undefined,
                    duplex: 'half'
                } as RequestInit);
                return new Response(resp.body,{
                    status:resp.status,
                    statusText:resp.statusText,
                    headers:resp.headers
                });
            }catch(err:any){
                return new Response(err.toString(),{status:502});
            }
        },
        websocket:async (ws)=>{
            let rws:WebSocket|null=null;
            let lws:WebSocketServerConnection|null=null;
            let closedOnce=false;
            let closeBoth=()=>{
                if(closedOnce)return;
                closedOnce=true;
                try{rws?.close();}catch(err){}
                try{lws?.close();}catch(err){}
            };
            try{
                let url2 = new URL(ws.request.url);
                let newhostURL=new URL(newhost);
                newhostURL.pathname=joinUrlPath(newhostURL.pathname,url2.pathname.substring(prefix.length));
                newhostURL.search=url2.search;
                if(newhostURL.protocol!=='ws:' && newhostURL.protocol!=='wss:'){
                    newhostURL.protocol=url2.protocol=='https:'?'wss:':'ws:';
                }
                let handshakeHeaders=ws.request.headers;
                let protocols:string[]=[];
                let protocolHeader=ws.request.headers.get('sec-websocket-protocol');
                if(protocolHeader!=null){
                    protocols=protocolHeader.split(',').map((t1)=>t1.trim()).filter((t1)=>t1.length>0);
                }
                if(protocols.length>0){
                    handshakeHeaders.set('sec-websocket-protocol',protocols.join(', '));
                }
                let rws2!:WebSocket;
                try{
                    rws2=new (WebSocket as any)(newhostURL.toString(),{headers:handshakeHeaders});
                }catch(err){
                    rws2=new WebSocket(newhostURL.toString(),protocols);
                }
                rws=rws2;
                rws2.binaryType='arraybuffer';
                await new Promise<void>((resolve,reject)=>{
                    rws2.onopen=()=>{
                        resolve();
                    }
                    rws2.onerror=err=>{
                        reject(err);
                    }
                });
                let lws2=await ws.accept();
                lws=lws2;
                rws2.onmessage=(msg)=>{
                    let data=typeof msg.data==='string'?msg.data:new Uint8Array(msg.data as ArrayBuffer);
                    lws2.send(data).catch(()=>closeBoth());
                };
                rws2.onclose=()=>closeBoth();
                rws2.onerror=()=>closeBoth();
                (async ()=>{
                    while(rws2.readyState===WebSocket.OPEN){
                        let chunk=await lws2.receive();
                        rws2.send(chunk);
                    }
                })().catch(()=>{
                    closeBoth();
                });
            }catch(err){
                closeBoth();
            }
        }
    });
}

export async function forwardHttpRequestToRpcWorker(prefix:string,rpc:string|null){
    let httpforward=await importRemoteModule(await (await getPersistentRegistered(ServerHostRpcName))!.ensureConnected(),__name__) as typeof import('./httpforward');
    await httpforward.__serverHostForwardHttpRequestToRpcWorker(prefix,rpc);
}

export async function forwardHttpRequestToNewUrl(prefix:string,newprefix:string){
    let httpforward=await importRemoteModule(await (await getPersistentRegistered(ServerHostRpcName))!.ensureConnected(),__name__) as typeof import('./httpforward');
    await httpforward.__serverHostForwardHttpRequestToNewUrl(prefix,newprefix);
}

//SECURITY:Origin data will be exposed to the new host.
export async function forwardHttpRequestToOtherHost(prefix:string,newhost:string){
    let httpforward=await importRemoteModule(await (await getPersistentRegistered(ServerHostRpcName))!.ensureConnected(),__name__) as typeof import('./httpforward');
    await httpforward.__serverHostForwardHttpRequestToOtherHost(prefix,newhost);
}

let serverHostHttpRequestHandler:HttpRequestForwardOnRpc|null=null;

export async function getServerHostHttpRequestHandler(){
    if(serverHostHttpRequestHandler==null){
        serverHostHttpRequestHandler=new HttpRequestForwardOnRpc(await (await getPersistentRegistered(ServerHostRpcName))!.ensureConnected());
    }
    return serverHostHttpRequestHandler;
}
