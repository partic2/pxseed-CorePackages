
import * as React from 'preact'
import { ReactRefEx, ReactRender, css} from 'partic2/pComponentUi/domui'
import {bindToRemoteRpcTask, getPersistentRegistered, importRemoteModule,ServerHostWorker1RpcName} from 'partic2/pxprpcClient/registry'
import { GetCurrentTime, LogHandlerArg0, Ref2, Task, assert, future, requirejs, sleep, throwIfAbortError } from 'partic2/jsutils1/base'
import { BuildUrlFromJsEntryModule, GetJsEntry, GetPersistentConfig, getResourceManager, path, RequestDownload, SavePersistentConfig, selectFile, useDeviceWidth } from 'partic2/jsutils1/webutils'
import {promptWithForm, SimpleReactForm1, ValueCheckBox} from 'partic2/pComponentUi/input'
import {alert, appendFloatWindow, confirm, prompt, css as windowCss, WindowComponent, removeFloatWindow, rootWindowGroup, ensureRootWindowContainer, language} from 'partic2/pComponentUi/window'   
var registryModuleName='partic2/packageManager/registry';
import {TaskLocalRef,Singleton, newEventBuffer} from 'partic2/CodeRunner/jsutils2'

export var __name__=requirejs.getLocalRequireModule(require);
//remote code context

import type * as registryModType from 'partic2/packageManager/registry'
import type { PxseedConfig } from 'pxseedBuildScript/buildlib'
import { PlainTextEditorInput, TextEditor } from 'partic2/pComponentUi/texteditor'
import { DefaultWorkspaceWindowComponent, NewWindowHandle, NewWindowHandleLists, openNewWindow, openNewWindowPipeline  } from 'partic2/pComponentUi/workspace'


let i18n={
    install:'install',
    list:'list',
    filter:'filter',
    urlOrPackageName:'url/package name',
    packageName:'package name',
    exportPackageArchive:'export package archive',
    importPackageArchive:'import package archive',
    packageNamesPerLine:'package names (one per line)',
    saveFilePath:'save to server file path',
    importFilePath:'load from server file path',
    browserDownload:'browser download',
    browserUpload:'browser upload',
    filePathHint:'absolute path in the server file system, e.g. /D:/path/archive.pxpack',
    exported:'exported',
    imported:'imported',
    exporting:'exporting...',
    importing:'importing...',
    createPackage:'create package',
    webui:'webui',
    uninstall:'uninstall',
    error:'error',
    upgradeCorePackages:'upgrade pxseed core',
    packageManager:"package manager",
    done:'done',
    cleanPackageInstallCache:'clean install cache',
    updatePackageIndex:'update package index',
    installAndUseV2:'install and use v2',
    restartServerWorker:'restart server worker',
    setPackageManagerWebuiEntry:'set package manager webui entry',
}

if(language.get().split('-').includes('zh')){
    i18n.install='安装'
    i18n.list='列出'
    i18n.filter='过滤'
    i18n.urlOrPackageName='url或包名'
    i18n.packageName='包名'
    i18n.exportPackageArchive='导出包归档'
    i18n.importPackageArchive='导入包归档'
    i18n.packageNamesPerLine='要打包的包名（每行一个）'
    i18n.saveFilePath='保存到服务器文件路径'
    i18n.importFilePath='从服务器文件路径导入'
    i18n.browserDownload='使用浏览器下载'
    i18n.browserUpload='使用浏览器上传'
    i18n.filePathHint='服务器文件系统中的绝对路径，例如 /D:/path/archive.pxpack'
    i18n.exported='导出完成'
    i18n.imported='导入完成'
    i18n.exporting='正在导出...'
    i18n.importing='正在导入...'
    i18n.createPackage='创建包'
    i18n.uninstall='卸载'
    i18n.error='错误'
    i18n.upgradeCorePackages='升级PXSEED核心库'
    i18n.packageManager='包管理'
    i18n.done='完成'
    i18n.cleanPackageInstallCache='清除安装缓存'
    i18n.restartServerWorker='重启服务端Worker'
    i18n.updatePackageIndex='更新包信息'
    i18n.installAndUseV2='安装并使用V2版'
    i18n.setPackageManagerWebuiEntry='设置WebUI入口'
}

let remoteModule={
    registry:new Singleton(async ()=>{
        return await importRemoteModule(
            await (await getPersistentRegistered(ServerHostWorker1RpcName))!.ensureConnected(),'partic2/packageManager/registry') as typeof import('partic2/packageManager/registry');
    }),
    misc:new Singleton(async ()=>{
        return await importRemoteModule(
            await (await getPersistentRegistered(ServerHostWorker1RpcName))!.ensureConnected(),'partic2/packageManager/misc') as typeof import('partic2/packageManager/misc');
    }),
    jsutils2:new Singleton(async ()=>{
        return await importRemoteModule(
            await (await getPersistentRegistered(ServerHostWorker1RpcName))!.ensureConnected(),'partic2/CodeRunner/jsutils2') as typeof import('partic2/CodeRunner/jsutils2');
    })
}

