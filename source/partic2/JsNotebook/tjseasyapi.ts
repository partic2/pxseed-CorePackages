
import { ExtendStreamReader, utf8conv } from "partic2/CodeRunner/jsutils2";
import { buildTjs } from "partic2/tjshelper/tjsbuilder";
import { TjsReaderDataSource, TjsWriterDataSink } from "partic2/tjshelper/tjsutil";
import {assert, logger, mutex, requirejs, sleep} from "partic2/jsutils1/base";
import { future, Task } from "partic2/jsutils1/base";
import { openConnectionFromUrl, listPersistentRegistered, RpcSerializeMagicMark } from "partic2/pxprpcClient/registry";
import { TaskLocalEnv } from "partic2/CodeRunner/CodeContext";
import {defaultFileSystem, ensureDefaultFileSystem, SimpleFileSystem, simpleFileSystemHelper, TjsSfs} from 'partic2/CodeRunner/JsEnviron'
import { getNodeCompatApi } from "pxseedBuildScript/util";
import { getWWWRoot } from "partic2/jsutils1/webutils";
import { RpcExtendClient1 } from "pxprpc/extend";
import { Client } from "pxprpc/base";

const __name__=requirejs.getLocalRequireModule(require);

let log=logger.getLogger(__name__);

export class TjsUtilsProcess{
	stdin:WritableStream<Uint8Array>
	stdout:ReadableStream<Uint8Array>
	stderr:ReadableStream<Uint8Array>
	[RpcSerializeMagicMark]={}
	constructor(public tjsProc:tjs.Process,public args:string[]){
		this.stdin=new WritableStream(new TjsWriterDataSink(this.tjsProc.stdin!));
		this.stdout=new ReadableStream(new TjsReaderDataSource(this.tjsProc.stdout!));
		this.stderr=new ReadableStream(new TjsReaderDataSource(this.tjsProc.stderr!));
	}
	async writeStdin(data:Uint8Array|string){
		if(typeof data=='string'){
			data=utf8conv(data);
		}
		let w=this.stdin.getWriter();
		try{
			return w.write(data)
		}finally{
			w.releaseLock();
		}
	}
	async writeStdinUtf8(data:string){
		return await this.writeStdin(data);
	}
	protected nextStdoutChunk:future<Uint8Array>|null=null;
	async readStdout(){
		if(this.nextStdoutChunk!=null)return this.nextStdoutChunk.get();
		this.nextStdoutChunk=new future();
		let r=new ExtendStreamReader(this.stdout.getReader());
		try{
			let rr=await r.read();
			assert(!rr.done,'EOF reached')
			this.nextStdoutChunk.setResult(rr.value);
			this.nextStdoutChunk=null;
			return rr.value!;
		}catch(err){
			this.nextStdoutChunk!.setException(err);
			throw err;
		}finally{
			r.releaseLock();
		}
	}
	async readStdoutUtf8(){
		return utf8conv(await this.readStdout())
	}
	protected nextStderrChunk:future<Uint8Array>|null=null;
	async readStderr(){
		if(this.nextStderrChunk!=null)return this.nextStderrChunk.get();
		this.nextStderrChunk=new future();
		let r=new ExtendStreamReader(this.stderr.getReader());
		try{
			let rr=await r.read();
			assert(!rr.done,'EOF reached')
			this.nextStderrChunk.setResult(rr.value);
			this.nextStderrChunk=null;
			return rr.value!;
		}catch(err){
			this.nextStderrChunk!.setException(err);
			throw err;
		}finally{
			r.releaseLock();
		}
	}
	async readStderrUtf8(){
		return utf8conv(await this.readStderr());
	}
	async readAllOutputs(){
		let o=new ExtendStreamReader(this.stdout.getReader());
		let e=new ExtendStreamReader(this.stderr.getReader());
		try{
			return {
				out:await o.readAll(),
				err:await e.readAll()
			}
		}finally{
			e.releaseLock();
			e.releaseLock();
		}
	}
	async readAllOutputsInString(){
		let r=await this.readAllOutputs();
		return {
			out:utf8conv(r.out),
			err:utf8conv(r.err)
		}
	}
	async openInNotebookWebui(opt?:{forwardClose:boolean}){
		let env=TaskLocalEnv.get();
		if(env?.jsnotebook?.callFunctionInNotebookWebui!=undefined){
			let stdioSource={
				[RpcSerializeMagicMark]:{},
				readStdoutUtf8:this.readStdoutUtf8.bind(this),
				readStderrUtf8:this.readStderrUtf8.bind(this),
				writeStdinUtf8:this.writeStdinUtf8.bind(this),
				close:this.kill.bind(this),
    			waitClosed:this.wait.bind(this),
			}
			if(opt?.forwardClose===false){
				stdioSource.close=async ()=>{};
			}
			env.jsnotebook.callFunctionInNotebookWebui('partic2/JsNotebook/fileviewer','openStdioConsoleWebui',[stdioSource,{
				title:this.args.join(' ')
			}]);
		}
	}
	logStdoutAndStderr(){
		let that=this;
		return Task.fork(function*(){
			yield Promise.any([
				Task.fork(function*(){
					while(true){
						let r=yield* Task.yieldWrap(that.readStdoutUtf8());
						log.info(r);
					}
				}).run(),
				Task.fork(function*(){
					while(true){
						let r=yield* Task.yieldWrap(that.readStderrUtf8());
						log.warn(r);
					}
				}).run()
			])
		}).run();
	}
	async wait(){
		return this.tjsProc.wait();
	}
	async kill(){
		return this.tjsProc.kill();
	}
}

