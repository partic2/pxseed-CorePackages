
import { GenerateRandomString, GetCurrentTime, Ref2, assert, future, mutex, requirejs, sleep, throwIfAbortError } from 'partic2/jsutils1/base';
import { FloatLayerComponent, JsxClassComponent, ReactRefEx, css as css1 } from 'partic2/pComponentUi/domui';
import { CodeContextEvent, newCodeCellListData, RunCodeContext } from './CodeContext';
import * as React from 'preact'
import { DynamicPageCSSManager, globalInputState, GlobalInputStateTracer } from 'partic2/jsutils1/webutils';
import { TextEditor } from 'partic2/pComponentUi/texteditor';
import { fromSerializableObject, inspectCodeContextVariable, CodeCompletionItem, ConsoleDataEventData, RemoteCodeContextInspector, ensureJavascriptInspectorForCodeContextInstalled, toSerializableObject } from './Inspector';
import { ObjectViewer } from './Component1';
import { text2html } from 'partic2/pComponentUi/utils';
import { FlattenArraySync,DebounceCall, ThrottleCall } from './jsutils2';

let __name__=requirejs.getLocalRequireModule(require);

export var css={
    inputCell:GenerateRandomString(),
    outputCell:GenerateRandomString(),
}

interface CodeCellProps{
    codeContext?:RunCodeContext,
    customBtns?:{label:string,title?:string,cb:()=>Promise<any>}[],
    onRun?:()=>void,
    onRunResult?:()=>void
    onClearOutputs?:()=>void,
    onInputChange?:(target:CodeCell)=>void,
    //How to run code with key shortcut, default value:'Ctl+Ent'. use Ctrl+Enter for new line in 'Enter' mode.
    runCodeKey?:'Ctl+Ent'|'Enter'
    //To be used in code cell list.
    onFocusChange?:(focusin:boolean)=>void,
    divStyle?:React.CSSProperties,
    inputClass?:string[],
    divAttr?:React.HTMLAttributes<HTMLDivElement>,
    onPreviousCell?:()=>void,
    onNextCell?:()=>void
}


DynamicPageCSSManager.PutCss('.'+css.outputCell,['overflow:auto']);
DynamicPageCSSManager.PutCss('.'+css.inputCell,[
    'display:inline-block','border:solid black 2px','margin:2px','padding:2px','background-color:white',
    'font-family:monospace'
]);

function countBracket(s:string){
    let bracketMatch=0;
    bracketMatch+=(s.match(/\{/g)?.length??0)-(s.match(/\}/g)?.length??0);
    bracketMatch+=(s.match(/\(/g)?.length??0)-(s.match(/\)/g)?.length??0);
    bracketMatch+=(s.match(/\[/g)?.length??0)-(s.match(/\]/g)?.length??0);
    return bracketMatch;
}

export interface CodeCellControl{
    runCode():Promise<void>;
    getCellInput():string;
    getCellOutput():[any,string|null];
    setCellInput(input:string):void;
    setCellOutput(output:any,resultVariable?:string|null):void
    getCellInputHtml?:()=>string|null;
    setCellInputHtml?:(html:string)=>Promise<void>;
    getContainerDiv():HTMLDivElement|null;
    setAsEditTarget():Promise<void>
    close():void
}
export class CodeCell<Props={}> extends JsxClassComponent<Props&CodeCellProps> implements CodeCellControl{
    reactCodeInput=new ReactRefEx<TextEditor>();
    reactContainer=new ReactRefEx<HTMLDivElement>();
    reactFocusingCompletionCandidateDiv=new ReactRefEx<HTMLDivElement>();
    reactTooltipsDiv=new ReactRefEx<HTMLDivElement>();
    protected __codeContext?:RunCodeContext
    set codeContext(v:RunCodeContext|undefined){
        this.__codeContext=v;
    }
    get codeContext(){
        return this.__codeContext;
    }
    customBtns?:{label:string,title?:string,cb:()=>Promise<any>}[]
    onRun?:()=>void
    onRunResult?:()=>void
    onClearOutputs?:()=>void
    onInputChange?:(target:CodeCell)=>void
    //How to run code with key shortcut, default value:'Ctl+Ent'. use Ctrl+Enter for new line in 'Enter' mode.
    runCodeKey?:'Ctl+Ent'|'Enter'
    //To be used in code cell list.
    onFocusChange?:(focusin:boolean)=>void
    divStyle?:React.CSSProperties
    inputClass?:string[]
    divAttr?:React.HTMLAttributes<HTMLDivElement>
    onPreviousCell?:()=>void
    onNextCell?:()=>void
    
