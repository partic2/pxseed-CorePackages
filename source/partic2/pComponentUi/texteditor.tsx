
import { objectPickField, requirejs, sleep } from 'partic2/jsutils1/base';
import * as React from 'preact'
import { docNode2text, text2html } from './utils';
import { JsxClassComponent, ReactRefEx } from './domui';

export interface TextEditorProps{
    onFocus?:(target:TextEditor)=>void,onBlur?:(target:TextEditor)=>void
    onInput?:(target:TextEditor,inputData:{char:string|null,text:string|null,type:string})=>void, 
    divClass?:string[]
    divStyle?:React.CSSProperties,
    divAttr?:React.DOMAttributes<HTMLDivElement>
}

type EditKind =
    | 'insert' | 'deleteBackward' | 'deleteForward'
    | 'paste' | 'cut' | 'composition' | 'other';

interface HistoryEntry{
    text:string;
    caret:number;
    kind:EditKind;
    time:number;
}

let __name__=requirejs.getLocalRequireModule(require);

const UNDO_LIMIT = 30;
const MERGE_MS = 800;

export class TextEditor<Props={}> extends JsxClassComponent<Props&TextEditorProps>{
    //Prop
    onFocus?:(target:TextEditor)=>void
    onBlur?:(target:TextEditor)=>void
    onInput?:(target:TextEditor,inputData:{char:string|null,text:string|null,type:string})=>void
    divClass?:string[]
    divStyle?:React.CSSProperties
    divAttr?:React.DOMAttributes<HTMLDivElement>

    rref={div1:new ReactRefEx<HTMLDivElement>()};

    protected undoHistory:HistoryEntry[]=[];
    protected undoHistoryCurrent=-1;


    protected normalizeInputType(inputType:string):
        {kind:EditKind,mergeable:boolean}{
        switch(inputType){
            case 'insertText':
                return {kind:'insert',mergeable:true};
            case 'insertCompositionText':
            case 'insertFromComposition':
                return {kind:'composition',mergeable:false};
            case 'insertParagraph':
            case 'insertLineBreak':
                return {kind:'insert',mergeable:false};
            case 'deleteContentBackward':
                return {kind:'deleteBackward',mergeable:true};
            case 'deleteContentForward':
                return {kind:'deleteForward',mergeable:true};
            case 'deleteByCut':
                return {kind:'cut',mergeable:false};
            case 'insertFromPaste':
                return {kind:'paste',mergeable:false};
            default:
                return {kind:'other',mergeable:false};
        }
    }

    protected commitHistory(kind:EditKind,mergeable:boolean){
        const text=this.getPlainText();
        const caret=this.getTextCaretOffset();
        const now=Date.now();

        const top=this.undoHistory[this.undoHistoryCurrent];
        if(top && top.text===text){
            return;
        }

        const canMerge =
            mergeable &&
            top!==undefined &&
            top.kind===kind &&
            now-top.time<=MERGE_MS &&
            this.undoHistoryCurrent===this.undoHistory.length-1; 

        if(canMerge){
            top.text=text;
            top.caret=caret;
            top.time=now;
            return;
        }

        if(this.undoHistoryCurrent<this.undoHistory.length-1){
            this.undoHistory.length=this.undoHistoryCurrent+1;
        }
        this.undoHistory.push({text,caret,kind,time:now});

        while(this.undoHistory.length>UNDO_LIMIT){
            this.undoHistory.shift();
        }
        this.undoHistoryCurrent=this.undoHistory.length-1;
    }

    textUndo(){
        if(this.undoHistoryCurrent<=0)return;
        this.undoHistoryCurrent--;
        const entry=this.undoHistory[this.undoHistoryCurrent];
        this.applyHistoryEntry(entry);
    }

    textRedo(){
        if(this.undoHistoryCurrent>=this.undoHistory.length-1)return;
        this.undoHistoryCurrent++;
        const entry=this.undoHistory[this.undoHistoryCurrent];
        this.applyHistoryEntry(entry);
    }