import {getIconUrl} from 'partic2/pxseedMedia1/index1'
import { ReactDragController } from 'partic2/pComponentUi/transform'
import { SimpleLogViewer } from '../CodeRunner/Component1'
import { setPackageManagerWebuiEntry } from './webui'


let resourceManager=getResourceManager(__name__);





class WindowListIcon extends React.Component<{},{
    hideList:boolean,
    listWidth:number,
    listHeight:number,
    windows:{title:string,visible:boolean,index:number}[]
}>{
    drag=new ReactDragController();
    constructor(props:any,ctx:any){
        super(props,ctx);
        this.setState({hideList:false,listWidth:250,listHeight:320,windows:[]})
    }
    async onExpandClick(){
        let moved=this.drag.checkIsMovedSinceLastCheck()
        if(!moved){
            if(this.state.hideList)
            await this.onWindowListChange()
            this.setState({hideList:!this.state.hideList})
        }
    }
    mounted=false;
    onWindowListChange=async ()=>{
        let windows=new Array<{title:string,visible:boolean,index:number}>();
        for(let t2=0;t2<NewWindowHandleLists.value.length;t2++){
            let t1=NewWindowHandleLists.value[t2];
            if(t1.parentWindow==undefined){
                windows.push({title:t1.title??'Untitle',visible:!await t1.isHidden(),index:t2})
            }
        }
        this.setState({windows})
    }
    onWindowResize=async ()=>{
        //TODO: How to find a good place to move to?
        //this.drag.dragged.newPos?.({left:window.innerWidth-this.state.listWidth-10,top:window.innerHeight-this.state.listHeight-40});
    }
    async componentDidMount(): Promise<void> {
        this.setState({listWidth:Math.min(250,window.innerWidth),listHeight:Math.min(320,window.innerHeight-32)});
        this.mounted=true;
        NewWindowHandleLists.onChange.setListener(__name__+'.WindowListIcon',this.onWindowListChange);
        window.addEventListener('resize',this.onWindowResize);
        await this.onWindowListChange();
    }
    componentWillUnmount(): void {
        this.mounted=false;
        NewWindowHandleLists.onChange.deleteListener(__name__+'.WindowListIcon');
        window.removeEventListener('resize',this.onWindowResize);
    }
    render(props?: Readonly<React.Attributes & { children?: React.ComponentChildren; ref?: React.Ref<any> | undefined }> | undefined, state?: Readonly<{}> | undefined, context?: any): React.ComponentChildren {
        return <div style={{display:'inline-block',position:'absolute',pointerEvents:'none'}} 
        ref={this.drag.draggedRef({left:window.innerWidth-this.state.listWidth-10,top:window.innerHeight-this.state.listHeight-40})}>
        <div style={{width:this.state.listWidth+'px',height:this.state.listHeight+'px',display:'flex',flexDirection:'column-reverse'}}>{
            this.state.hideList?null:<div>{
                this.state.windows.map((t1)=><div className={[css.flexRow,css.simpleCard].join(' ')} style={{pointerEvents:'auto'}}>
                    <div style={{display:'flex',flexGrow:'1',wordBreak:'break-all'}} onClick={()=>NewWindowHandleLists.value[t1.index].activate()}>{t1.title}</div>
                    <img draggable={false} src={t1.visible?getIconUrl('eye.svg'):getIconUrl('eye-off.svg')} onClick={()=>{
                        if(t1.visible){
                            NewWindowHandleLists.value[t1.index].hide();
                        }else{
                            NewWindowHandleLists.value[t1.index].activate();
                        }
                    }}/>
                </div>)
            }</div>
        }</div>
        <div className={css.flexRow}>
            <div style={{flexGrow:'1'}}></div>
            <div draggable={false} style={{pointerEvents:'auto',touchAction:'none'}} {...this.drag.trigger} onPointerUp={(ev)=>{this.onExpandClick();}}>
                <img draggable={false} src={getIconUrl('layers.svg')} 
                    style={{width:'32px',height:'32px',touchAction:'none'}}/>
            </div>
            
        </div>
        </div>
    }
}


const SimpleButton=(props:React.RenderableProps<{
    onClick: () => void;
}>)=><a href="javascript:;" onClick={()=>props.onClick()} className={css.simpleCard}>{props.children}</a>;