    //State
    cellOutput:any
    resultVariable:string|null|undefined;
    completion:{
        candidate:(CodeCompletionItem[])|null;
        focusingIndex:number
    }={
        candidate:null,
        focusingIndex:-1
    }

    extraTooltips:string|null=null;
    focusin:boolean=false;
    errorCatched:string|null=null;

    getContainerDiv(): HTMLDivElement | null {
        return this.reactContainer.current
    }
    async runCode(){
        this.onRun?.();
        try{
            this.cellOutput='Running...';
            this.completion.candidate=null;
            this.setState({});
            this.resultVariable=this.resultVariable??('__result_'+GenerateRandomString());
            let runStatus=await this.codeContext!.runCode(this.getCellInput(),this.resultVariable);
            if(runStatus.err===null && runStatus.stringResult!=null){
                this.cellOutput=runStatus.stringResult;
                this.setState({})
            }else{
                this.cellOutput=await inspectCodeContextVariable(
                    await ensureJavascriptInspectorForCodeContextInstalled(this.codeContext!),
                    [this.resultVariable],{maxDepth:1});
                this.errorCatched=runStatus.err;
                this.setState({});
            }
        }catch(e){
            let err=e as Error
            throwIfAbortError(err);
            this.cellOutput={message:err.message,stack:err.stack};
            this.setState({});
        }finally{
            this.onRunResult?.();
        }
    }
    protected ensureCandidateScroll=new ThrottleCall(async ()=>{
        let focusDiv=await this.reactFocusingCompletionCandidateDiv.waitValid();
        let tooltips=await this.reactTooltipsDiv.waitValid();
        if(focusDiv.offsetTop<tooltips.scrollTop || focusDiv.offsetTop>tooltips.scrollTop+tooltips.offsetHeight){
            tooltips.scrollTo({behavior:'smooth',top:focusDiv.offsetTop});
        }
    },300);
    protected renderTooltipsContent(){
        if(this.extraTooltips==null && this.completion.candidate==null)return null;
        let coor=this.getInputCaretCoordinate();
        if(coor==null)return null;
        return <div style={{position:'absolute',left:coor?.left,top:coor.bottom,zIndex:'1',overflow:'auto',maxHeight:'300px',backgroundColor:'white',border:'solid black 1px'}} ref={this.reactTooltipsDiv}>
                {this.extraTooltips?<div dangerouslySetInnerHTML={{__html:this.extraTooltips}}></div>:null}
                {(()=>{
                    if(this.completion.candidate!=null){
                        return <div style={{display:'flex',flexDirection:'column'}} tabIndex={0}>
                            {this.completion.candidate.map((v,idx)=>{
                                let className=[];
                                let ref:ReactRefEx<HTMLDivElement>|null=null;
                                if(idx===this.completion.focusingIndex){
                                    className.push(css1.selected);
                                    ref=this.reactFocusingCompletionCandidateDiv;
                                }
                                return <div ref={ref} className={className.join(' ')} onClick={()=>{
                                    this.insertCodeComplete(v);
                                }}>
                                    [{v.type.charAt(0).toUpperCase()}]{v.candidate}
                                </div>
                            })}
                        </div>
                    }else{
                        return null;
                    }
                })()}
            </div>;
    }
    protected async requestCodeComplete(){
        let codeCompleteCandidate=await (await ensureJavascriptInspectorForCodeContextInstalled(this.codeContext!)).requestCodeCompletion(
                this.getCellInput(),
                this.reactCodeInput.current!.getTextCaretOffset());
        this.completion.candidate=codeCompleteCandidate;
        this.completion.focusingIndex=0;
        this.setState({});
    }
    protected requestDebouncer={
        requestCodeComplete:new DebounceCall(async ()=>this.requestCodeComplete(),200),
        requestTooltips:new DebounceCall(async ()=>this.requestTooltips(),200),
    }
    protected async requestTooltips(){
        let extraTooltips=await (await ensureJavascriptInspectorForCodeContextInstalled(this.codeContext!)).requestExtraTooltips(
                this.getCellInput(),
                this.reactCodeInput.current!.getTextCaretOffset());
        this.extraTooltips=extraTooltips;
        this.setState({});
    }
    protected getRunCodeKey(){
        return this.runCodeKey??'Ctl+Ent';
    }
    protected async onCellKeyDown(ev: React.TargetedKeyboardEvent<HTMLDivElement>){
        if(ev.code==='Enter'){
            if(this.getRunCodeKey()==='Ctl+Ent' && ev.ctrlKey){
                this.onBtnRun();
            }
            if(this.getRunCodeKey()=='Enter'){
                if(ev.ctrlKey){
                    //prevent trigger input('\n').Is there better way?
                    this.reactCodeInput.current?.insertText('\n');
                    this.onInputChange?.(this);
                }else{
                    let fullText=(await this.reactCodeInput.waitValid()).getPlainText();
                    if(countBracket(fullText)==0){
                        await new Promise(resolve=>requestAnimationFrame(resolve));
                        this.reactCodeInput.current?.setPlainText(fullText);
                        this.runCode();
                        return;
                    }
                }
            }
        }else if(ev.code=='Tab'){
            if(this.completion.candidate!=null){
                if(this.completion.candidate.length>0){
                    this.insertCodeComplete(this.completion.candidate[this.completion.focusingIndex]);
                }
            }
            ev.preventDefault();
        }else if(ev.code=='ArrowUp'){
            if(this.completion.candidate!=null && this.completion.candidate.length>0){
                let nextFocus=this.completion.focusingIndex-1;
                if(nextFocus<0){
                    nextFocus+=this.completion.candidate.length
                }
                this.completion.focusingIndex=nextFocus;
                this.setState({})
                ev.preventDefault();
                await new Promise(requestAnimationFrame)
                this.ensureCandidateScroll.call();
            }else if(this.reactCodeInput.current!=null && this.reactCodeInput.current.isEditing()){
                if(this.reactCodeInput.current.getTextCaretOffset()===0){
                    this.onPreviousCell?.();
                }
            }
        }else if(ev.code=='ArrowDown'){
            if(this.completion.candidate!=null && this.completion.candidate.length>0){
                let nextFocus=this.completion.focusingIndex+1;
                if(nextFocus>=this.completion.candidate.length){
                    nextFocus-=this.completion.candidate.length
                }
                this.completion.focusingIndex=nextFocus;
                this.setState({})
                ev.preventDefault();
                await new Promise(requestAnimationFrame)
                this.ensureCandidateScroll.call();
            }else if(this.reactCodeInput.current!=null && this.reactCodeInput.current.isEditing()){
                let plainText=this.reactCodeInput.current.getPlainText();
                if(this.reactCodeInput.current!.getTextCaretOffset()>=plainText.length){
                    this.onNextCell?.();
                }
            }
        }else if(ev.code=='Escape' && this.completion.candidate!=null){
            this.resetTooltips();
        }
    }
    protected onCellInput(editor:TextEditor,inputData: { char: string | null; text: string | null; type:string}){
        if(inputData.char=='\n'){
            let fullText=editor.getPlainText();
            let backwardText=fullText.substring(0,editor.getTextCaretOffset()).split('\n');
            if(backwardText.length>1){
                let lastLine=backwardText.at(-2)!;
                let leadingSpace=lastLine.match(/^ */)?.at(0)??'';
                //count braket
                if(countBracket(lastLine)>0){
                    leadingSpace+='  '
                }
                editor.insertText(leadingSpace)
            }
        }
        if((inputData.char!=null&&inputData.char.search(/[a-zA-Z_\.\/]/)>=0)||inputData.type==='deleteContentBackward'){
            this.requestDebouncer.requestCodeComplete.call();
        }
        if(inputData.char=='('){
            this.requestDebouncer.requestTooltips.call();
        }else{
            //BUG?: "setState" before "onInput" return trigger by full-width character lead to double input sometimes.
            requestAnimationFrame(()=>this.setState({extraTooltips:null}));
        }
        this.onInputChange?.(this);
    }
    getCellInput(){
        let t1=this.reactCodeInput.current!.getPlainText()
        return t1;
    }
    getCellOutput():[any,string|null]{
        return [this.cellOutput,this.resultVariable??null];
    }
    setCellInput(input:string){
        this.reactCodeInput.current!.setPlainText(input);
    }
    setCellOutput(output:any,resultVariable?:string|null){
        this.cellOutput=output;
        this.resultVariable=resultVariable;
        this.errorCatched=null;
        this.setState({});
    }
    getCellInputHtml(){
        return this.reactCodeInput.current?.getHtml()??null;
    }
    async setCellInputHtml(html:string){
        let input1=this.reactCodeInput.current;
        if(input1==undefined)return;
        let caret:number|null=null;
        if(input1.isEditing()){
            caret=input1.getTextCaretOffset();
        }
        await input1.setHtml(html);
        if(caret!=null){
            input1.setTextCaretOffset(caret);
        }
    }
    protected resetTooltips(){
        this.completion.candidate=null;
        this.completion.focusingIndex=-1;
        this.extraTooltips=null;
        this.setState({});
    }
    protected insertCodeComplete(cc:CodeCompletionItem){
        this.reactCodeInput.current!.setTextCaretOffset(cc.replaceRange[1]);
        let delCount=cc.replaceRange[1]-cc.replaceRange[0];
        this.reactCodeInput.current!.deleteText(delCount);
        this.reactCodeInput.current!.insertText(cc.candidate);
        this.onInputChange?.(this);
        this.resetTooltips();
    }
    protected __focusIn:'cell'|'blur'='blur';
    protected async doOnFocusChange(focusin:boolean,ev:React.TargetedFocusEvent<HTMLDivElement>){
        if(this.onFocusChange!=undefined){
            this.onFocusChange(focusin);
        }
        if(focusin){
            this.setState({focusin:true});
            this.__focusIn='cell';
        }else{
            //wait to check focus really move out
            this.__focusIn='blur';
            await sleep(100);
            if(this.__focusIn=='blur'){
                this.resetTooltips();
                this.setState({focusin:false})
            }
        }
    }
    protected async onBtnRun(){
        this.runCode();
    }
    protected async onBtnClearOutputs(){
        if(this.resultVariable!=null){
            this.codeContext!.callFunction('deleteVariables',[[this.resultVariable]]);
        }
        this.onClearOutputs?.();
        this.setCellOutput(undefined,null);
    }
    protected renderActionButton(){
        let result=[]
        if(this.customBtns!=undefined){
            for(let t1 of this.customBtns){
                result.push(<a href="javascript:;" onClick={()=>t1.cb()} {...{title:t1.title}}>{t1.label}</a>)
            }
        }
        result.push(<a href="javascript:;" onClick={()=>this.onBtnRun()} title={`Run cell(${this.getRunCodeKey()})`}>Run</a>)
        result.push(<a href="javascript:;" onClick={()=>this.onBtnClearOutputs()} title={`Clear outputs`}>Clr</a>)
        result=result.map(v=>[<span>&nbsp;&nbsp;</span>,v,<span>&nbsp;&nbsp;</span>])
        return result
    }
    renderCellInput(){
        return <TextEditor ref={this.reactCodeInput} divAttr={{onKeyDown:(ev)=>this.onCellKeyDown(ev),onClick:()=>{
                if(this.completion.candidate!=null || this.extraTooltips!=null){
                    this.resetTooltips();
                }
            }}}
            onInput={(target,inputData)=>this.onCellInput(target,inputData)} divClass={[css.inputCell,...(this.inputClass??[])]} />
    }
    renderCellOutput(){
        return [
            <div>{this.errorCatched!=null?'THROW:':null}</div>,
            <div style={{overflow:'auto'}}>
                {this.cellOutput===undefined?null:<ObjectViewer 
                    object={this.cellOutput} name={''} codeContext={this.codeContext!} 
                    variableName={this.resultVariable??undefined} 
                />}
            </div>
        ]
    }
    jsx(props?: Readonly<React.Attributes & { children?: React.ComponentChildren; ref?: React.Ref<any> | undefined; }> | undefined, state?: Readonly<{}> | undefined, context?: any): React.ComponentChild {
        if(!this.initialized.done){return null;}
        return <div style={{display:'flex',flexDirection:'column',position:'relative',...this.divStyle}} ref={this.reactContainer} 
                {...this.divAttr}
                onFocusIn={(ev)=>{
                    this.divAttr?.onFocusIn?.(ev);
                    if(!ev.defaultPrevented){
                        this.doOnFocusChange(true,ev);
                    }
                }}
                onFocusOut={(ev)=>{
                    this.divAttr?.onFocusOut?.(ev);
                    if(!ev.defaultPrevented){
                        this.doOnFocusChange(false,ev);
                    }
                }}
            >
            {this.renderCellInput()}
            {this.focusin?<div style={{position:'relative',display:'flex',flexDirection:'row-reverse'}}>
            <div style={{position:'absolute',backgroundColor:'white',maxWidth:'50%',wordBreak:'break-all'}}>
                <div>{this.renderActionButton()}</div>
            </div></div>:null}
            {this.renderTooltipsContent()}
            {this.renderCellOutput()}
        </div>
    }
    protected getInputCaretCoordinate(){
        let codeInput=this.reactCodeInput.current;
        if(codeInput==null || codeInput.rref.div1.current==null)return null;
        let coor=codeInput.getCoordinateByTextOffset(codeInput.getTextCaretOffset());
        if(coor==null)return null;
        let {offsetLeft,offsetTop}=codeInput.rref.div1.current;
        coor.left+=offsetLeft;
        coor.top+=offsetTop;
        coor.bottom+=offsetTop
        return coor;
    }
    async setAsEditTarget(){
        await Promise.race([this.reactContainer.waitValid(),sleep(30)]).catch(()=>{});
        this.reactContainer.current?.focus();
        this.reactCodeInput.current?.setTextCaretOffset('end');
    }
    async close(){
        if(this.resultVariable!=null){
            try{
                this.codeContext!.callFunction('deleteVariables',[[this.resultVariable]]);
            }catch(e){};
        }
    }
}


