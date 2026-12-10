import { ArrayBufferConcat, ArrayWrap2, Ref2, Task,  future, requirejs ,TaskLocalRef, mutex, sleep, GetCurrentTime, TaskLocalLogHandler, LogHandlerArg0} from "partic2/jsutils1/base";


let __name__=requirejs.getLocalRequireModule(require);

export {TaskLocalRef};

let utf8decoder=new TextDecoder();
let utf8encoder=new TextEncoder();
export function utf8conv(s:string):Uint8Array;
export function utf8conv(u8:Uint8Array):string;
export function utf8conv(input:string|Uint8Array):Uint8Array|string{
    if(typeof input==='string'){
        return utf8encoder.encode(input);
    }else{
        return utf8decoder.decode(input);
    }
}

export function u8hexconv(s:string):Uint8Array;
export function u8hexconv(u8:Uint8Array):string;
export function u8hexconv(input:string|Uint8Array):Uint8Array|string{
	if(typeof input==='string'){
		let hex=input;
		hex=hex.replace(/[^0-9a-fA-F]/g,'');
		let bytes=new Uint8Array(hex.length>>1);
		for(let t1=0;t1<hex.length;t1+=2){
			bytes[t1>>1]=parseInt(hex.substring(t1,t1+2),16);
		}
		return bytes;
	}else{
		let b=input;
		let hex='';
		for(let t1 of b){
			let ch=t1.toString(16);
			hex+=ch.length==2?ch:'0'+ch;
		}
		return hex; 
	}
}

export class ExtendStreamReader implements ReadableStreamDefaultReader<Uint8Array>{
	constructor(public wrapped:ReadableStreamDefaultReader<Uint8Array>){}
	protected readBuffers=new ArrayWrap2<Uint8Array|null>();
	async read(): Promise<ReadableStreamReadResult<Uint8Array>> {
		this.onReadRequest();
		let next=await this.readBuffers.queueBlockShift();
		if(next!=null){
			return {done:false,value:next};
		}else{
			return {done:true,value:next};
		}
	}
	protected async onReadRequest(){
		//XXX:retry on next tick?
		if(this.readBuffers.arr().length==0){
			let next=await this.wrapped.read();
			if(next.done && next.value==undefined){
				this.readBuffers.queueSignalPush(null);
			}else{
				this.readBuffers.queueSignalPush(next.value!);
			}
		}
	}
	//push buffer back, like 'ungetc'.
	unshiftBuffer(data:Uint8Array){
		if(this.readBuffers.arr().length===0){
			this.readBuffers.queueSignalPush(data);
		}else{
			this.readBuffers.arr().unshift(data);
		}
	}
	cancelWaiting(){
		this.readBuffers.cancelWaiting();
	}
	releaseLock(): void {
		this.wrapped.releaseLock();
	}
	closed: Promise<any>=this.wrapped.closed;
	cancel(reason?: any): Promise<void> {
		return this.wrapped.cancel(reason);
	}
	async readUntil(mark:Uint8Array|number):Promise<Uint8Array>{
		if(typeof mark==='number'){
			mark=new Uint8Array([mark]);
		}
		let concated:Uint8Array|null=null;
		let t1=0;
		for(let readTryCount=0;readTryCount<0x10000000;readTryCount++){
			let chunk=await this.read();
			if(!chunk.done){
				if(concated==null){
					concated=chunk.value;
				}else{
					//slow but simple
					concated=new Uint8Array(ArrayBufferConcat([concated,chunk.value]));
				}
				let markMatched=false;
				let t2=0;
				let t3=concated.length-mark.length
				for(t2=t1;t2<=t3;t2++){
					t2=concated.indexOf(mark[0],t2);
					if(t2<0)break;
					markMatched=true;
					for(let t4=1;t4<mark.length;t4++){
						if(concated[t2+t4]!==mark[t4]){
							markMatched=false;
							break;
						}
					}
					if(markMatched)break;
				}
				if(markMatched){
					if(t2+mark.length<concated.length){
						this.unshiftBuffer(new Uint8Array(
							concated.buffer,concated.byteOffset+t2+mark.length,concated.length-t2-mark.length));
					}
					return new Uint8Array(concated.buffer,concated.byteOffset,t2+mark.length);
				}else{
					t1=t3+1;
				}
			}else{
				if(concated!=null)this.unshiftBuffer(concated);
				throw new Error('No mark found before EOF occured');
			}
		}
		throw new Error('Too much read try');
	}
    async readInto(buffer:Uint8Array,writePos?:Ref2<number>){
		if(buffer.byteLength-(writePos?.get()??0)<=0)return 0;
        let nextPart=await this.read();
        if(nextPart.value!=undefined){
            let writeAt=0;
            if(writePos!=undefined)writeAt=writePos.get();
            let readBytes=Math.min(buffer.byteLength-writeAt,nextPart.value.byteLength);
            if(readBytes<nextPart.value.byteLength){
                let remain=new Uint8Array(nextPart.value.buffer,nextPart.value.byteOffset+readBytes,nextPart.value.byteLength-readBytes);
                this.unshiftBuffer(remain);
            }
            buffer.set(new Uint8Array(nextPart.value.buffer,nextPart.value.byteOffset,readBytes),writeAt);
            if(writePos!=undefined)writePos.set(writeAt+readBytes);
            return readBytes;
        }
        throw new Error('stream closed')
    }
	async readForNBytes(count:number){
		let b=new Uint8Array(count);
		let pos=new Ref2<number>(0);
		for(let t1=0;t1<0x7fffff;t1++){
			await this.readInto(b,pos);
			if(pos.get()==b.byteLength)break;
		}
		return b;
	}
	async readAll(){
		let chunks=new Array<Uint8Array>();
		for(let t1=0;t1<0x7fffff;t1++){
			let chunk=await this.read();
			if(!chunk.done){
				chunks.push(chunk.value);
			}else{
				break;
			}
		}
		return new Uint8Array(ArrayBufferConcat(chunks));
	}
}