export async function newTjsUtilsProcess(args:string[],tjsImpl?:typeof tjs,opt?:{cwd:string}){
	if(tjsImpl==undefined)tjsImpl=await buildTjs();
	return new TjsUtilsProcess(await tjsImpl.spawn(args,{stdin:'pipe',stdout:'pipe',stderr:'pipe',cwd:opt?.cwd}),args)
}

export let files={
	tjs:null as typeof tjs|null,
	simple:null as SimpleFileSystem|null,
	initmtx:new mutex(),
	osPathSep:'/',
	async init(){
		await ensureDefaultFileSystem();
		this.simple=defaultFileSystem!;
	},
	async whichExecutable(name:string):Promise<string|null>{
		let tjsi=this.tjs!;
        let path1=tjsi.env.PATH;
        let pathsSep=path1.includes(';')?';':':';
        let path1List=path1.split(pathsSep);
        let found:string|null=null;
        for(let t1 of path1List){
            try{
                let t2=t1+this.osPathSep+name;
                await tjsi.stat(t2);
                found=t2;
                break;
            }catch(err){};
            try{
                let t2=t1+this.osPathSep+name+'.exe';
                await tjsi.stat(t2);
                found=t2;
                break;
            }catch(err){};
        }
        return found;
	},
	pathJoin(...names:string[]){
		return this.pathJoin2(names);
	},
	pathJoin2(names:string[],sep?:string){
		let parts=[] as string[];
		for(let t1 of names){
			for(let t2 of t1.split(/[\\\/]/)){
				if(t2==='..' && parts.length>=1){
					parts.pop();
				}else if(t2==='.'){
					//skip
				}else{
					parts.push(t2);
				}
			}
		}
		let fullpath=parts.join(sep??this.osPathSep);
		return fullpath
	},
	async copySingleFile(src:string,dest:string,opt?:{srcFs?:SimpleFileSystem,destFs?:SimpleFileSystem}){
		opt=opt??{};
		if(opt.srcFs==undefined)opt.srcFs=this.simple!
		if(opt.destFs==undefined)opt.destFs=this.simple!
		await simpleFileSystemHelper.copyFile(opt.srcFs!,src,dest,opt.destFs!);
	},
	async copyDir(srcDir:string,destDir:string,opt?:{ignore?:(name:string,path:string)=>boolean,maxDepth?:number,confilctPolicy?:'overwrite'|'skip'|'most recent',srcFs?:SimpleFileSystem,destFs?:SimpleFileSystem}){
		opt=opt??{};
		if(opt.srcFs==undefined)opt.srcFs=this.simple!;
		if(opt.destFs==undefined)opt.destFs=this.simple!;
		if(opt.ignore==undefined)opt.ignore=()=>false;
		if(opt.maxDepth==undefined)opt.maxDepth=1000;
		opt.confilctPolicy=opt.confilctPolicy??'overwrite';
		if(opt.maxDepth<=0)return;
		if(opt.srcFs===opt.destFs && srcDir===destDir)return;
        await opt.destFs!.mkdir(destDir);
        let children=await opt.srcFs!.listdir(srcDir);
        for(let t1 of children){
            if(opt.ignore(t1.name,[srcDir,t1.name].join('/'))){
                continue;
            }
            if(t1.type=='dir'){
                await this.copyDir([srcDir,t1.name].join('/'),[destDir,t1.name].join('/'),{...opt,maxDepth:opt.maxDepth-1});
            }else if(t1.type=='file'){
                let destPath=[destDir,t1.name].join('/')
                let srcPath=[srcDir,t1.name].join('/');
                let needCopy=false;
				if(opt.confilctPolicy==='most recent'){
					try{
						let dfile=await opt.destFs!.stat(destPath);
						let sfile2=await opt.srcFs!.stat(srcPath);
						if(dfile.mtime<sfile2.mtime){
							needCopy=true;
						}
					}catch(e){
						needCopy=true;
					}
				}else if(opt.confilctPolicy==='overwrite'){
					needCopy=true;
				}else if(opt.confilctPolicy==='skip'){
					if(await opt.destFs!.filetype(destPath)==='none'){
						needCopy=true;
					}
				}else{
					assert(false,'Invalid parameter:opt.conflictPolicy');
				}
                if(needCopy){
					await this.copySingleFile(srcPath,destPath,opt);
                }
            }
        }
	},
	async copyFileTree(srcFile:string,destFile:string,opt?:{ignore?:(name:string,path:string)=>boolean,maxDepth?:number,confilctPolicy?:'overwrite'|'skip'|'most recent',srcFs?:SimpleFileSystem,destFs?:SimpleFileSystem}){
		opt=opt??{};
		if(opt.srcFs==undefined)opt.srcFs=this.simple!;
		if(opt.destFs==undefined)opt.destFs=this.simple!;
		if(opt.ignore==undefined)opt.ignore=()=>false;
		if(opt.maxDepth==undefined)opt.maxDepth=1000;
		opt.confilctPolicy=opt.confilctPolicy??'overwrite';
		if(await opt.srcFs!.filetype(srcFile)==='dir'){
			await this.copyDir(srcFile,destFile,opt);
		}else{
			await this.copySingleFile(srcFile,destFile,opt);
		}
	},
	async connectPxprpc(url:string):Promise<SimpleFileSystem>{
		let conn=await openConnectionFromUrl(url);
		assert(conn!=null);
		let rpc1=await new RpcExtendClient1(new Client(conn)).init();
		let {tjsFrom}=await import('partic2/tjshelper/tjsonjserpc');
		let sfs=new TjsSfs().from(await tjsFrom(rpc1));
		await sfs.ensureInited();
		(sfs as any).close=function(){
			rpc1.close();
		}
		return sfs;
	},
	async openFileBrowserInNotebook(fs:SimpleFileSystem,initdir?:string){
		let env=TaskLocalEnv.get();
		if(env?.jsnotebook?.callFunctionInNotebookWebui!=undefined){
			if((fs as any)[RpcSerializeMagicMark]==undefined){
				(fs as any)[RpcSerializeMagicMark]={};
			}
			env.jsnotebook.callFunctionInNotebookWebui('partic2/JsNotebook/filebrowser','openFileBrowserWindowForSimpleFileSystem',
				[{fs,title:'File browser',initdir}]);
		}
	},
	async openFileBrowserWindowForSimpleFileSystemToSelect(fs:SimpleFileSystem,initdir?:string){
		let fut=new future<string[]|null>()
		let env=TaskLocalEnv.get();
		if(env?.jsnotebook?.callFunctionInNotebookWebui!=undefined){
			if((fs as any)[RpcSerializeMagicMark]==undefined){
				(fs as any)[RpcSerializeMagicMark]={};
			}
			if((fut as any)[RpcSerializeMagicMark]==undefined){
				(fut as any)[RpcSerializeMagicMark]={};
			}
			await env.jsnotebook.callFunctionInNotebookWebui('partic2/JsNotebook/filebrowser','openFileBrowserWindowForSimpleFileSystemToSelect',
				[{fs,title:'File browser',initdir,selectFile:fut}]);
			return fut.get(); 
		}
	}
}

requirejs.setAsynchronousInitializer(exports,async ()=>{
	try{
		await Promise.race([files.init(),sleep(100)]);
	}catch(err){};
})