export class DefaultCodeCellList<Props={}> extends JsxClassComponent<Props&{codeContext:RunCodeContext,
    onRun?:(cellKey:string)=>void,
    onCellListChange?:()=>void,
    cellProps?:{runCodeKey?:'Ctl+Ent'|'Enter',inputClass?:string[],onInputChange?:(target:CodeCellControl)=>void},
    onCellFocusChange?:(state:{cellKey:string,focusIn:boolean})=>void
}>{

    __codeContext?:RunCodeContext;

    set codeContext(cur:RunCodeContext|undefined){
        let pre=this.__codeContext;
        this.__codeContext=cur;
        if(pre!=null){this.detachCodeContext(pre);}
        if(cur!=null){this.attachCodeContext(cur);}
    }
    get codeContext(){
        return this.__codeContext;
    }
    
    onRun?:(cellKey:string)=>void
    onCellListChange?:()=>void
    cellProps?:{runCodeKey?:'Ctl+Ent'|'Enter',inputClass?:string[],onInputChange?:(target:CodeCellControl)=>void}
    onCellFocusChange?:(state:{cellKey:string,focusIn:boolean})=>void

    list:{ref:ReactRefEx<CodeCellControl>,key:string}[]=[]
    consoleOutput:{[cellKey:string]:{content:string}}={}
    error:string|null=null;
    lastFocusCellKey:string|null=null;
    

    protected lastRunCellKey:string='';

    protected async _initialize(){
        await super._initialize();
        this.setState({list:[],consoleOutput:{},error:null,codeContext:null,lastFocusCellKey:''});
        this.reactComponentLifecycleEvent.componentDidUpdate.setListener(__name__+'.DefaultCodeCellList',async ()=>{
            if(this.getCellList().length==0){
                await this.newCell();
            }
        });
        this.reactComponentLifecycleEvent.componentWillUnmount.setListener(__name__+'.DefaultCodeCellList',()=>{
            this.detachCodeContext(this.codeContext!);
            if(this.codeContext!=null){
                this.detachCodeContext(this.codeContext);
            }
            if(this.codeContext!=null){
                this.detachCodeContext(this.codeContext);
            }
        })
    }
    protected __currentCodeContext:RunCodeContext|null=null;
    rref={
        container:new ReactRefEx<HTMLDivElement>()
    }
    codeContextCallMethodEvent=async (ev:CodeContextEvent)=>{
        let {module,functionName,argv}=ev.data;
        (await import(module))[functionName](...argv,{codeCell:this,codeContext:this.codeContext})
    }
    protected async detachCodeContext(codeContext:RunCodeContext){
        codeContext.event.removeEventListener('console.data',this.onConsoleData as any);
        codeContext.event.removeEventListener(`${__name__}.CodeCellList.callWebuiFunction`,this.codeContextCallMethodEvent);
        if(this.codeContext!=undefined){
            this.codeContext.event.dispatchEvent(new CodeContextEvent(`${__name__}.CodeCellList.webuiDetach`))
        }
    }
    protected async attachCodeContext(codeContext:RunCodeContext){
        ensureJavascriptInspectorForCodeContextInstalled(codeContext);
        if(this.codeContext!=undefined){
            this.codeContext.event.addEventListener('console.data',this.onConsoleData as any);
            this.codeContext.event.addEventListener(`${__name__}.CodeCellList.callWebuiFunction`,this.codeContextCallMethodEvent);
            this.codeContext.event.dispatchEvent(new CodeContextEvent(`${__name__}.CodeCellList.webuiAttached`))
        }
    }
    async newCell(afterCellKey?:string,newKey?:string){
        let pos=afterCellKey==undefined?-1:this.list.findIndex(v=>v.key===afterCellKey);
        newKey=newKey??GenerateRandomString();
        if(pos<0){
            this.list.push({ref:new ReactRefEx<CodeCellControl>(),key:newKey})
        }else{
            this.list.splice(pos+1,0,{ref:new ReactRefEx<CodeCellControl>(),key:newKey});
        }
        this.setState({});
        this.onCellListChange?.();
        return newKey;
    }
    async deleteCell(cellKey:string){
        let pos=this.list.findIndex(v=>v.key==cellKey);
        try{
            this.list[pos].ref.current?.close();
        }catch(e){};
        if(pos>=0){
            this.list.splice(pos,1);
            this.setState({});
        }
        this.onCellListChange?.();
    }
    getCellList(){
        return this.list;
    }
    async runCell(cellKey:string){
        let cell=this.list.find(v=>v.key==cellKey);
        assert(cell!=undefined);
        cell!.ref.current!.runCode();
    }
    async setCurrentEditing(cellKey:string){
        let cell2=this.list.find(v=>v.key==cellKey);
        if(cell2!=undefined && cell2.ref.current!=undefined){
            await cell2.ref.current.setAsEditTarget()
        }
    }
    async setCellInput(cellKey:string,input:string){
        let cell=this.list.find(v=>v.key==cellKey);
        assert(cell!=undefined);
        cell!.ref.current!.setCellInput(input);
    }
    clearConsoleOutput(key:string){
        delete this.consoleOutput[key];
        this.forceUpdate();
    }
    async resetState(){
        this.lastRunCellKey='';
        for(let t1 of [...this.getCellList()].reverse()){
            await this.deleteCell(t1.key);
        }
        this.setState({});
    }
    async scrollToCell(cellIndex:number){
        //To prevent user agent scroll handler overwrite the scrollTo position.
        await new Promise(requestAnimationFrame);
        let v=this.list.at(cellIndex)!;
        let cellDiv=v.ref.current?.getContainerDiv();
        let listDiv=this.rref.container.current;
        if(cellDiv!=null && listDiv!=null){
            if(cellDiv.offsetTop+300>listDiv.scrollTop+listDiv.clientHeight && listDiv.clientHeight>300){
                listDiv.scrollTo({behavior:'smooth',top:cellDiv.offsetTop+300-listDiv.clientHeight})
            }else if(cellDiv.offsetTop+cellDiv.offsetHeight<listDiv.scrollTop){
                await new Promise(requestAnimationFrame);
                listDiv.scrollTo({behavior:'smooth',top:cellDiv.offsetTop+cellDiv.offsetHeight})
            }
        }
    }
    getCellCustomBtns(key:string){
        return [
            {label:'New',cb:()=>this.newCell(key)},
            {label:'Del',cb:()=>this.deleteCell(key)}
        ];
    }
    async onCellRun(key:string){
        this.onRun?.(key);
        this.lastRunCellKey=key;
        if(key==this.list.at(-1)?.key){
            await this.newCell(key);
            let ccelem=this.list.at(-1)!;
            let cc=await ccelem.ref.waitValid();
            await cc.setAsEditTarget();
        }
    }
    renderCodeCell(v:{ref:ReactRefEx<CodeCellControl>,key:string},index:number,cellCssStyle:React.AllCSSProperties){
        return <CodeCell ref={v.ref} key={v.key} 
                    codeContext={this.codeContext!} 
                    customBtns={this.getCellCustomBtns(v.key)}
                    onClearOutputs={()=>this.clearConsoleOutput(v.key)}
                    onRun={async ()=>{
                        await this.onCellRun(v.key);
                    }}
                    onFocusChange={(focusin)=>{
                        this.onCellFocusChange?.({cellKey:v.key,focusIn:focusin});
                        if(focusin){
                            this.setState({lastFocusCellKey:v.key});
                            this.scrollToCell(index);
                        }
                    }}
                    onPreviousCell={async ()=>{
                        let cc=this.list.at(index-1);
                        if(cc!=undefined){
                            await cc.ref.current?.setAsEditTarget();
                        }
                    }}
                    onNextCell={async ()=>{
                        let cc=this.list.at(index+1);
                        if(cc!=undefined){
                            await cc.ref.current?.setAsEditTarget();
                        }
                    }}
                    divStyle={cellCssStyle}
                    {...this.cellProps}
                />
    }
    jsx(props?: Readonly<React.Attributes & { children?: React.ComponentChildren; ref?: React.Ref<any> | undefined; }> | undefined, state?: Readonly<{}> | undefined, context?: any): React.ComponentChild {     
        if(!this.initialized.done){return null;}
        return (this.codeContext!=null && this.error==null)?
        <div style={{width:'100%',height:'100%',overflow:'auto',position:'relative'}} ref={this.rref.container}>
            {FlattenArraySync(this.list.map((v,index)=>{
                let cellCssStyle:React.AllCSSProperties={};
                if(this.lastFocusCellKey===v.key){
                    cellCssStyle.zIndex=100;
                }
                let r=[this.renderCodeCell(v,index,cellCssStyle)];
                if(v.key in this.consoleOutput){
                    r.push(<div style={{wordBreak:'break-all'}} dangerouslySetInnerHTML={{__html:text2html(this.consoleOutput[v.key].content)}}></div>)
                }
                return r;
            }))}
        <div style={{minHeight:'300px'}}></div>
        </div>:
        <div style={{width:'100%',overflow:'auto',position:'relative'}} ref={this.rref.container}><pre>{this.error}</pre>
            <a href="javascript:;" onClick={()=>this.resetState()}>Reset</a>
        </div>
    }
    saveTo():string{
        let cellData=newCodeCellListData.get()();
        cellData.cellList=this.list.map((cell,index)=>({
                cellInput:cell.ref.current!.getCellInput(),
                cellOutput:toSerializableObject(cell.ref.current!.getCellOutput(),{}),
                key:cell.key
            }));
        cellData.consoleOutput=this.consoleOutput;
        return cellData.saveTo();
    }
    async loadFrom(data:string){
        await this.initialized.get();
        try{
            let cellData=newCodeCellListData.get()();
            cellData.loadFrom(data);
            for(let t1 of this.list.map(t1=>t1.key)){
                await this.deleteCell(t1);
            }
            for(let t1 of cellData.cellList.map(t1=>t1.key)){
                await this.newCell(undefined,t1);
            }
            let cellList=this.getCellList();
            let consoleOutput={} as typeof this.consoleOutput;
            for(let k1 in cellData.consoleOutput){
                let index=cellData.cellList.findIndex(v=>v.key===k1);
                if(index>=0){
                    consoleOutput[this.list[index].key]=cellData.consoleOutput[k1];
                }
            }
            for(let t1=0;t1<cellData.cellList.length;t1++){
                let cell=await cellList[t1].ref.waitValid();
                let val=cellData.cellList[t1];
                cell.setCellInput(val.cellInput);
                cell.setCellOutput(fromSerializableObject(
                    val.cellOutput[0],{fetcher:await ensureJavascriptInspectorForCodeContextInstalled(this.codeContext!),accessPath:[val.cellOutput[1]??'']}),
                val.cellOutput[1])
            }
            this.setState({consoleOutput})
            this.forceUpdate();
        }catch(e:any){
            this.setState({error:e.message+'\n'+(e.stack??'')})
        }
    }
    protected onConsoleData=(event:CodeContextEvent<ConsoleDataEventData>)=>{
        let index=this.list.findIndex(v=>v.key===this.lastRunCellKey);
        if(index<0)index=0;
        let cell=this.list[index];
        if(!(cell.key in this.consoleOutput)){
            this.consoleOutput[cell.key]={content:''};
        }
        this.consoleOutput[cell.key].content+=`[${event.data?.level??''}]:${event.data?.message??''}\n`
        this.forceUpdate();
    }
}


export let CodeCellList=DefaultCodeCellList;
export type CodeCellList=DefaultCodeCellList;

export function setCodeCellListImpl(ccl:{new(...args:any[]):DefaultCodeCellList}){
    CodeCellList=ccl as any;
}