//also useful for string template
export type RecursiveIteratable<T>=Iterable<T|RecursiveIteratable<T>|Promise<T>>;
export async function FlattenArray<T>(source:RecursiveIteratable<T>){
    let parts=[] as T[];
    for(let t1 of source){
        if(t1 instanceof Promise){
            parts.push(await t1);
        }else if(t1==null){
        }else if(typeof(t1)==='object' && (Symbol.iterator in t1)){
            parts.push(...await FlattenArray(t1));
        }else{
            parts.push(t1);
        }
    }
    return parts;
}
//Promise will be ignored
export function FlattenArraySync<T>(source:RecursiveIteratable<T>){
    let parts=[] as T[];
    for(let t1 of source){
        if(t1 instanceof Promise){
        }else if(t1==null){
        }else if(typeof(t1)==='object' && (Symbol.iterator in t1)){
            parts.push(...FlattenArraySync(t1));
        }else{
            parts.push(t1);
        }
    }
    return parts;
}

export class Singleton<T> extends future<T>{
    constructor(protected init:()=>Promise<T>){super()}
	protected initing=false;
    async get(){
		if(!this.done && !this.initing){
			this.initing=true;
			this.init().then((result)=>{
				this.setResult(result);
				this.initing=false;
			},(err)=>{
				this.setException(err);
				this.initing=false;
			})
		}
        return super.get();
    }
}

export function deepEqual(a:any, b:any) {
	if (a === b) return true;
	if (a === null || b === null || typeof a !== 'object' || typeof b !== 'object') {
	  return false;
	}
	const keysA = Object.keys(a);
	const keysB = Object.keys(b);
	if (keysA.length !== keysB.length) return false;
	for (const key of keysA) {
	  if (!keysB.includes(key) || !deepEqual(a[key], b[key])) {
		return false;
	  }
	}
	return true;
}

export class DebounceCall<T extends (...args: any) => any>{
    protected callId:number=1;
    protected result=new future<ReturnType<T>|undefined>();
    protected mut=new mutex();
	protected canceled=false;
    constructor(public fn:T,public delayMs:number){}
    async call(...args:Parameters<T>):Promise<undefined|ReturnType<T>>{
        if(this.callId==-1){
            //waiting fn return
            return await this.result.get();
        }
        this.callId++;
        let thisCallId=this.callId;
        await sleep(this.delayMs);
		if(this.canceled)return
        if(thisCallId==this.callId){
        try{
            this.callId=-1;
            let r=await this.fn(...args);
            this.result.setResult(r);
        }catch(e){
            this.result.setException(e);
        }finally{
            this.callId=1;
            let r2=this.result;
            this.result=new future();
            return r2.get();
        }}else{
            return await this.result.get();
        }
    }
	cancel(){
		this.result.setResult(undefined);
		this.callId=1;
		this.result=new future();
	}
}

