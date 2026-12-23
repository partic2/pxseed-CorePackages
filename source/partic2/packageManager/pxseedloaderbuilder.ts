


import {buildTjs} from 'partic2/tjshelper/tjsbuilder'
import { getWWWRoot } from 'partic2/jsutils1/webutils';
import { assert, logger, requirejs, TaskLocalLogHandler } from 'partic2/jsutils1/base';
import { utf8conv,setupAsyncHook } from 'partic2/CodeRunner/jsutils2';

setupAsyncHook();

let __name__=requirejs.getLocalRequireModule(require);

let log=logger.getLogger(__name__);

let pathsep=getWWWRoot().includes('\\')?'\\':'/';

function pathJoin(...parts:string[]){
    let result:string[]=[];
    let leadingSep='';
    for(let part of parts){
        if(part==null||part==='')continue;
        let normalized=part.replace(/[\\\/]+/g,pathsep);
        if(result.length===0&&normalized.startsWith(pathsep))leadingSep=pathsep;
        for(let seg of normalized.split(pathsep)){
            if(seg===''||seg==='.')continue;
            if(seg==='..'){
                if(result.length>0&&result[result.length-1]!=='..'&&!/^[a-zA-Z]:$/.test(result[result.length-1])){
                    result.pop();
                }else if(leadingSep===''){
                    result.push(seg);
                }
            }else{
                result.push(seg);
            }
        }
    }
    return leadingSep+result.join(pathsep);
}

function onlyJsCssBuildInfoFilesFilter(p:string){
    return p.endsWith('.js')||p.endsWith('.pxseed.status.json')||p.endsWith('.css')
}

async function listDir(dir: string){
    let tjsi = await buildTjs();
    let children = new Array<{ path: string, name: string, type: 'dir' | 'file' }>();
    let iter = await tjsi.readDir(dir);
    try {
        for (let ch = await iter.next(); !ch.done; ch = await iter.next()) {
            children.push({ name: ch.value.name, path: pathJoin(dir, ch.value.name), type: ch.value.isDirectory ? 'dir' : 'file' });
        }
    } finally {
        await iter.close();
    }
    return children;
}
    
export async function platformNativePathCopyFilesNewer(dest: string, src: string, ignore?: (path: string) => boolean, maxDepth?: number) {
    let tjsi = await buildTjs();
    if (maxDepth == undefined) { maxDepth = 30; }
    if (maxDepth == 0) { return; }
    let statSrc = await tjsi.stat(src);
    if (statSrc.isFile) {
        if (ignore != undefined && ignore(src)) { return; }
        let needCopy = false;
        try {
            let dfile = await tjsi.stat(dest);
            let sfile2 = statSrc
            if (dfile.mtim.getTime() < sfile2.mtim.getTime()) {
                needCopy = true;
            }
        } catch (e) {
            needCopy = true;
        }
        if (needCopy) {
            try {
                await tjsi.makeDir(pathJoin(dest,'..'), { recursive: true });
                await tjsi.copyFile(src, dest);
            } catch (err) {
                log.warn(err);
            }
        }
    } else if (statSrc.isDirectory) {
        let children = await listDir(src);
        for (let t1 of children) {
            await platformNativePathCopyFilesNewer([dest, t1.name].join(pathsep), [src, t1.name].join(pathsep), ignore, maxDepth - 1);
        }
    }
}

export let platformNativePathJoin=pathJoin;