export async function startWebuiForPackage(pkgName:string){
    let registry=await remoteModule.registry.get();
    let config1=await registry.getPxseedConfigForPackage(pkgName);
    assert(config1!=null,'packages not found.');
    assert(config1.extra?.[registryModuleName]?.webui!=undefined,'No webui info found in package');
    let pmopt=config1.extra[registryModuleName] as registryModType.PackageManagerConfig;
    let entry=pmopt.webui!.entry
    if(entry.startsWith('.')){
        entry=path.join(pkgName,entry)
    }
    let entryModule=await import(entry);
    if(entryModule.main!=undefined){
        Task.fork(function*():Generator<any,any>{
            let r:any=null;
            if(entryModule.main.constructor.name=='GeneratorFunction'){
                r=yield* entryModule.main('webui')
            }else{
                r=entryModule.main('webui');
                if(r instanceof Promise){
                    r=yield r;
                }
            }
        }).run();
    }
}

class PackageWebUiEntry extends React.Component<{pmopt:registryModType.PackageManagerConfig,packageName:string}>{
    async launchWebui(){
        try{
            await startWebuiForPackage(this.props.packageName)
        }catch(err){
            //use current cache
            let pmopt=this.props.pmopt
            let entry=pmopt.webui!.entry
            if(entry.startsWith('.')){
                entry=path.join(this.props.packageName,entry)
            }
            let entryModule=await import(entry);
            if(entryModule.main!=undefined){
                Task.fork(function*():Generator<any,any>{
                    let r:any=null;
                    if(entryModule.main.constructor.name=='GeneratorFunction'){
                        r=yield* entryModule.main('webui')
                    }else{
                        r=entryModule.main('webui');
                        if(r instanceof Promise){
                            r=yield r;
                        }
                    }
                }).run();
            }
        }
    }
    render(props?: Readonly<React.Attributes & { children?: React.ComponentChildren; ref?: React.Ref<any> | undefined }> | undefined, state?: Readonly<{}> | undefined, context?: any): React.ComponentChildren {
        let iconUrl=this.props.pmopt.webui?.icon;
        if(iconUrl==undefined){
            iconUrl=getIconUrl('package.svg')
        }else{
            iconUrl=resourceManager.getUrl(iconUrl);
        }
        return <div style={{display:'inline-flex',flexDirection:'column',alignItems:'center',
            width:'100px',height:'120px',padding:'4px'}} onClick={()=>this.launchWebui()}>
            <div><img src={iconUrl} style={{width:'80px',height:'80px'}}></img></div>
            <div style={{textAlign:'center',wordBreak:'break-all'}}>{this.props.pmopt.webui?.label??this.props.packageName}</div>
        </div>
    }
}