export class ThrottleCall<T extends (...args: any) => any>{
	constructor(public fn:T,public minIntervalMs:number){}
	protected lastCallTime:number=0;
	protected nextCallArgs:Parameters<T>|null=null;
	protected result:future<ReturnType<T>>|null=null;
	async call(...args:Parameters<T>):Promise<undefined|ReturnType<T>>{
		this.nextCallArgs=args;
		if(this.result!=null){
			return await this.result.get();
		}
		this.result=new future();
		let res=this.result;
		let now=GetCurrentTime().getTime();
		if(now<this.lastCallTime+this.minIntervalMs){
			await sleep(this.lastCallTime+this.minIntervalMs-now);
		}
		try{
			let r=await this.fn(...this.nextCallArgs);
			res.setResult(r);
		}catch(e){
			res.setException(e);
		}finally{
			now=GetCurrentTime().getTime();
			this.lastCallTime=now;
			this.nextCallArgs=null;
			this.result=null;
		}
		return await res.get();
    }
}

export function setupAsyncHook(){
	if(!('__onAwait' in Promise)){
		let asyncStackDepth=0;
		let depth0Task:Task<any>|null=null;
		(Promise as any).__onAsyncEnter=()=>{
			if(asyncStackDepth===0)depth0Task=Task.currentTask
			asyncStackDepth++;
		}
		(Promise as any).__onAsyncExit=()=>{
			asyncStackDepth--;
			if(asyncStackDepth===0){Task.currentTask=depth0Task;}
		}
		//Only call ONCE for each 'await'
		(Promise as any).__onAwait=async (p:PromiseLike<any>)=>{
			Task.getAbortSignal()?.throwIfAborted();
			let task=Task.currentTask;
			asyncStackDepth--;
			if(asyncStackDepth===0){Task.currentTask=depth0Task;}
			try{return await p;}finally{
				if(asyncStackDepth===0)depth0Task=Task.currentTask
				asyncStackDepth++;
				Task.currentTask=task;
			}
		}
		//for await (const x of Promise.__onAsyncIter(expr)) body
		(Promise as any).__onAsyncIter=(iterable:any)=>{
			const onAwait=(Promise as any).__onAwait as (p:PromiseLike<any>)=>Promise<any>
			const isThenable=(v:any)=>v!=null && typeof v.then==='function'
			const wrapSyncStep=(r:any)=>{
				if(r.done || !isThenable(r.value))return r
				return onAwait(r.value).then((value:any)=>({done:false,value}))
			}
			if(iterable!=null && typeof iterable[Symbol.asyncIterator]==='function'){
				return {
					[Symbol.asyncIterator](){
						const inner=iterable[Symbol.asyncIterator]()
						return {
							next:(...args:any[])=>onAwait(Promise.resolve().then(()=>inner.next(...args))),
							return:(...args:any[])=>onAwait(Promise.resolve().then(()=>inner.return!=null?inner.return(...args):{done:true,value:undefined})),
							throw:(...args:any[])=>onAwait(Promise.resolve().then(()=>{
								if(inner.throw!=null)return inner.throw(...args)
								throw args[0]
							}))
						}
					}
				}
			}
			if(iterable==null || typeof iterable[Symbol.iterator]!=='function'){
				throw new TypeError('value is not iterable')
			}
			//Adapt a sync iterable like AsyncFromSyncIterator does: a yielded value may be a thenable.
			return {
				[Symbol.asyncIterator](){
					const inner=iterable[Symbol.iterator]()
					return {
						next:(...args:any[])=>onAwait(Promise.resolve().then(()=>inner.next(...args))).then(wrapSyncStep),
						return:(...args:any[])=>onAwait(Promise.resolve().then(()=>inner.return!=null?inner.return(...args):{done:true,value:undefined})).then(wrapSyncStep),
						throw:(...args:any[])=>onAwait(Promise.resolve().then(()=>{
							if(inner.throw!=null)return inner.throw(...args)
							throw args[0]
						})).then(wrapSyncStep)
					}
				}
			}
		}
	}
}