    protected applyHistoryEntry(entry:HistoryEntry){
        this.setPlainText(entry.text);
        this.setTextCaretOffset(entry.caret);
    }

    canUndo(){return this.undoHistoryCurrent>0;}
    canRedo(){return this.undoHistoryCurrent<this.undoHistory.length-1;}

    markHistory(){this.commitHistory('other',false);}

    protected onInputHandler(ev:React.TargetedEvent<HTMLDivElement,InputEvent>){
        this.divAttr?.onInput?.(ev);
        if(ev.defaultPrevented)return;

        if(this.compositing)return;

        let ch=ev.data;
        if(ev.inputType=='insertParagraph'||(ev.inputType=='insertText' && ch==null)){
            ch='\n';
        }

        const {kind,mergeable}=this.normalizeInputType(ev.inputType);
        this.commitHistory(kind,mergeable);

        this.onInput?.(this,{
            char:ch,
            text:ev.dataTransfer?.getData('text/plain')??null,
            type:ev.inputType
        });
    }

    compositing=false;

    protected onCompositionStart(ev:React.TargetedEvent<HTMLDivElement,CompositionEvent>){
        this.divAttr?.onCompositionStart?.(ev)
        if(ev.defaultPrevented)return;
        this.compositing=true;
    }

    protected onCompositionEnd(ev:React.TargetedEvent<HTMLDivElement,CompositionEvent>){
        this.divAttr?.onCompositionEnd?.(ev)
        if(ev.defaultPrevented)return;
        this.compositing=false;
        this.commitHistory('composition',false);
        this.onInput?.(this,{char:ev.data,text:ev.data,type:'insertText'});
    }

    protected onPasteHandler(ev:React.TargetedEvent<HTMLDivElement,ClipboardEvent>){
        this.divAttr?.onPaste?.(ev);
        if(ev.defaultPrevented)return;
        const text=ev.clipboardData!.getData('text/plain');

        this.commitHistory('paste',false);
        this.insertText(text);
        this.commitHistory('paste',false);

        this.onInput?.(this,{char:null,text,type:'paste'});
        ev.preventDefault();
    }

    protected onKeyDownHandler(ev:React.TargetedKeyboardEvent<HTMLDivElement>){
        if(this.divAttr?.onKeyDown!=undefined){
            this.divAttr.onKeyDown(ev);
        }
        if(ev.defaultPrevented){
            return;
        }
        if((ev.ctrlKey||ev.metaKey) && ev.code=='KeyZ'){
            ev.preventDefault();
            if(ev.shiftKey){
                this.textRedo();
            }else{
                this.textUndo();
            }
            return;
        }
    }
    protected override async _initialize(): Promise<void> {
        this.reactComponentLifecycleEvent.componentDidMount.setListener(__name__+'.TextEditor',async ()=>{
            let div1=await this.rref.div1.waitValid();
            div1.addEventListener('compositionstart',(ev)=>this.onCompositionStart(ev as any));
            div1.addEventListener('compositionend',(ev)=>this.onCompositionEnd(ev as any));
            div1.addEventListener('compositionupdate',(ev)=>this.divAttr?.onCompositionUpdate?.(ev as any));
            this.commitHistory('other',false);
        })
    }

    jsx(props?: Readonly<React.Attributes & { children?: React.ComponentChildren; ref?: React.Ref<any> | undefined; }> | undefined, state?: Readonly<{}> | undefined, context?: any): React.ComponentChild {
        return <div contentEditable={true} ref={this.rref.div1} 
        style={{wordBreak:'break-all',overflowWrap:'word-break',whiteSpace:'pre-wrap',position:'relative',...this.divStyle}}
        className={(this.divClass??[]).join(' ')}
        {...this.divAttr}
        onPaste={(ev)=>{this.onPasteHandler(ev);}}
        onInput={(ev)=>this.onInputHandler(ev as any)}
        onBlur={(ev)=>this.onBlurHandler(ev)} onFocus={(ev)=>this.onFocusHandler(ev)}
        onKeyDown={(ev)=>this.onKeyDownHandler(ev)}
        ></div>
    }