class PackagePanel extends React.Component<{},{
    packageList:PxseedConfig[],
    statusText:string
}>{
    rref={
        installPackageName:new ReactRefEx<TextEditor>(),
        listFilter:new ReactRefEx<TextEditor>()
    }
    constructor(props:any,context:any){
        super(props,context);
        this.setState({packageList:[],statusText:''});
    }
    async install(){
        let dlg=await prompt(<div className={css.flexRow} style={{alignItems:'center'}}>
            {i18n.urlOrPackageName}:<TextEditor ref={this.rref.installPackageName} 
                divClass={[css.simpleCard]}
                divStyle={{width:Math.min(window.innerWidth-8,300)}}
            />
        </div>,i18n.install);
        if((await dlg.response.get())==='cancel'){
            dlg.close();
            return
        }
        let source=(await this.rref.installPackageName.waitValid()).getPlainText();
        dlg.close();
        this.setState({statusText:'Installing...'})
        try{
            const registry=await remoteModule.registry.get();
            const jsutils2=await remoteModule.jsutils2.get();
            let logBuffer=await jsutils2.newEventBuffer<LogHandlerArg0>();
            let localLogBuffer=await newEventBuffer<LogHandlerArg0>();
            await openNewWindow(<SimpleLogViewer logSources={[logBuffer,localLogBuffer]}/>,{title:'LOG'})
            await Task.fork(function *(){
                bindToRemoteRpcTask();
                yield jsutils2.setTaskLocalLogBuffer(logBuffer)
                yield registry.installPackage!(source);
            }).run();
            localLogBuffer.push({level:'info',label:__name__,msg:['installed']});
            this.refreshList();
        }catch(err:any){
            throwIfAbortError(err);
            alert('Failed:'+err.message+err.remoteStack);
        }finally{
            this.setState({statusText:''});
        }
    }
    async exportPackagesArchive(){
        let finalStatus='';
        let lastInput={packages:'',browserDownload:false,filePath:''};
        try{
            while(true){
                let input=await promptWithForm(<SimpleReactForm1>{(form1)=>{
                    return <div style={{padding:'8px',minWidth:'320px'}}>
                        <div>{i18n.packageNamesPerLine}:</div>
                        <PlainTextEditorInput ref={form1.getRefForInput('packages')} divStyle={{border:'solid 1px #888',minHeight:'120px'}}/>
                        <label style={{display:'flex',alignItems:'center',gap:'6px',marginTop:'6px'}}>
                            <ValueCheckBox ref={form1.getRefForInput('browserDownload')}/>
                            <span>{i18n.browserDownload}</span>
                        </label>
                        <div>{i18n.saveFilePath}:</div>
                        <input style={{width:'100%',boxSizing:'border-box'}} ref={form1.getRefForInput('filePath')} type='text'/>
                        <div style={{fontSize:'12px',opacity:0.7}}>{i18n.filePathHint}</div>
                    </div>
                }}</SimpleReactForm1>,{title:i18n.exportPackageArchive,initialValue:lastInput});
                if(input==null)return;
                lastInput={
                    packages:String(input.packages??''),
                    browserDownload:input.browserDownload===true,
                    filePath:String(input.filePath??''),
                };
                let names=lastInput.packages.split(/\r?\n/).map(t1=>t1.trim()).filter(t1=>t1!=='');
                if(names.length===0){
                    await alert(i18n.packageNamesPerLine,i18n.error);
                    continue;
                }
                let filePath=lastInput.filePath.trim();
                if(!lastInput.browserDownload && filePath===''){
                    await alert(i18n.saveFilePath,i18n.error);
                    continue;
                }
                try{
                    const registry=await remoteModule.registry.get();
                    this.setState({statusText:i18n.exporting});
                    if(lastInput.browserDownload){
                        let result=await registry.exportPackagesArchive!(names);
                        RequestDownload(result.data as any,result.fileName);
                    }else{
                        let result=await registry.exportPackagesArchiveToFile!(names,filePath);
                        finalStatus=i18n.exported+': '+result.filePath;
                    }
                    return;
                }catch(err:any){
                    throwIfAbortError(err);
                    await alert('Failed:'+err.message+(err.remoteStack??''),i18n.error);
                }finally{
                    this.setState({statusText:''});
                }
            }
        }catch(err:any){
            throwIfAbortError(err);
            await alert('Failed:'+err.message+(err.remoteStack??''),i18n.error);
        }finally{
            this.setState({statusText:finalStatus});
        }
    }
    async importPackagesArchive(){
        let finalStatus='';
        try{
            let input=await promptWithForm(<SimpleReactForm1>{(form1)=>{
                return <div style={{padding:'8px',minWidth:'320px'}}>
                    <label style={{display:'flex',alignItems:'center',gap:'6px'}}>
                        <ValueCheckBox ref={form1.getRefForInput('browserUpload')}/>
                        <span>{i18n.browserUpload}</span>
                    </label>
                    <div>{i18n.importFilePath}:</div>
                    <input style={{width:'100%',boxSizing:'border-box'}} ref={form1.getRefForInput('filePath')} type='text'/>
                    <div style={{fontSize:'12px',opacity:0.7}}>{i18n.filePathHint}</div>
                </div>
            }}</SimpleReactForm1>,{title:i18n.importPackageArchive,initialValue:{
                browserUpload:false,filePath:''
            }});
            if(input==null)return;
            let filePath=String(input.filePath??'').trim();
            if(input.browserUpload!==true && filePath===''){
                await alert(i18n.importFilePath,i18n.error);
                return;
            }
            const registry=await remoteModule.registry.get();
            let result:any;
            this.setState({statusText:i18n.importing});
            if(input.browserUpload===true){
                let selected=await selectFile();
                if(selected==null || selected.length===0)return;
                let data=new Uint8Array(await selected.item(0)!.arrayBuffer());
                result=await registry.importPackagesArchive!(data);
            }else{
                result=await registry.importPackagesArchiveFromFile!(filePath);
            }
            await this.refreshList();
            let failed=result?.failed??[];
            if(failed.length>0){
                await alert(failed.map((t1:any)=>t1.name+': '+t1.error).join('\n'),i18n.error);
            }
            finalStatus=i18n.imported+': '+(result?.installed?.length??0);
        }catch(err:any){
            throwIfAbortError(err);
            await alert('Failed:'+err.message+(err.remoteStack??''),i18n.error);
        }finally{
            this.setState({statusText:finalStatus});
        }
    }
    filterString:string='webui'
    async requestListPackage(){
        let dlg=await prompt(<div className={css.flexRow} style={{alignItems:'center'}}>
            {i18n.filter}:<TextEditor ref={this.rref.listFilter}
                divClass={[css.simpleCard]}
                divStyle={{width:Math.min(window.innerWidth-8,300)}}/>
        </div>,i18n.list);
        (await this.rref.listFilter.waitValid()).setPlainText(this.filterString);
        if((await dlg.response.get())==='cancel'){
            dlg.close();
            return;
        }else{
            this.filterString=this.rref.listFilter.current!.getPlainText();
            dlg.close();
            await this.refreshList();
        }
    }
    async refreshList(){
        try{
            let registry=await remoteModule.registry.get();
            this.setState({
                packageList:await registry.listPackagesArray(this.filterString)
            });
        }catch(err:any){
            this.setState({
                packageList:[{
                    "loaders": [
                      {
                        "name": "typescript"
                      }
                    ],
                    "name": "partic2/JsNotebook",
                    "extra":{
                      "partic2/packageManager/registry":{
                        "webui":{
                            "entry":"./index",
                            "label":"Js Notebook",
                            "icon":"/partic2/pxseedMedia1/icons/sidebar.svg"
                        }
                      }
                    }
                  },{
                    "loaders": [
                      {
                        "name": "typescript"
                      }
                    ],
                    "name": "pxseedServer2023",
                    "extra":{
                      "partic2/packageManager/registry":{
                        "webui":{
                            "entry":"./webui",
                            "label":"pxseedServer2023",
                            "icon":"/partic2/pxseedMedia1/icons/server.svg"
                        }
                      }
                    }
                  }],
                statusText:'Failed to connect to server :'+err.toString()
            });
        }
    }
    async showCreatePackage(){
        try{
            let basicInfo=await promptWithForm(<SimpleReactForm1>{(form1)=>{
                return <div style={{padding:'8px',minHeight:'0px',overflow:'auto',minWidth:'250px'}}>
                    <div>name:</div>
                    <div><input style={{width:'100%',boxSizing:'border-box'}} ref={form1.getRefForInput('name')} type='text'/></div>
                    <div>loaders:</div>
                    <PlainTextEditorInput ref={form1.getRefForInput('loaders')} divStyle={{border:'solid 1px black'}}/>
                    <div>description:</div>
                    <PlainTextEditorInput ref={form1.getRefForInput('description')} divStyle={{border:'solid 1px black'}}/>
                    <div>dependencies:</div>
                    <PlainTextEditorInput ref={form1.getRefForInput('dependencies')} divStyle={{border:'solid 1px black'}}/>
                    <SimpleReactForm1 ref={form1.getRefForInput('webui')}>{form1=><div>
                        <div>webui relative config:</div>
                        <div>entry:</div>
                        <div><input style={{width:'100%',boxSizing:'border-box'}} ref={form1.getRefForInput('entry')} type='text'/></div>
                        <div>label:</div>
                        <div><input style={{width:'100%',boxSizing:'border-box'}} ref={form1.getRefForInput('label')} type='text'/></div>
                        <div>icon:</div>
                        <div><input style={{width:'100%',boxSizing:'border-box'}} ref={form1.getRefForInput('icon')} type='text'/></div>
                    </div>}</SimpleReactForm1>
                    <div>clean:</div>
                    <PlainTextEditorInput ref={form1.getRefForInput('clean')} divStyle={{border:'solid 1px black'}}/>
                </div>
            }}</SimpleReactForm1>,{title:i18n.createPackage,initialValue:{
                name:'scopeName/packageName',
                loaders:JSON.stringify([
                    {"name": "copyFiles","include": ["assets/**/*"]},
                    {"name": "typescript"}
                ],undefined,4),
                clean:JSON.stringify({
                    include:['**/*.js','assets/**/*'],
                    exclude:['data']
                },undefined,4),
                webui:{
                    entry:'./webui',
                    label:'',
                    icon:''
                }
            }})
            if(basicInfo==null){
                return;
            }
            try{
                basicInfo.loaders=JSON.parse(basicInfo.loaders);
                basicInfo.clean=JSON.parse(basicInfo.clean);
                let registry=await remoteModule.registry.get();
                let scopeName=basicInfo.name.split('/')[0];
                let urlTpl=await registry.getUrlTemplateFromScopeName!(scopeName);
                basicInfo.repositories=JSON.stringify({
                    [scopeName]:urlTpl??['https://github.com/'+scopeName+'/pxseed-${subname}']
                },undefined,4);
                basicInfo=await promptWithForm(<SimpleReactForm1>{(form1)=>{
                    return <div>
                        <div>repositories:</div>
                        <PlainTextEditorInput ref={form1.getRefForInput('repositories')} divStyle={{border:'solid 1px black'}}/>
                    </div>
                }}</SimpleReactForm1>,{title:i18n.createPackage,initialValue:basicInfo})
                if(basicInfo==null){
                    return;
                }
                basicInfo.extra={};
                let opt={} as registryModType.PackageManagerConfig;
                let inPath=basicInfo.webui.entry as string;
                if(inPath!=''){
                    if(inPath.startsWith('./')){
                        inPath=basicInfo.name+inPath.substring(1);
                    }
                    opt.webui={entry:inPath,label:basicInfo.name};
                    inPath=basicInfo.webui.icon as string;
                    if(inPath!=''){
                        if(inPath.startsWith('./')){
                            inPath=basicInfo.name+inPath.substring(1);
                        }
                        opt.webui.icon=inPath;
                    }
                    if(basicInfo.webui.label!=''){
                        opt.webui.label=basicInfo.webui.label;
                    }
                }
                delete basicInfo.webui
                opt.dependencies=(basicInfo.dependencies as string).split(',').filter(v=>v!='');
                delete basicInfo.dependencies
                opt.repositories=JSON.parse(basicInfo.repositories);
                delete basicInfo.repositories
                basicInfo.extra['partic2/packageManager/registry']=opt;
                await registry.createPackageTemplate1!(basicInfo);
                await alert(i18n.done,'CAUTION');
            }catch(err:any){
                throwIfAbortError(err);
                alert('Failed:'+err.message+err.stack+'\n--------\n'+err.remoteStack);
            }
        }catch(err:any){
            await alert(err.message+'\n'+err.stack,'ERROR');
        }
        await this.refreshList();
    }
    
    async uninstall(){
        let dlg=await prompt(<div className={css.flexRow} style={{alignItems:'center'}}>
            {i18n.packageName}:<TextEditor ref={this.rref.installPackageName} 
                divClass={[css.simpleCard]}
                divStyle={{width:Math.min(window.innerWidth-8,300)}}
            />
        </div>,i18n.uninstall);
        if((await dlg.response.get())==='cancel'){
            dlg.close();
            return
        }
        let pkgName=(await this.rref.installPackageName.waitValid()).getPlainText();
        dlg.close();
        if(await confirm(`Uninstall package ${pkgName}?`)=='ok'){
            let registry=await remoteModule.registry.get();
            this.setState({statusText:'uninstalling...'})
            try{
                await registry.uninstallPackage!(pkgName);
            }catch(err:any){
                throwIfAbortError(err);
                alert('Failed:'+err.message+err.remoteStack);
            }finally{
                this.setState({statusText:''})
            }
            this.refreshList();
        }
    }
    async openNotebook(){
        try{
            let {openWorkspaceWithProfile}=await import('partic2/JsNotebook/workspace')
            let nbw=await openWorkspaceWithProfile.openJSNotebookFirstProfileWorkspace({
                defaultStartupScript:`import2env('partic2/jsutils1/base');
import2env('partic2/jsutils1/webutils');
import2env('partic2/CodeRunner/jsutils2');
import2env('partic2/packageManager/registry');`,
                notebookDirectory:path.join(__name__,'..','notebook'),
                sampleCode:[`installPackage('xxx')`,`listPackagesArray('')`]
            });
            nbw.title='PackageManager'
            await nbw.start();
        }catch(err:any){
            await alert(err.errorMessage,i18n.error)
        }
    }
    componentDidMount(): void {
        this.refreshList();
    }
    renderPackageList(){
        return this.state.packageList.filter(pkg=>pkg.extra?.[registryModuleName]!=undefined).map(pkg=>{
            return <PackageWebUiEntry pmopt={pkg.extra![registryModuleName]} packageName={pkg.name}/>
        })
    }
    async upgradeCorePackages(){
        try{
            let resp=await confirm(i18n.upgradeCorePackages+'?');
            if(resp=='cancel')return;
            this.setState({statusText:'upgrading package...'});
            const registry=await remoteModule.registry.get();
            const jsutils2=await remoteModule.jsutils2.get();
            let logBuffer=await jsutils2.newEventBuffer<LogHandlerArg0>();
            let localLogBuffer=await newEventBuffer<LogHandlerArg0>();
            await openNewWindow(<SimpleLogViewer logSources={[logBuffer,localLogBuffer]}/>,{title:'LOG'})
            await Task.fork(function *(){
                bindToRemoteRpcTask();
                yield jsutils2.setTaskLocalLogBuffer(logBuffer)
                yield registry.UpgradeCorePackages();
            }).run();
            localLogBuffer.push({level:'info',label:__name__,msg:['upgrading core packages done.']});
        }catch(err:any){
            throwIfAbortError(err);
            alert('Failed:'+err.message+err.remoteStack);
        }finally{
            this.setState({statusText:''})
        }
    }
    async cleanPackageInstallCache(){
        let registry=await remoteModule.registry.get();
        this.setState({statusText:'cleaning...'})
        try{
            await registry.cleanPackageInstallCache();
        }catch(err:any){
            throwIfAbortError(err);
            alert('Failed:'+err.message+err.remoteStack);
        }finally{
            this.setState({statusText:''});
        }
    }
    async updatePackageIndex(){
        let registry=await remoteModule.registry.get();
        this.setState({statusText:'updating...'});
        try{
            await registry.updatePackagesDatabase();
        }catch(err:any){
            throwIfAbortError(err);
            alert('Failed:'+err.message+err.remoteStack);
        }finally{
            this.setState({statusText:''})
        }
    }
    async installAndUseV2(){
        let registry=await remoteModule.registry.get();
        let jsutils2=await remoteModule.jsutils2.get();
        this.setState({statusText:'processing...'})
        let logBuffer=await jsutils2.newEventBuffer<LogHandlerArg0>();
        let localLogBuffer=await newEventBuffer<LogHandlerArg0>();
        await openNewWindow(<SimpleLogViewer logSources={[logBuffer,localLogBuffer]}/>,{title:'LOG'})
        await Task.fork(function *(){
            bindToRemoteRpcTask();
            yield jsutils2.setTaskLocalLogBuffer(logBuffer)
            let config=yield* Task.yieldWrap(registry.getPxseedConfigForPackage('partic2/packageManager2'));
            if(config==null){
                yield registry.installPackage('partic2/packageManager2');
            }
            localLogBuffer.push({level:'info',label:__name__,msg:['installing packageManager2 done.']});
            yield setPackageManagerWebuiEntry({module:'partic2/packageManager2/webui',func:'main'});
        }).run();
        let {config}=await import('./webui')
        config.warningBeforeUnload=false;
        globalThis.location.reload();
    }
    async restartServerWorker(){
        let resp=await confirm(i18n.restartServerWorker+'?');
        if(resp=='cancel')return;
        this.setState({statusText:'restarting server worker...Will reload after 500ms'});
        let registry=await remoteModule.registry.get();
        registry.serverHostWorker1Restart().catch(()=>{});
        await sleep(500);
        let {config}=await import('./webui')
        config.warningBeforeUnload=false;
        globalThis.location.reload();
    }
    async setPackageManagerWebuiEntry(){
        let result=await promptWithForm(<SimpleReactForm1>{(form1)=>{
            return <div>
                module:<PlainTextEditorInput ref={form1.getRefForInput('module')} divStyle={{border:'solid black 1px',minHeight:'100px'}}/>
                func:<PlainTextEditorInput ref={form1.getRefForInput('func')} divStyle={{border:'solid black 1px'}}/>
            </div>
        }}</SimpleReactForm1>,{title:'WebUI Entry'})
        if(result==null)return;
        setPackageManagerWebuiEntry(result);
    }
    render(props?: Readonly<React.Attributes & { children?: React.ComponentChildren; ref?: React.Ref<any> | undefined }> | undefined, state?: Readonly<{}> | undefined, context?: any): React.ComponentChild {
        return [
            <div className={css.flexColumn}>
                <div style={{display:'flex',flexDirection:'row',flexWrap:'wrap'}}>
                    <SimpleButton onClick={()=>this.requestListPackage()}>{i18n.list}</SimpleButton>
                    <SimpleButton onClick={()=>this.install()}>{i18n.install}</SimpleButton>
                    <SimpleButton onClick={()=>this.uninstall()}>{i18n.uninstall}</SimpleButton>
                    <SimpleButton onClick={()=>this.showCreatePackage()}>{i18n.createPackage}</SimpleButton>
                    <SimpleButton onClick={()=>this.exportPackagesArchive()} >{i18n.exportPackageArchive}</SimpleButton>
                    <SimpleButton onClick={()=>this.importPackagesArchive()} >{i18n.importPackageArchive}</SimpleButton>
                    <SimpleButton onClick={()=>this.upgradeCorePackages()} >{i18n.upgradeCorePackages}</SimpleButton>
                    <SimpleButton onClick={()=>this.cleanPackageInstallCache()} >{i18n.cleanPackageInstallCache}</SimpleButton>
                    <SimpleButton onClick={()=>this.updatePackageIndex()} >{i18n.updatePackageIndex}</SimpleButton>
                    <SimpleButton onClick={()=>this.openNotebook()} >notebook</SimpleButton>
                    <SimpleButton onClick={()=>this.restartServerWorker()} >{i18n.restartServerWorker}</SimpleButton>
                    <SimpleButton onClick={()=>this.installAndUseV2()} >{i18n.installAndUseV2}</SimpleButton>
                    <SimpleButton onClick={()=>this.setPackageManagerWebuiEntry()} >{i18n.setPackageManagerWebuiEntry}</SimpleButton>
                    <div style={{display:'inline-block',color:'red'}}>{this.state.statusText}</div>
                </div>
                <div style={{flexGrow:1}}>{
                    this.renderPackageList()
                }</div>
            </div>
        ]
    }
    
}