interface ArrayWrap3IteratorCallbackInput<T>{
	value:T,
	index:number,
	pickByOffset:(offset:number)=>T,
	wrap:ArrayWrap3<T>,
	break2:()=>void,
	iterating:boolean
}
export class ArrayWrap3<T> extends ArrayWrap2<T>{
	async forEach2(cb:(input:ArrayWrap3IteratorCallbackInput<T>)=>(Promise<void>|void)){
		let arr=this.arr();
		let input={
			index:0,wrap:this,
			break2(){this.iterating=false},iterating:true,
			pickByOffset(offset){return this.wrap.arr()[this.index+offset]},
			value:undefined as T,
		} satisfies ArrayWrap3IteratorCallbackInput<T>;
		for(let t1=0;t1<arr.length && input.iterating;t1++){
			input.index=t1;
			input.value=arr[t1];
			await cb(input)
		}
	}
	async map<T2>(cb:(value:T,index:number,arr:this)=>(Promise<T2>|T2)):Promise<ArrayWrap3<T2>>{
		let arr=this.arr();
		let r=new Array<T2>();
		for(let t1=0;t1<arr.length;t1++){
			r.push(await cb(arr[t1],t1,this));
		}
		return new (this.constructor as any)(r);
	}
	async forEach(cb:(value:T,index:number,arr:this)=>(Promise<void>|void)){
		await this.forEach2(async ({value,index})=>{
			await cb(value,index,this);
		})
	}
	async filter(cb:(value:T,index:number,arr:this)=>(Promise<boolean>|boolean)):Promise<ArrayWrap3<T>>{
		let result=await this.findElements2(({value,index})=>cb(value,index,this))
		return new (this.constructor as any)(result.found);
	}
	async reduce<U>(cb: (prev: U, curr: T, idx: number, arr: this) => Promise<U>|U, initialValue: U): Promise<U>{
		let r=initialValue;
		await this.forEach2(async ({value,index})=>{
			r=await cb(r,value,index,this);
		});
		return r;
	}
	async findIndexs(condition:(input:ArrayWrap3IteratorCallbackInput<T>,found:Array<number>)=>(Promise<boolean>|boolean)){
		let found=new Array<number>();
		await this.forEach2(async (i)=>{
			let b=await condition(i,found);
			if(b && i.iterating){found.push(i.index);}
		})
		return found;
	}
	//indexs must be unique
	deleteByIndexs(indexs:Array<number>){
		let indexs2=[...indexs].sort((a, b) => a - b);
		let arr=this.arr();
		indexs2.forEach((v,i)=>{arr.splice(v-i,1);})
	}
	insertBefore(indexs:Array<number>,e:T){
		let indexs2=[...indexs].sort((a, b) => a - b);
		let arr=this.arr();
		indexs2.forEach((v,i)=>{arr.splice(v+i,0,e);})
	}
	insertAfter(indexs:Array<number>,e:T){
		let indexs2=[...indexs].sort((a, b) => a - b);
		let arr=this.arr();
		indexs2.forEach((v,i)=>{arr.splice(v+i+1,0,e);})
	}
	pickByIndexs(indexs:Array<number>){
		let arr=this.arr();
		return indexs.map((v)=>arr[v])
	}
	async findElements2(condition:(input:ArrayWrap3IteratorCallbackInput<T>)=>(Promise<boolean>|boolean),opt?:{maxCount?:number}){
		let indexs=await this.findIndexs(async (c,f)=>{
			if(opt?.maxCount!=undefined && f.length>=opt.maxCount){
				c.break2();
				return false;
			}
			return condition(c);
		});
		return {
			indexs,
			found:this.pickByIndexs(indexs),
			delete:()=>this.deleteByIndexs(indexs),
			insertBefore:(e:T)=>this.insertBefore(indexs,e),
			insertAfter:(e:T)=>this.insertAfter(indexs,e),
		}
	}
	async groupBy2(cb:(input:ArrayWrap3IteratorCallbackInput<T>)=>(Promise<string>|string)):Promise<Record<string,ArrayWrap3<T>>>{
		let r:Record<string,ArrayWrap3<T>>={};
		await this.forEach2(async (input)=>{
			let id=await cb(input);
			if(input.iterating){
				if(r[id]==undefined){
					r[id]=new (this.constructor as any)([]);
				}
				r[id].arr().push(input.value);
			}
		});
		return r;
	}
}