    insertText(text:string){
        let {anchor,focus}=this.getTextCaretSelectedRange();
        let fullText=this.getPlainText();
        let min1=Math.min(anchor,focus);
        let max1=Math.max(anchor,focus);
        this.setPlainText(fullText.substring(0,min1)+text+fullText.substring(max1));
        this.setTextCaretOffset(min1+text.length);
    }

    deleteText(count:number){
        let offset=this.getTextCaretOffset();
        let fullText=this.getPlainText();
        let newText=fullText.substring(0,Math.max(0,offset-count))+fullText.substring(offset);
        this.setPlainText(newText);
        this.setTextCaretOffset(Math.max(0,offset-count))
    }


    protected savedSelection?:{anchorNode:Node|null,anchorOffset:number,focusNode:Node|null,focusOffset:number}

    protected onBlurHandler(ev: React.TargetedFocusEvent<HTMLDivElement>){
        (this.divAttr?.onBlur as any|undefined)?.bind(ev.currentTarget)?.(ev.currentTarget);
        this?.onBlur?.(this);
    }

    protected onFocusHandler(ev: React.TargetedFocusEvent<HTMLDivElement>){
        (this.divAttr?.onFocus as any|undefined)?.bind(ev.currentTarget)?.(ev.currentTarget);
        this.onFocus?.(this);
    }

    protected saveSelection(){
        let sel=window.getSelection();
        if(sel!=null && this.rref.div1.current!=null && this.rref.div1.current.contains(document.activeElement) && 
            this.rref.div1.current.contains(sel.anchorNode) && this.rref.div1.current.contains(sel.focusNode)
        ){
            this.savedSelection=objectPickField(sel,['anchorNode','anchorOffset','focusNode','focusOffset']) as any;
        }else{
            this.savedSelection=undefined;
        }
    }

    protected restoreSelection(){
        let sel=window.getSelection();
        if(sel!=null && this.savedSelection!=undefined && this.rref.div1.current!=null && this.rref.div1.current.contains(document.activeElement)){
            sel.setPosition(this.savedSelection.anchorNode,this.savedSelection.anchorOffset);
            sel.collapse(this.savedSelection.focusNode,this.savedSelection.focusOffset);
        }
        this.savedSelection=undefined;
    }

    getHtml(){
        return this.rref.div1.current?.innerHTML;
    }

    async setHtml(html:string){
        if(this.rref.div1.current==null){
            await Promise.race([this.rref.div1.waitValid(),sleep(16)])
        }
        if(this.rref.div1.current){
            this.rref.div1.current.innerHTML=html;
        }
    }

    getPlainText(){
        if(this.rref.div1.current==null)return '';
        return docNode2text(this.rref.div1.current!).concat();
    }

    async setPlainText(text:string,opt?:{record?:boolean}){
        if(text==''){
            //firefox prefer this.
            await this.setHtml('');
        }else{
            await this.setHtml(text2html(text))
        }
        if(opt?.record){
            this.commitHistory('other',false);
        }
    }


    getTextCaretOffset(){
        let sel=document.getSelection();
        let textParts=docNode2text(this.rref.div1.current!);
        if(sel?.focusNode==null){
            return 0;
        }
        return textParts.textOffsetFromNode(sel.focusNode,sel.focusOffset)
    }

    getTextCaretSelectedRange(){
        let sel=document.getSelection();
        let textParts=docNode2text(this.rref.div1.current!);
        if(sel?.focusNode==null){
            return {anchor:0,focus:0};
        }
        let focusPos=textParts.textOffsetFromNode(sel.focusNode,sel.focusOffset);
        let anchorPos=textParts.textOffsetFromNode(sel.anchorNode!,sel.anchorOffset);
        return {anchor:anchorPos,focus:focusPos};
    }