export let floatTaskListView={
    ref:new ReactRefEx() as ReactRefEx<WindowComponent>|null,
    component:null as React.VNode|null,
    event:new EventTarget(),
    windowListIconRef:new ReactRefEx<WindowListIcon>(),
    setHideList(hide:boolean){
        this.windowListIconRef.current?.setState({hideList:hide});
    }
}

let renderPackagePanel=async()=>{
    openNewWindow(<PackagePanel/>,{title:i18n.packageManager,layoutHint:__name__+'.PackagePanel',windowOptions:{closeIcon:null}});
    if(floatTaskListView.ref!=null){
        floatTaskListView.component=<WindowComponent keepTop={true} ref={floatTaskListView.ref} borderless={true} initialLayout={{left:0,top:0,width:0,height:0}}>
        <WindowListIcon ref={floatTaskListView.windowListIconRef}/>
    </WindowComponent>
        appendFloatWindow(floatTaskListView.component)
    }
    
};

export function disableFloatTaskListView(){
    if(floatTaskListView.component!=null){
        removeFloatWindow(floatTaskListView.component);
    }
    floatTaskListView.ref=null;
    floatTaskListView.component=null;
}

export function setFloatTaskListViewVisible(visible:boolean){
    if(visible){
        floatTaskListView.ref?.current?.activate();
    }else{
        floatTaskListView.ref?.current?.hide();
    }
}