export class CFunctionHook{
	name?:string
	hooks=new Set<(argv:any[],context:{hookedThis:any,hook:CFunctionHook,originalFunction:Function})=>void>();
	constructor(public originalFunction:Function){
	}
	_call(){
		let that=this;
		return function(this:any,...argv:any[]){
			let context={hookedThis:this,hook:that,originalFunction:that.originalFunction}
			for(let t1 of that.hooks){
				try{t1(argv,context)}catch(err){};
			}
			return context.originalFunction.apply(this,argv);
		};
	}
}
let functionHookProp=Symbol('functionHookProp');
export function ensureFunctionHookSetup<T>(o:T,p:keyof T):CFunctionHook{
	let func=o[p] as any;
	let p2:any;
	if(functionHookProp in func){
		p2=func[functionHookProp];
		if(p2.hook==undefined){
			p2.hook=new CFunctionHook(func);
			p2.hook.name=p.toString();
			o[p]=p2.hook._call() as any;
			(o[p] as any)[functionHookProp]=p2;
		}
	}else{
		p2={
			hook:new CFunctionHook(func)
		}
		p2.hook!.name=p.toString();
		func[functionHookProp]=p2;
		o[p]=p2.hook!._call() as any;
		(o[p] as any)[functionHookProp]=p2;
	}
	return p2.hook!
}

export let OnConsoleData=new Set<(logLevel:'log'|'debug'|'info'|'warn'|'error',argv:any[])=>void>();

ensureFunctionHookSetup(console,'log').hooks.add((argv)=>OnConsoleData.forEach(t1=>t1('log',argv)));
ensureFunctionHookSetup(console,'debug').hooks.add((argv)=>OnConsoleData.forEach(t1=>t1('debug',argv)));
ensureFunctionHookSetup(console,'info').hooks.add((argv)=>OnConsoleData.forEach(t1=>t1('info',argv)));
ensureFunctionHookSetup(console,'warn').hooks.add((argv)=>OnConsoleData.forEach(t1=>t1('warn',argv)));
ensureFunctionHookSetup(console,'error').hooks.add((argv)=>OnConsoleData.forEach(t1=>t1('error',argv)));

setupAsyncHook();

export class EventBuffer<ET>{
	//[RpcSerializeMagicMark]={}; BUT we must use literal to avoid recursive import
	__DUz66NYkWuMdex9k2mvwBbYN__={};

	_bufferedEvent=new ArrayWrap2<{time:number,event:ET,seq:number}>();
	eventQueueExpiredTime=1000;
	_lastSeq=0;
	_cleanupInterval:any=null;
	_cleanupExpired(){
        let now = GetCurrentTime().getTime();
        let arr = this._bufferedEvent.arr();
        while(arr.length > 0 && arr[0].time+this.eventQueueExpiredTime <= now){
            arr.shift();
        }
		if(this._bufferedEvent.arr().length>0){
			let firstSeq=this._bufferedEvent.arr().at(0)!.seq;
			for(let t1 of this._trackingConsumer.entries()){
				if(t1[1].lastSeq<firstSeq){
					this._trackingConsumer.delete(t1[0]);
				}
			}
		}else{
			this._trackingConsumer.clear();
			clearInterval(this._cleanupInterval);
			this._cleanupInterval=null;
		}
    }
	push(event:ET){
		this._lastSeq++;
		this._bufferedEvent.queueSignalPush({time:GetCurrentTime().getTime(),event,seq:this._lastSeq});
		if(this._cleanupInterval===null){
			this._cleanupInterval=setInterval(()=>this._cleanupExpired(),this.eventQueueExpiredTime);
		}
	}
	_trackingConsumer=new Map<string,{lastSeq:number}>();
	async take(ConsumerId?:string){
		ConsumerId=ConsumerId??'';
		let ConsumerInfo=this._trackingConsumer.get(ConsumerId)??{lastSeq:0};
		let events=await this.peek({seqGt:ConsumerInfo.lastSeq});
		if(events.length>0){
			ConsumerInfo.lastSeq=events.at(-1)!.seq;
			this._trackingConsumer.set(ConsumerId,ConsumerInfo);
		}
		this._cleanupExpired();
		return events;
	}
	async peek(cond:{seqGt?:number,timeGt?:number}){
		let events:Array<{time:number,event:ET,seq:number}>=[];
		const checkEvent=()=>{
			let evs=this._bufferedEvent.arr();
			if(cond.seqGt!=undefined){
				evs=evs.filter(t1=>t1.seq>cond.seqGt!);
			}
			if(cond.timeGt!=undefined){
				evs=evs.filter(t1=>t1.time>cond.timeGt!);
			}
			return evs;
		}
		events=checkEvent();
		if(events.length===0){
			await this._bufferedEvent.waitForQueueChange();
			events=checkEvent();
		}
		return events;
	}
}
export async function newEventBuffer<ET>(){
	return new EventBuffer<ET>();
}
export async function setTaskLocalLogBuffer(buffer:EventBuffer<LogHandlerArg0>){
	TaskLocalLogHandler.set((arg0)=>{
		buffer.push(arg0);
	});
}