let corePackOutputs=[
    {path:['www','index.html']},
    {path:['www','noderun.js']},
    {path:['www','pxseedInit.js']},
    {path:['www','require.js']},
    {path:['www','txikirun.js']},
    {path:['www','preact.js']},
    {path:['www','pxseedBuildScript'],filter:onlyJsCssBuildInfoFilesFilter},
    {path:['www','pxseedServer2023'],filter:onlyJsCssBuildInfoFilesFilter},
    {path:['www','pxprpc'],filter:onlyJsCssBuildInfoFilesFilter},
    {path:['www','partic2','CodeRunner'],filter:onlyJsCssBuildInfoFilesFilter},
    {path:['www','partic2','JsNotebook'],filter:(p:string)=>onlyJsCssBuildInfoFilesFilter(p) && !p.startsWith('__temp/') && !p.startsWith('workspace/')},
    {path:['www','partic2','jsutils1'],filter:onlyJsCssBuildInfoFilesFilter},
    {path:['www','partic2','nodehelper'],filter:(p:string)=>onlyJsCssBuildInfoFilesFilter(p) && !p.startsWith('__temp/')},
    {path:['www','partic2','pComponentUi'],filter:onlyJsCssBuildInfoFilesFilter},
    {path:['www','partic2','packageManager'],filter:(p:string)=>onlyJsCssBuildInfoFilesFilter(p) && !p.startsWith('__temp/')&&p!='typescript4tjs.js'},
    {path:['www','partic2','pxprpcBinding'],filter:onlyJsCssBuildInfoFilesFilter},
    {path:['www','partic2','pxprpcClient'],filter:onlyJsCssBuildInfoFilesFilter},
    {path:['www','partic2','pxseedMedia1']},
    {path:['www','partic2','tjshelper'],filter:onlyJsCssBuildInfoFilesFilter}
];