export async function openPackageMainWindow(appInfo:{pkgName:string,beforeUnload?:()=>Promise<void>},...args:Parameters<typeof openNewWindow>){
    if(args[1]==undefined){
        args[1]={}
    }
    if(args[1].windowOptions==undefined){
        args[1].windowOptions={}
    }
    if(args[1].windowOptions.titleBarButton==undefined){
        args[1].windowOptions.titleBarButton=[]
    }
    let windowHandler:NewWindowHandle
    args[1].windowOptions.titleBarButton.unshift({
        icon:getIconUrl('refresh-ccw.svg'),
        onClick:async ()=>{
            windowHandler.close();
            await appInfo.beforeUnload?.()
            for(let t1 of Object.keys(await requirejs.getDefined())){
                if(t1.startsWith(appInfo.pkgName+'/')){
                    await requirejs.undef(t1);
                }
            }
            let registry=await remoteModule.registry.get();
            await registry.unloadPackageModules(appInfo.pkgName);

            await registry.buildPackageAndNotfiy(appInfo.pkgName)
            startWebuiForPackage(appInfo.pkgName);
        }
    })
    windowHandler=await openNewWindow(...args);
    return windowHandler;
}

export let config:{
    startupExecuteFunction?:Record<string,{once:boolean,module:string,functionName:string,arguments?:any[]}>,
    mobileMode?:boolean,
}={}