    getCoordinateByTextOffset(textOffset:number){
        let textParts=docNode2text(this.rref.div1.current!);
        let pos1=textParts.nodeFromTextOffset(textOffset);
        if(pos1.node!=null){
            let parentNode=pos1.node.parentNode;
            if(parentNode==null){
                return null;
            }
            if(pos1.node instanceof Text){
                let fulltext=pos1.node.data;
                this.saveSelection();
                let textPart1=document.createTextNode(fulltext.substring(0,pos1.offset));
                parentNode.insertBefore(textPart1,pos1.node);
                let markSpan=document.createElement('span')
                parentNode.insertBefore(markSpan,pos1.node);
                pos1.node.data=fulltext.substring(pos1.offset);
                let result={top:markSpan.offsetTop,bottom:markSpan.offsetTop+markSpan.offsetHeight,left:markSpan.offsetLeft};
                parentNode.removeChild(markSpan);
                parentNode.removeChild(textPart1);
                pos1.node.data=fulltext;
                this.restoreSelection();
                return result;
            }else if(pos1.node instanceof HTMLElement){
                return {top:pos1.node.offsetTop,bottom:pos1.node.offsetTop+pos1.node.offsetHeight,left:pos1.node.offsetLeft};
            }
        }
        return null;
    }

    setTextCaretOffset(offset:number|'start'|'end'){
        let sel=window.getSelection();
        let textParts=docNode2text(this.rref.div1.current!);
        if(sel==null)return;
        if(typeof offset === 'number'){
            let pos=textParts.nodeFromTextOffset(offset);
            if(pos.node!=null){
                sel.setPosition(pos.node,pos.offset)
            }
        }else if(offset=='start'){
            let rng1=new Range()
            rng1.selectNodeContents(this.rref.div1.current!);
            sel.setPosition(rng1.startContainer,rng1.startOffset);
        }else if(offset=='end'){
            let rng1=new Range()
            rng1.selectNodeContents(this.rref.div1.current!);
            sel.setPosition(rng1.endContainer,rng1.endOffset);
        }
    }

    setTextCaretSelectedRange(anchorPos:number,focusPos:number){
        let sel=window.getSelection();
        let textParts=docNode2text(this.rref.div1.current!);
        if(sel==null)return;
        let anchor=textParts.nodeFromTextOffset(anchorPos);
        let focus=textParts.nodeFromTextOffset(focusPos);
        sel.setPosition(anchor.node,anchor.offset);
        if(focus.node!=null){
            sel.extend(focus.node,focus.offset)
        }
    }

    scrollToBottom(){
        this.rref.div1.current!.scrollTop=this.rref.div1.current!.scrollHeight;
    }

    isEditing(){
        return document.activeElement!=null && 
            this.rref.div1.current!=null && 
            ((document.activeElement===this.rref.div1.current) ||
                ((document.activeElement!.compareDocumentPosition(this.rref.div1.current!)&Node.DOCUMENT_POSITION_CONTAINS)!=0)
            )
    }
}

interface PlainTextEditorInputProps extends TextEditorProps{
    value?:string,
    onChange?:(newValue:string)=>void
}

import {ReactEventTarget} from './input'
export class PlainTextEditorInput<RP extends PlainTextEditorInputProps=PlainTextEditorInputProps> extends ReactEventTarget<RP>{
    ref=new ReactRefEx<TextEditor>();
    get value(){
        return this.ref.current?.getPlainText()??'';
    }
    set value(v:string){
        this.ref.current?.setPlainText(v);
    }
    protected _savedState:Record<string,any>={};
    protected _checkValueProp(){
        if(this.props.value!=undefined && this.props.value!=this._savedState.value){
            this._savedState.value=this.props.value;
            if(this.props.value!=this.value){
                this.value=this.props.value;
            }
        }
    }

    render(){
        this._checkValueProp();
        return <TextEditor onInput={()=>this.dispatchEvent(new Event('change'))} {...this.props} ref={this.ref}/>
    }
}