export class PxseedLoaderBuilder{
    git='git';
    cmake='cmake'
    pxseedLoaderSource:string|null=null;
    desktopBuildToolchains:Record<string,{CC:string,CXX:string,APPENDENV?:{PATH?:string[],LD_LIBRARY_PATH?:string[]}}>|null=null;
    cmakeGenerator:'Unix Makefiles'|'MinGW Makefiles'|null=null;
    androidBuild:boolean|null=null;
    AndroidHome:string|null=null;
    AndroidNdk:string|null=null;
    androidBuildSdkVersion:number|null=null;
    tjsi:null|typeof tjs=null;
    depsSourceDirs:string|null=null;
    androidAbi=['arm64-v8a','armeabi-v7a']
    skipDepsCheck=false;
    //Clean the resource directory before build. The redundant files leaved by previous build will be deleted.
    cleanRessourceBeforeBuild=false;
    //Extend library.
    androidNoExtend=false;
    //Enable geckoview on android(enlarge the .apk size).
    androidEnableGeckoView=false;
    debugBuild=false;
    bundlePrebuiltTypescript=true;
    // bundle electron4pxseed into release.
    bundleElectron=false;
    electron4pxseedVersion:string='1.0';
    electron4pxseedDownloadBase:string|null=null;
    extraPxseedBundle:Array<string[]>=[];
    // Package names (e.g. "scope/pkg") to ensure installed and bundle their www output into the release.
    extraBundlePackages:Array<string>=[];
    async ensureTjsi(){
        if(this.tjsi==null)this.tjsi=await buildTjs();
        return this.tjsi;
    }
    async whichExec(name:string){
        let tjsi=await this.ensureTjsi();
        let path1=tjsi.env.PATH;
        let pathsSep=path1.includes(';')?';':':';
        let path1List=path1.split(pathsSep);
        let found:string|null=null;
        for(let t1 of path1List){
            try{
                let t2=t1+pathsep+name;
                await tjsi.stat(t2);
                found=t2;
                break;
            }catch(err){};
            try{
                let t2=t1+pathsep+name+'.exe';
                await tjsi.stat(t2);
                found=t2;
                break;
            }catch(err){};
        }
        return found;
    }
    async runCommand(cmd:string[],cwd?:string){
        log.info('run command:\n '+cmd.join(' ')+'\n in '+(cwd??'.'));
        let tjsi=await this.ensureTjsi();
        let proc=await tjsi.spawn(cmd,{stdout:'inherit',stderr:'inherit',cwd});
        let runstat=await proc.wait();
        log.info('commmand done.')
        assert(runstat.exit_status==0,'process exit with code '+runstat.exit_status);
    }
    async writeFile(path:string,data:Uint8Array){
        let tjsi=await this.ensureTjsi();
        let f=await tjsi.open(path,'w');
        try{
            await f.write(data,0);
        }finally{
            await f.close().catch(()=>{})
        }
    }
    async ensurePxseedLoaderSource(){
        let tjsi=await this.ensureTjsi();
        if(this.pxseedLoaderSource===null){
            if(tjsi.env.PXSEEDLOADER_SOURCE_DIR!=null && tjsi.env.PXSEEDLOADER_SOURCE_DIR!=''){
                this.pxseedLoaderSource=tjsi.env.PXSEEDLOADER_SOURCE_DIR;
            }
        }
        if(this.pxseedLoaderSource===null){
            this.pxseedLoaderSource=[getWWWRoot(),...__name__.split('/'),'data','pxseedloadersource'].join(pathsep);
            log.info(`pxseed loader source not defined, use ${this.pxseedLoaderSource}`)
        }
        try{
            await tjsi.stat(this.pxseedLoaderSource);
        }catch(err){
            log.info('No source found, clone from remote.');
            await tjsi.makeDir(this.pxseedLoaderSource,{recursive:true});
            await this.runCommand([this.git,'clone','--depth=1','https://gitee.com/partic/xplatj2.git',this.pxseedLoaderSource])
        }
    }
    async build(){
        if(this.pxseedLoaderSource==null){
            await this.ensurePxseedLoaderSource();
        }
        let tjsi=await this.ensureTjsi();
        try{
            let configJs=new TextDecoder().decode(await tjsi.readFile(this.pxseedLoaderSource+'/launcher/build_config.txt'));
            new Function('c',configJs)(this);
        }catch(err){};
        await this.initializeEnviron();
        let flags=new Array<string>();
        flags.push(`buildTime=${new Date().getTime()}`);
        flags.push(`androidEnableGeckoView=${this.androidEnableGeckoView}`);
        flags.push(`bundleElectron=${this.bundleElectron}`);
        flags.push(`electron4pxseedVersion=${this.electron4pxseedVersion}`);
        await this.writeFile([this.pxseedLoaderSource,'commonj','src','main','assets','res','pxseedloader-flags.txt'].join(pathsep),utf8conv(flags.join('\n')));
        if(this.androidBuild)await this.buildAndroidRelease();
        await this.buildDesktopRelease();
    }
    protected async detectCmakeGenerator(){
        if(this.tjsi!.system.platform=='linux'){
            this.cmakeGenerator='Unix Makefiles'
        }else if(this.tjsi!.system.platform=='windows'){
            this.cmakeGenerator='MinGW Makefiles';
        }else{
            let make=await this.whichExec('make');
            if(make!==null){
                this.cmakeGenerator='Unix Makefiles'
            }
            if(make==null){
                make=await this.whichExec('mingw32-make');
                if(make!==null){
                    this.cmakeGenerator='MinGW Makefiles'
                }
            }
        }
    }
    async pullDeps(dir:string){
        let tjsi=await this.ensureTjsi();
        try{
            await tjsi.stat([dir,'deps','pull_deps.py'].join(pathsep));
            let pullList=new Array<{name:string,url:string,branch:string}>();
            let pullStats=utf8conv(await tjsi.readFile([dir,'deps','pull_deps.py'].join(pathsep))).match(/pull\(.+\)/g)!.slice(1);
            pullStats.forEach(t1=>new Function('pull',t1)((name:string,url:string,branch:string)=>pullList.push({name,url,branch})));
            for(let t1 of pullList){
                let targetDir=[this.depsSourceDirs,t1.name].join(pathsep);
                let existed=false;
                try{
                    await tjsi.stat(targetDir);
                    existed=true;
                }catch(err){}
                if(existed){
                    await this.runCommand([this.git,'-C',targetDir,'pull','--rebase']);
                }else{
                    await this.runCommand([this.git,'clone',t1.url,'-b',t1.branch,'--depth=1',targetDir]);
                }
                await this.pullDeps(targetDir);
            }
        }catch(err){};
    }
    async initializeEnviron(){
        let tjsi=await this.ensureTjsi();
        if(this.cmakeGenerator==null){
            this.detectCmakeGenerator();
        }
        if(this.depsSourceDirs==null){
            this.depsSourceDirs=tjsi.env.DEPS_SOURCE_DIRS;
        }
        if(this.depsSourceDirs==null || this.depsSourceDirs==''){
            this.depsSourceDirs=[this.pxseedLoaderSource,'deps'].join(pathsep);
        }
        if(this.depsSourceDirs!=tjsi.env.DEPS_SOURCE_DIRS){
            tjsi.env.DEPS_SOURCE_DIRS=this.depsSourceDirs;
        }
        if(this.AndroidHome==null && tjsi.env.ANDROID_HOME!=undefined){
            this.AndroidHome=tjsi.env.ANDROID_HOME;
        }
        if(this.androidBuild===null){
            this.androidBuild=this.AndroidHome!=null;
        }
        if(this.androidBuild && this.AndroidNdk==null){
            let ndksDir=[this.AndroidHome,'ndk'].join(pathsep);
            for(let t1 of await listDir(ndksDir)){
                try{
                    await tjsi.stat([t1.path,'build','cmake','android.toolchain.cmake'].join(pathsep));
                    this.AndroidNdk=t1.path;
                    break;
                }catch(err){};
            }
            assert(this.AndroidNdk!=null,'ANDROID NDK not found.Install it first');
            if(this.androidBuildSdkVersion==null){
                let buildGradle=new TextDecoder().decode(await tjsi.readFile(this.pxseedLoaderSource+'/android-project/build.gradle'));
                let foundMinSdkVersion=buildGradle.match(/minSdkVersion\s*(\d+)/);
                if(foundMinSdkVersion==null){
                    this.androidBuildSdkVersion=21;
                }else{
                    this.androidBuildSdkVersion=Number(foundMinSdkVersion[1]);
                }
            }
        }
        if(this.desktopBuildToolchains==null){
            this.desktopBuildToolchains={};
            if(tjsi.env.CC!=null && tjsi.env.CC!='' && tjsi.env.CXX!=null && tjsi.env.CXX!=''){
                this.desktopBuildToolchains.hostToolchain={CC:tjsi.env.CC,CXX:tjsi.env.CXX}
            }
        }
        if(!this.skipDepsCheck){
            await this.pullDeps(this.pxseedLoaderSource!);
        }
        await this.preparePxseedJsCoreEnviron()
    }
    async preparePxseedJsCoreEnviron(){
        await this.ensureTjsi()
        if(this.cleanRessourceBeforeBuild){
            await this.tjsi!.remove(this.pxseedLoaderSource+'/commonj/src/main/assets/res/pxseed');
            await this.tjsi!.remove(this.pxseedLoaderSource+'/commonj/src/main/assets/res/tjs-initialize');
        }
        try{
            await platformNativePathCopyFilesNewer(this.pxseedLoaderSource+'/commonj/src/main/assets/res/tjs-initialize',this.pxseedLoaderSource+'/deps/txiki.js/src/js')
        }catch(err){}
        let pxseedRoot=pathJoin(getWWWRoot(),'..');
        for(let t1 of corePackOutputs){
            let sourcePath=[pxseedRoot,...t1.path].join(pathsep);
            let destPath=this.pxseedLoaderSource+'/commonj/src/main/assets/res/pxseed/'+t1.path.join(pathsep);
            let filter=t1.filter;
            await platformNativePathCopyFilesNewer(destPath,sourcePath,(path)=>{
                if(filter==undefined)return false;
                let relpath=path.substring(sourcePath.length+1).replace(/\\/g,'/');
                return !filter(relpath);
            })
        }
        if(this.bundlePrebuiltTypescript){
            await this.doBundlePrebuiltTypescript(this.pxseedLoaderSource+'/commonj/src/main/assets/res/pxseed/www');
        }
        for(let t1 of this.extraPxseedBundle){
            let sourcePath=[pxseedRoot,...t1].join(pathsep);
            let destPath=this.pxseedLoaderSource+'/commonj/src/main/assets/res/pxseed/'+t1.join(pathsep);
            await platformNativePathCopyFilesNewer(destPath,sourcePath)
        }
        for(let pkgName of this.extraBundlePackages){
            await this.bundleExtraPackage(pkgName);
        }
    }
    async bundleExtraPackage(pkgName:string){
        let pkgParts=pkgName.split('/').filter(p=>p!=='');
        assert(pkgParts.length>0&&pkgParts.every(p=>p!=='.'&&p!=='..'),'Invalid package name: '+pkgName);
        await this.ensurePxseedPackageInstalled(pkgName);
        let sourcePath=pathJoin(getWWWRoot(),...pkgParts);
        let destPath=pathJoin(this.pxseedLoaderSource!,'commonj','src','main','assets','res','pxseed','www',...pkgParts);
        log.info(`bundle extra package ${pkgName} from ${sourcePath} to ${destPath}`);
        await platformNativePathCopyFilesNewer(destPath,sourcePath);
    }
    async buildAndroidRelease(){
        let tjsi=await this.ensureTjsi();
        await this.writeFile(this.pxseedLoaderSource+'/android-project/build-options.properties',new TextEncoder().encode(`
noExtend=${this.androidNoExtend}
enableGeckoView=${this.androidEnableGeckoView}
`
        ))
        for(let currAbi of this.androidAbi){
            let flags=[this.cmake]
            flags.push(`-DANDROID_NATIVE_API_LEVEL=${this.androidBuildSdkVersion}`)
            flags.push(`-DCMAKE_TOOLCHAIN_FILE=${this.AndroidNdk!.replace(/\\/g,'/')}/build/cmake/android.toolchain.cmake`);
            if(this.debugBuild){
                flags.push('-DCMAKE_BUILD_TYPE=DEBUG');
            }else{
                flags.push('-DCMAKE_BUILD_TYPE=RELEASE');
            }
            flags.push(`-DANDROID_ABI=${currAbi}`)
            flags.push('-G',`${this.cmakeGenerator}`);
            flags.push('-S',this.pxseedLoaderSource+'/launcher');
            let builddir=[this.pxseedLoaderSource,'launcher','build','android',currAbi].join(pathsep);
            flags.push('-B',builddir);
            await this.runCommand(flags);
            await this.runCommand([this.cmake,'--build',builddir]);
            let jniDir=this.pxseedLoaderSource+'/android-project/src/main/jniLibs/'+currAbi;
            await tjsi.makeDir(jniDir,{recursive:true});
            let sodir=this.pxseedLoaderSource+'/launcher/build/android/'+currAbi+'/build-sdl'
            for(let sofile of await listDir(sodir)){
                if(sofile.name.endsWith('.so')){
                    try{
                        await tjsi.copyFile(sofile.path,jniDir+'/'+sofile.name);
                    }catch(err){};
                }
            }
            await tjsi.copyFile(builddir+'/build-pxprpc_rtbridge/libpxprpc_rtbridge.so',jniDir+'/libpxprpc_rtbridge.so');
        }
        if(tjsi.system.platform==='windows'){
            await this.runCommand(['cmd','/c',this.pxseedLoaderSource+'/android-project/gradlew.bat','assembleRelease'],[this.pxseedLoaderSource,'android-project'].join(pathsep));
        }else{
            await this.runCommand([this.pxseedLoaderSource+'/android-project/gradlew','assembleRelease'],[this.pxseedLoaderSource,'android-project'].join(pathsep));
        }
        for(let t1 of this.androidAbi){
            await tjsi.copyFile(this.pxseedLoaderSource+`/android-project/build/outputs/apk/release/pxseedloader-${t1}-release.apk`,this.pxseedLoaderSource+`/launcher/build/pxseedloader-${t1}-release.apk`)
        }
        await tjsi.copyFile(this.pxseedLoaderSource+`/android-project/build/outputs/apk/release/pxseedloader-universal-release.apk`,this.pxseedLoaderSource+`/launcher/build/pxseedloader-universal-release.apk`)
    }
    async readProcessText(reader:any){
        if(reader==null)return '';
        let chunks:Uint8Array[]=[];
        let total=0;
        let buf=new Uint8Array(64*1024);
        while(true){
            let n=await reader.read(buf);
            if(n==null||n<=0)break;
            let chunk=buf.slice(0,n);
            chunks.push(chunk);
            total+=chunk.length;
        }
        let all=new Uint8Array(total);
        let offset=0;
        for(let chunk of chunks){
            all.set(chunk,offset);
            offset+=chunk.length;
        }
        return new TextDecoder().decode(all);
    }
    async runCommandCapture(cmd:string[]){
        let tjsi=await this.ensureTjsi();
        let proc=await tjsi.spawn(cmd,{stdout:'pipe',stderr:'pipe'});
        let [stdout,stderr]=await Promise.all([this.readProcessText(proc.stdout),this.readProcessText(proc.stderr)]);
        let status=await proc.wait();
        return {exitStatus:status.exit_status,stdout,stderr};
    }
    async getTargetTripletFromCC(cc:string){
        try{
            let r=await this.runCommandCapture([cc,'-dumpmachine']);
            let out=r.stdout.trim();
            if(r.exitStatus===0 && out!=''){
                return out;
            }
        }catch(err){}
        try{
            let r=await this.runCommandCapture([cc,'-v']);
            let m=(r.stderr+'\n'+r.stdout).match(/Target:\s*([^\s]+)/i);
            if(m!=null)return m[1];
        }catch(err){}
        return null;
    }
    parseElectronTargetFromTriplet(triplet:string){
        let lower=triplet.toLowerCase();
        let platform:string|null=null;
        let arch:string|null=null;
        if(/mingw|windows|win32|msvc/.test(lower)){
            platform='windows';
        }else if(/linux/.test(lower)){
            platform='linux';
        }
        if(/(^|[-_])(aarch64|arm64)([-_]|$)/.test(lower)){
            arch='arm64';
        }else if(lower.includes('x86_64')||/(^|[-_])(amd64|x64)([-_]|$)/.test(lower)){
            arch='x64';
        }else if(/(^|[-_])(i[3-6]86|x86_32|ia32)([-_]|$)/.test(lower)){
            arch='ia32';
        }else if(/(^|[-_])(x86|mingw32)([-_]|$)/.test(lower)){
            arch='ia32';
        }
        return {platform,arch};
    }
    async guessElectron4PxseedTarget(buildName:string,buildToolchain?:{CC?:string,CXX?:string}){
        let tjsi=await this.ensureTjsi();
        let lower=buildName.toLowerCase();
        let platform:string|null=null;
        let arch:string|null=null;
        if(buildToolchain?.CC!=null && buildToolchain.CC!=''){
            let triplet=await this.getTargetTripletFromCC(buildToolchain.CC);
            if(triplet!=null){
                let parsed=this.parseElectronTargetFromTriplet(triplet);
                platform=parsed.platform;
                arch=parsed.arch;
                log.info(`detect electron4pxseed target from CC ${buildToolchain.CC}: ${triplet} -> ${platform??'?'}-${arch??'?'}`);
            }
        }
        if(platform==null){
            if(lower.includes('mingw')||lower.includes('win')){
                platform='windows';
            }else if(tjsi.system.platform==='windows'){
                platform='windows';
            }else{
                platform='linux';
            }
        }
        if(arch==null){
            if(lower.includes('arm64')||lower.includes('aarch64')){
                arch='arm64';
            }else if(lower.includes('ia32')||lower.includes('x86_32')||lower.includes('win32')||lower.includes('i386')||lower.includes('i686')){
                arch='ia32';
            }else{
                arch='x64';
            }
        }
        return {platform,arch};
    }
    async ensurePxseedPackageInstalled(pkgName:string){
        let registry=await import('partic2/packageManager/registry');
        let config=await registry.getPxseedConfigForPackage(pkgName);
        if(config!=null)return;
        log.info(`${pkgName} package not installed, installing...`);
        let tjsi=await this.ensureTjsi();
        let pkgParts=pkgName.split('/').filter(p=>p!=='');
        let localSource=pathJoin(getWWWRoot(),'..','source',...pkgParts);
        let hasLocalSource=false;
        try{
            await tjsi.stat(pathJoin(localSource,'pxseed.config.json'));
            hasLocalSource=true;
        }catch(err){}
        if(hasLocalSource){
            await registry.installLocalPackage(localSource);
        }else{
            await registry.installPackage(pkgName);
        }
        config=await registry.getPxseedConfigForPackage(pkgName);
        assert(config!=null,`${pkgName} install failed.`);
    }
    async bundleElectron4Pxseed(outdir:string,buildName:string,buildToolchain?:{CC?:string,CXX?:string}){
        let tjsi=await this.ensureTjsi();
        await this.ensurePxseedPackageInstalled('partic2/electron4pxseed');
        let {platform,arch}=await this.guessElectron4PxseedTarget(buildName,buildToolchain);
        let version=this.electron4pxseedVersion;
        let downloadBase=this.electron4pxseedDownloadBase??tjsi.env.PXSEED_ELECTRON4PXSEED_DOWNLOAD_BASE;
        log.info(`fetch electron4pxseed ${version} (${platform}-${arch}) for release ${buildName}`);
        let fetchOpt={
            version,platform:platform as any,arch:arch as any,
            downloadBase:(downloadBase!=null&&downloadBase!='')?downloadBase:undefined,
            onProgress:(progress:{
                phase:'download tool'|'download'|'verify'|'extract',
                asset:string,
                downloadedBytes:number,
                totalBytes:number
            })=>{
                if(progress.phase==='download'||progress.phase==='download tool'){
                    let percent=progress.totalBytes>0?Math.round(progress.downloadedBytes*100/progress.totalBytes):0;
                    if(percent%10===0)log.info(`electron4pxseed ${progress.phase}: ${percent}%`);
                }else{
                    log.info(`electron4pxseed ${progress.phase} ${progress.asset}`);
                }
            }
        };
        let {fetchElectron4Pxseed,bundleElectron4PxseedToWwwRoot}=await import('partic2/electron4pxseed/electron-fetch');
        let install=await fetchElectron4Pxseed(fetchOpt);
        let newWWWRoot=[outdir,'res','pxseed','www'].join(pathsep);
        await bundleElectron4PxseedToWwwRoot(newWWWRoot,[{platform:platform as any,arch:arch as any}]);
        // electron-run runs in Electron's Node environment and needs pxseed noderun's node module resolver.
        let resolverSrc=pathJoin(getWWWRoot(),'..','npmdeps','npmmoduleresolver.js');
        let resolverDest=[outdir,'res','pxseed','npmdeps','npmmoduleresolver.js'].join(pathsep);
        log.info(`copy npmmoduleresolver.js from ${resolverSrc} to ${resolverDest}`);
        await platformNativePathCopyFilesNewer(resolverDest,resolverSrc);
        let destDir=[newWWWRoot,'partic2','electron4pxseed'].join(pathsep);
        log.info(`electron4pxseed bundled to ${destDir}, electron at ${install.dir}`);
    }
    async doBundlePrebuiltTypescript(newWWWRoot:string){
        await this.ensurePxseedPackageInstalled('partic2/prebuiltTypescript5d8');
        await platformNativePathCopyFilesNewer(platformNativePathJoin(newWWWRoot,'partic2','prebuiltTypescript5d8'),platformNativePathJoin(getWWWRoot(),'partic2','prebuiltTypescript5d8'));
    }
    async buildDesktopRelease(){
        let tjsi=await this.ensureTjsi();
        let pathssep=tjsi.system.platform==='windows'?';':':';
        for(let [name,buildToolchain] of Object.entries(this.desktopBuildToolchains!)){
            let savedenv:Record<string,string>={};
            if(buildToolchain.APPENDENV!=undefined){
                savedenv.PATH=tjsi.env.PATH;
                savedenv.LD_LIBRARY_PATH=tjsi.env.LD_LIBRARY_PATH;
                if(buildToolchain.APPENDENV.PATH!=undefined){
                    tjsi.env.PATH=[...buildToolchain.APPENDENV.PATH,tjsi.env.PATH,].join(pathssep);
                }
                if(buildToolchain.APPENDENV.LD_LIBRARY_PATH!=undefined){
                    tjsi.env.LD_LIBRARY_PATH=[...buildToolchain.APPENDENV.LD_LIBRARY_PATH,tjsi.env.PATH,].join(pathssep);
                }
            }
            try{
                let flags=[this.cmake];
                if(this.debugBuild){
                    flags.push('-DCMAKE_BUILD_TYPE=DEBUG');
                }else{
                    flags.push('-DCMAKE_BUILD_TYPE=RELEASE');
                }
                flags.push(`-DCMAKE_C_COMPILER=${buildToolchain.CC.replace(/\\/g,'/')}`);
                flags.push(`-DCMAKE_CXX_COMPILER=${buildToolchain.CXX.replace(/\\/g,'/')}`);
                flags.push('-S',this.pxseedLoaderSource+'/launcher')
                flags.push('-G',`${this.cmakeGenerator}`)
                let builddir=[this.pxseedLoaderSource,'launcher','build',name].join(pathsep);
                flags.push('-B',builddir);
                await this.runCommand(flags);
                await this.runCommand([this.cmake,'--build',builddir]);
                let outdir=this.pxseedLoaderSource+'/launcher/build/'+name+'_release'
                await tjsi.makeDir(outdir,{recursive:true});
                let copyFiles=['launcher','launcher.exe','build-sdl/SDL3.dll','build-sdl/libSDL3.so',
                   'build-pxprpc_rtbridge/libpxprpc_rtbridge.dll','build-pxprpc_rtbridge/libpxprpc_rtbridge.so']
                for(let t1 of copyFiles){
                    let filename=t1.split(/[\\\/]/g).at(-1);
                    try{
                        await tjsi.copyFile(builddir+'/'+t1,outdir+'/'+filename);
                    }catch(err){};
                }
                if(this.cleanRessourceBeforeBuild){
                    await tjsi.remove(outdir+'/res').catch(()=>{});
                }
                await platformNativePathCopyFilesNewer(outdir,this.pxseedLoaderSource+'/commonj/src/main/assets')
                if(this.bundleElectron){
                    await this.bundleElectron4Pxseed(outdir,name,buildToolchain);
                }
            }catch(err:any){
                log.error(`build failed for target ${name} message:${err.message} stack:${err.stack}`);
            }finally{
                if(buildToolchain.APPENDENV!=undefined){
                    tjsi.env.PATH=savedenv.PATH;
                    tjsi.env.LD_LIBRARY_PATH=savedenv.LD_LIBRARY_PATH;
                }
            }
        }
    }
}

export async function defaultBuild(configFile?:string){
    log.info('prepare default build.');
    try{
        let buildConfig=new PxseedLoaderBuilder();
        let tjsi=await buildTjs();
        let configJs='';
        if(configFile!=undefined){
            configJs=new TextDecoder().decode(await tjsi.readFile(configFile));
        }else{}
        if(configJs!='')new Function('c',configJs)(buildConfig);
        await buildConfig.ensurePxseedLoaderSource();
        await buildConfig.build()
    }catch(err:any){
        log.error(err.message+'\n'+err.stack);
    }
}