export let webuiStartupExecuteFunction={
    async add(id:string,functionInfo:{once:boolean,module:string,functionName:string,arguments?:any[]}){
        config=await GetPersistentConfig(__name__)
        config.startupExecuteFunction=config.startupExecuteFunction??{};
        config.startupExecuteFunction[id]=functionInfo;
        await SavePersistentConfig(__name__,config)
    },
    async delete(id:string){
        config=await GetPersistentConfig(__name__)
        config.startupExecuteFunction=config.startupExecuteFunction??{};
        delete config.startupExecuteFunction[id];
        await SavePersistentConfig(__name__,config)
    },
    async get(id:string){
        config=await GetPersistentConfig(__name__);
        return config.startupExecuteFunction?.[id];
    },
    async iter(){
        config=await GetPersistentConfig(__name__);
        config.startupExecuteFunction=config.startupExecuteFunction??{};
        return Object.entries(config.startupExecuteFunction)
    }
}


export async function main(cmd:string){
    if(cmd=='webui'){
        useDeviceWidth();
        config=await GetPersistentConfig(__name__);
        ensureRootWindowContainer();
        if(config.mobileMode==undefined){
            let windowWidth=(await (await rootWindowGroup.waitValid()).reactContainer.waitValid()).offsetWidth;
            config.mobileMode=windowWidth<800;
        }
        if(config.mobileMode){
            let setMobileDefaultFullScreenName=__name__+'.setMobileDefaultFullScreen';
            if(openNewWindowPipeline.arr().find(t1=>t1.name==setMobileDefaultFullScreenName)==undefined){
                openNewWindowPipeline.arr().push({name:setMobileDefaultFullScreenName,handler:async (context)=>{
                    (await context.result!.windowRef.waitValid() as DefaultWorkspaceWindowComponent).setMaximized(true);
                }})
            }
        }
        renderPackagePanel();
        for(let t1 of await webuiStartupExecuteFunction.iter()){
            import(t1[1].module).then(mod=>mod[t1[1].functionName](...(t1[1].arguments??[]))).catch(()=>{});
            if(t1[1].once){
                await webuiStartupExecuteFunction.delete(t1[0]);
            }
        }
    }
}

