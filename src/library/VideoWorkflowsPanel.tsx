import { useEffect, useState } from 'react';
import { VIDEO_STYLE_GROUPS, VIDEO_STYLES, getVideoStyleGroup } from './videoStyleCatalog';

type WorkflowConnection = { label: string; route: string; key: string; kind: 'image'|'voice'|'music' };
type ReadinessItem = { label: string; ready: boolean; required: boolean; detail: string; route?: string };
const connectionsByPipeline: Record<string, WorkflowConnection[]> = {
 'animated-explainer': [{label:'Ảnh minh họa · Bao Studio API',route:'image/bao-wan2gp',key:'BAOWAN2GP_API_KEY',kind:'image'},{label:'Giọng đọc · VieNeu',route:'voice/vieneu',key:'VIENEU_TTS_API_KEY',kind:'voice'},{label:'Nhạc nền · Bao Studio API',route:'music/bao-wan2gp',key:'BAOWAN2GP_API_KEY',kind:'music'}],
 'animated-explainer-test': [{label:'Ảnh minh họa · Bao Studio API',route:'image/bao-wan2gp',key:'BAOWAN2GP_API_KEY',kind:'image'},{label:'Giọng đọc · VieNeu',route:'voice/vieneu',key:'VIENEU_TTS_API_KEY',kind:'voice'},{label:'Nhạc nền · Bao Studio API',route:'music/bao-wan2gp',key:'BAOWAN2GP_API_KEY',kind:'music'}],
 'animation': [{label:'Ảnh minh họa · Bao Studio API',route:'image/bao-wan2gp',key:'BAOWAN2GP_API_KEY',kind:'image'},{label:'Giọng đọc · VieNeu',route:'voice/vieneu',key:'VIENEU_TTS_API_KEY',kind:'voice'},{label:'Nhạc nền · Bao Studio API',route:'music/bao-wan2gp',key:'BAOWAN2GP_API_KEY',kind:'music'}],
 'avatar-spokesperson': [{label:'Giọng đọc · VieNeu',route:'voice/vieneu',key:'VIENEU_TTS_API_KEY',kind:'voice'}],
 'cartoon-3d-short': [{label:'Ảnh minh họa · Bao Studio API',route:'image/bao-wan2gp',key:'BAOWAN2GP_API_KEY',kind:'image'},{label:'Giọng đọc · VieNeu',route:'voice/vieneu',key:'VIENEU_TTS_API_KEY',kind:'voice'},{label:'Nhạc nền · Bao Studio API',route:'music/bao-wan2gp',key:'BAOWAN2GP_API_KEY',kind:'music'}],
 'character-animation': [{label:'Ảnh minh họa · Bao Studio API',route:'image/bao-wan2gp',key:'BAOWAN2GP_API_KEY',kind:'image'},{label:'Giọng đọc · VieNeu',route:'voice/vieneu',key:'VIENEU_TTS_API_KEY',kind:'voice'}],
 'cinematic': [{label:'Ảnh minh họa · Bao Studio API',route:'image/bao-wan2gp',key:'BAOWAN2GP_API_KEY',kind:'image'},{label:'Giọng đọc · VieNeu',route:'voice/vieneu',key:'VIENEU_TTS_API_KEY',kind:'voice'},{label:'Nhạc nền · Bao Studio API',route:'music/bao-wan2gp',key:'BAOWAN2GP_API_KEY',kind:'music'}],
 'clip-factory': [{label:'Nhạc nền · Bao Studio API',route:'music/bao-wan2gp',key:'BAOWAN2GP_API_KEY',kind:'music'}],
 'documentary-montage': [{label:'Giọng đọc · VieNeu',route:'voice/vieneu',key:'VIENEU_TTS_API_KEY',kind:'voice'},{label:'Nhạc nền · Bao Studio API',route:'music/bao-wan2gp',key:'BAOWAN2GP_API_KEY',kind:'music'}],
 'hybrid': [{label:'Ảnh minh họa · Bao Studio API',route:'image/bao-wan2gp',key:'BAOWAN2GP_API_KEY',kind:'image'},{label:'Giọng đọc · VieNeu',route:'voice/vieneu',key:'VIENEU_TTS_API_KEY',kind:'voice'},{label:'Nhạc nền · Bao Studio API',route:'music/bao-wan2gp',key:'BAOWAN2GP_API_KEY',kind:'music'}],
 'localization-dub': [{label:'Giọng đọc / lồng tiếng · VieNeu',route:'voice/vieneu',key:'VIENEU_TTS_API_KEY',kind:'voice'}],
 'podcast-repurpose': [{label:'Giọng đọc · VieNeu',route:'voice/vieneu',key:'VIENEU_TTS_API_KEY',kind:'voice'},{label:'Nhạc nền · Bao Studio API',route:'music/bao-wan2gp',key:'BAOWAN2GP_API_KEY',kind:'music'}],
 'screen-demo': [{label:'Giọng đọc · VieNeu',route:'voice/vieneu',key:'VIENEU_TTS_API_KEY',kind:'voice'},{label:'Nhạc nền · Bao Studio API',route:'music/bao-wan2gp',key:'BAOWAN2GP_API_KEY',kind:'music'}],
 'talking-head': [{label:'Giọng đọc · VieNeu',route:'voice/vieneu',key:'VIENEU_TTS_API_KEY',kind:'voice'}],
 'topic-broll': [{label:'Ảnh minh họa · Bao Studio API',route:'image/bao-wan2gp',key:'BAOWAN2GP_API_KEY',kind:'image'},{label:'Giọng đọc · VieNeu',route:'voice/vieneu',key:'VIENEU_TTS_API_KEY',kind:'voice'},{label:'Nhạc nền · Bao Studio API',route:'music/bao-wan2gp',key:'BAOWAN2GP_API_KEY',kind:'music'}],
};
const API='https://montage.baobaooo.com';
const pipelines=[
['animated-explainer','Animated Explainer','clean-professional,flat-motion-graphics,minimalist-diagram'],
['animated-explainer-test','Animated Explainer (Test Lite)','clean-professional,minimalist,bold-dynamic,hand-drawn'],
['animation','Animation','flat-motion-graphics,anime-ghibli,clean-professional,minimalist-diagram'],
['avatar-spokesperson','Avatar Spokesperson','clean-professional,flat-motion-graphics'],
['cartoon-3d-short','Cartoon 3D Short','anime-ghibli,flat-motion-graphics,premium-minimalist'],
['character-animation','Character Animation','flat-motion-graphics,clean-professional,minimalist-diagram'],
['cinematic','Cinematic','flat-motion-graphics,clean-professional,minimalist-diagram'],
['clip-factory','Clip Factory','clean-professional,flat-motion-graphics'],
['documentary-montage','Documentary Montage','footage-led-documentary'],
['hybrid','Hybrid','clean-professional,flat-motion-graphics,minimalist-diagram'],
['localization-dub','Localization & Dub','clean-professional,flat-motion-graphics'],
['podcast-repurpose','Podcast Repurpose','clean-professional,flat-motion-graphics'],
['screen-demo','Screen Demo','minimalist-diagram,clean-professional'],
['talking-head','Talking Head','clean-professional'],
['topic-broll','Topic B-roll','flat-motion-graphics,clean-professional,premium-minimalist']];
const inputs:Record<string,string>={'animated-explainer':'Ý tưởng hoặc nội dung cần giải thích','animated-explainer-test':'Chủ đề video (ví dụ: 5 cách tán gái)','animation':'Ý tưởng và mô tả chuyển động','avatar-spokesperson':'Thông điệp/lời thoại; ảnh hoặc video avatar nếu có','cartoon-3d-short':'Ý tưởng, nhân vật, bối cảnh và hướng hình ảnh','character-animation':'Nhân vật và nội dung cần giải thích','cinematic':'Ý tưởng hoặc cốt truyện','clip-factory':'Video nguồn cần cắt','documentary-montage':'Chủ đề và tư liệu video/ảnh','hybrid':'Ý tưởng hoặc footage nguồn','localization-dub':'Video nguồn và ngôn ngữ đích','podcast-repurpose':'Podcast/video hoặc transcript','screen-demo':'Video màn hình hoặc danh sách thao tác','talking-head':'Video người nói','topic-broll':'Lời dẫn hoặc chủ đề'};
const styleNames:Record<string,string>={'anime-ghibli':'Anime Ghibli','clean-professional':'Clean Professional','flat-motion-graphics':'Flat Motion Graphics','footage-led-documentary':'Footage-led Documentary','minimalist-diagram':'Minimalist Diagram','premium-minimalist':'Premium Minimalist','bold-dynamic':'Bold Dynamic','hand-drawn':'Hand Drawn'};
export function VideoWorkflowsPanel({token,activeModel,projectId}:{token:string;activeModel:{provider:string;model:string;backend:string}|null;projectId:string}){
 const [view,setView]=useState<'style'|'pipeline'>('style');
 const [pid,setPid]=useState(pipelines[0][0]),[style,setStyle]=useState('clean-professional'),[visualStyleId,setVisualStyleId]=useState<string>(''),[styleCategory,setStyleCategory]=useState<string>("original-99");
 const [prompt,setPrompt]=useState(''),[saved,setSaved]=useState(false),[settingsKeys,setSettingsKeys]=useState<Record<string,boolean>>({});
 const [duration,setDuration]=useState(30),[ratio,setRatio]=useState('16:9'),[language,setLanguage]=useState('vi'),[voice,setVoice]=useState('vieneu'),[subtitles,setSubtitles]=useState(true),[musicOptOut,setMusicOptOut]=useState(false),[tone,setTone]=useState('elegiac'),[files,setFiles]=useState<any[]>([]),[status,setStatus]=useState(''),[busy,setBusy]=useState(false),[job,setJob]=useState<any>(null),[planned,setPlanned]=useState<any>(null),[outputUrl,setOutputUrl]=useState('');
 const [processingMode,setProcessingMode]=useState('vps'),[maxTokens,setMaxTokens]=useState(2048);
 const selected=pipelines.find(p=>p[0]===pid)||pipelines[0], compatible=selected[2].split(','), filteredVisualStyles=VIDEO_STYLES.filter(item=>getVideoStyleGroup(item)===styleCategory), selectedVisualStyle=VIDEO_STYLES.find(item=>item.id===visualStyleId), connections=(connectionsByPipeline[pid]||[]).filter(item=>!(item.route.startsWith('voice/')&&voice==='none')&&!(item.route.startsWith('music/')&&musicOptOut)),agentKeyConfigured=!!settingsKeys.LLM_OPENROUTER_API_KEY;
 const isOpenRouterModel=activeModel?.backend==='api'&&activeModel.provider==='openrouter';
 let savedIdea='';try{const idea=JSON.parse(localStorage.getItem('bao.openmontage.idea')||'null');if(idea?.pipeline===pid&&idea?.style===style&&Date.now()-Number(idea.createdAt||0)<60*60*1000)savedIdea=String(idea.text||'').trim()}catch{}
 const sourceRequired=['talking-head','clip-factory','localization-dub','screen-demo','podcast-repurpose'].includes(pid);
 const promptRequired=!['talking-head','clip-factory'].includes(pid);
 const readiness:ReadinessItem[]=[
  ...(promptRequired?[{label:'Ý tưởng / prompt',ready:!!(prompt.trim()||savedIdea),required:true,detail:prompt.trim()||savedIdea?'Đã có nội dung':'Nhập prompt hoặc gửi ý tưởng trong chat'}]:[]),
  ...(sourceRequired?[{label:'Tư liệu nguồn',ready:files.length>0,required:true,detail:files.length?`${files.length} tệp đã tải lên`:'Tải video, audio hoặc transcript lên'}]:[]),
  {label:'Model agent · OpenRouter',ready:isOpenRouterModel,required:true,detail:isOpenRouterModel?activeModel!.model:'Chọn model OpenRouter ở thanh chat'},
  {label:'Kết nối OpenRouter với Backlot',ready:saved,required:true,detail:saved?'Đã kết nối':agentKeyConfigured?'Key đã lưu, cần kết nối':'Chưa cấu hình key',route:'llm/openrouter'},
  ...connections.map(item=>{
   const configured = settingsKeys[item.key] === true;
   const selectedForApi = processingMode === 'api' && (item.kind !== 'voice' || voice === 'vieneu');
   const required = selectedForApi;
   const runtimeChoice = item.kind === 'voice' && voice === 'vieneu' && processingMode === 'vps';
   return {label:item.label,ready:configured||runtimeChoice,required,detail:configured?'Key đã lưu, sẽ đính kèm job':runtimeChoice?'Đang chọn runtime VieNeu VPS; API key không bắt buộc':required?'Thiếu API key cho chế độ API':'Không bắt buộc ở chế độ VPS/local',route:item.route};
  }),
 ];
 useEffect(()=>{if(!token)return;fetch(API+'/api/agent/provider-key?provider=openrouter',{headers:{Authorization:'Bearer '+token}}).then(r=>r.json()).then(d=>setSaved(!!d.saved)).catch(()=>{})},[token]);
 useEffect(()=>{let live=true;fetch('/api/keys').then(r=>r.json()).then(d=>{if(!live)return;const keys=Object.fromEntries(Object.entries(d.keys||{}).map(([k,v]:[string,any])=>[k,!!v?.configured]));setSettingsKeys(keys)}).catch(()=>{});return()=>{live=false}},[]);
 useEffect(()=>{const receive=(e:Event)=>{const text=(e as CustomEvent).detail?.text;if(typeof text==='string'&&text.trim())setPrompt(text.trim())};window.addEventListener('bao-openmontage-chat-idea',receive);return()=>window.removeEventListener('bao-openmontage-chat-idea',receive)},[]);
 useEffect(()=>{const sync=()=>{try{const savedStyle=JSON.parse(localStorage.getItem(`bao.video-style.selection:${projectId}`)||'null');setVisualStyleId(VIDEO_STYLES.some(item=>item.id===savedStyle?.visualStyleId)?savedStyle.visualStyleId:'');setStyleCategory(VIDEO_STYLE_GROUPS.some(group=>group.id===savedStyle?.styleCategory)?savedStyle.styleCategory:"original-99")}catch{setVisualStyleId('')}};window.addEventListener('bao-video-style-changed',sync);return()=>window.removeEventListener('bao-video-style-changed',sync)},[projectId]);
 useEffect(()=>{
  try{
   const savedStyle=JSON.parse(localStorage.getItem(`bao.video-style.selection:${projectId}`)||'null');
   const savedPipeline=JSON.parse(localStorage.getItem(`bao.openmontage.selection:${projectId}`)||'null');
   setVisualStyleId(VIDEO_STYLES.some(item=>item.id===savedStyle?.visualStyleId)?savedStyle.visualStyleId:'');
   setStyleCategory(VIDEO_STYLE_GROUPS.some(group=>group.id===savedStyle?.styleCategory)?savedStyle.styleCategory:"original-99");
   setPid(pipelines[0][0]);setStyle(pipelines[0][2].split(',')[0]);
   if(typeof savedPipeline?.pipeline==='string'&&pipelines.some(item=>item[0]===savedPipeline.pipeline)){
    setPid(savedPipeline.pipeline);setStyle(typeof savedPipeline.style==='string'?savedPipeline.style:pipelines.find(item=>item[0]===savedPipeline.pipeline)![2].split(',')[0]);
   }
   setView('style');
  }catch{setVisualStyleId('');setView('style')}
 },[projectId]);
 useEffect(()=>{
  localStorage.setItem(`bao.video-style.selection:${projectId}`,JSON.stringify({visualStyleId,styleCategory}));
  window.dispatchEvent(new Event('bao-video-style-changed'));
  localStorage.setItem(`bao.openmontage.selection:${projectId}`,JSON.stringify({mode:view,pipeline:pid,style}));
 },[projectId,view,pid,style,visualStyleId,styleCategory]);
 useEffect(()=>{if(!token||!job?.id||['completed','failed','cancelled'].includes(job.status))return;const t=setInterval(()=>fetch(API+'/api/jobs/'+job.id,{headers:{Authorization:'Bearer '+token}}).then(r=>r.json()).then(d=>setJob({...d,id:d.id||job.id})).catch(()=>{}),5000);return()=>clearInterval(t)},[token,job?.id,job?.status]);
 const auth=()=>({Authorization:'Bearer '+token});
 const connectAgentKey=async()=>{if(!agentKeyConfigured){window.dispatchEvent(new CustomEvent('openchatcut:open-settings',{detail:{route:'llm/openrouter'}}));return}if(saved){window.dispatchEvent(new CustomEvent('openchatcut:open-settings',{detail:{route:'llm/openrouter'}}));return}setBusy(true);setStatus('Đang kết nối OpenRouter từ Settings vào tài khoản OpenMontage…');try{const r=await fetch('/api/openmontage/provider-key-sync',{method:'POST',headers:{'X-Bao-Studio-Session':token}});const d=await r.json();if(!r.ok)throw Error(d.error==='bao_session_required'?'Mở Edit từ phiên Bao Studio đang đăng nhập.':'Không đồng bộ được OpenRouter vào tài khoản OpenMontage.');setSaved(true);setStatus('Đã kết nối OpenRouter cho tài khoản OpenMontage. Key vẫn được giữ kín trong Settings và Backlot.')}catch(e){setStatus(String(e))}finally{setBusy(false)}};
 const upload=async(list:FileList|null)=>{if(!list?.length)return;setBusy(true);try{const form=new FormData();Array.from(list).forEach(f=>form.append('files',f,f.name));const r=await fetch(API+'/api/upload',{method:'POST',headers:auth(),body:form}),d=await r.json();if(!r.ok)throw Error(d.detail||'Upload failed');setFiles(v=>[...v,...d.files.map((x:any)=>({...x,role:'footage'}))]);setStatus('Đã tải tư liệu lên Backlot.')}catch(e){setStatus(String(e))}finally{setBusy(false)}};
 const start=async()=>{
  let chatIdea=prompt.trim();
  if(!chatIdea){try{const savedIdea=JSON.parse(localStorage.getItem('bao.openmontage.idea')||'null');if(savedIdea?.pipeline===pid&&savedIdea?.style===style&&typeof savedIdea?.text==='string'&&Date.now()-Number(savedIdea.createdAt||0)<60*60*1000)chatIdea=savedIdea.text.trim()}catch{}}
  if(!token||!chatIdea||!activeModel||activeModel.backend!=='api'||activeModel.provider!=='openrouter'||!saved||(sourceRequired&&!files.length)){setStatus(!token?'Mở Edit từ Bao Studio đã đăng nhập.':!chatIdea?'Gửi ý tưởng trong chat sau khi chọn pipeline/style.':!activeModel||activeModel.provider!=='openrouter'?'Chọn model OpenRouter ở thanh chat.':!saved?'Kết nối OpenRouter trong Settings trước.':sourceRequired&&!files.length?'Tải tư liệu nguồn của pipeline lên trước.':'');return}
  setBusy(true);try{
   const jobMediaKeys:Record<string,string>={};
   for(const item of connections){if(settingsKeys[item.key]===true)jobMediaKeys[item.key]='server-managed';}
   const providerRules:string[]=[];
   if(jobMediaKeys.BAOWAN2GP_API_KEY&&connections.some(item=>item.kind==='image'))providerRules.push('Khi stage manifest cần tạo ảnh, dùng trực tiếp tool bao_wan2gp_image (Bao-only); không đổi provider.');
   if(jobMediaKeys.BAOWAN2GP_API_KEY&&!musicOptOut&&connections.some(item=>item.kind==='music'))providerRules.push('Nhạc nền chỉ đến từ file khách tải lên với vai trò music; không gọi provider nhạc bên thứ ba.');
   if(jobMediaKeys.VIENEU_TTS_API_KEY&&voice==='vieneu')providerRules.push('Dùng VieNeu tool vieneu_tts cho narration khi pipeline yêu cầu; không tự đổi nhà cung cấp.');
   const styleInstruction=selectedVisualStyle?.name?`\n\n${selectedVisualStyle.name}`:'';
   const styledIdea=chatIdea+styleInstruction;
   const providerPrompt=providerRules.length?styledIdea+'\n\nProvider đã kết nối (chỉ dùng khi manifest cần):\n- '+providerRules.join('\n- '):styledIdea;
   const draft:any={prompt:providerPrompt,pipeline:pid,provider:'openrouter',processing_mode:processingMode,media_keys:jobMediaKeys,media_key_names:Object.keys(jobMediaKeys),agent_key_present:true,options:{editor_project_id:projectId,visual_style:style,openrouter_model:activeModel.model,duration_seconds:duration,aspect_ratio:ratio,resolution:'1080p',max_output_tokens:maxTokens,workflow_mode:'ai_all',stage_modes:{},stage_inputs:{},voice,language,subtitles,music_opt_out:musicOptOut,documentary_tone:tone,files}};
   const r=await fetch(API+'/api/estimate',{method:'POST',headers:{...auth(),'Content-Type':'application/json'},body:JSON.stringify(draft)}),d=await r.json();if(!r.ok)throw Error(d.detail||'Estimate failed');
   setPlanned({confirmation_id:d.confirmation_id,draft,plan:d.plan,estimate:d.estimate});
   setStatus('Kế hoạch đã được kiểm tra theo manifest. Xem chặng và lưu ý chi phí bên dưới rồi xác nhận tạo job.');
  }catch(e){setStatus(String(e))}finally{setBusy(false)}
 };
 const confirmAndCreate=async()=>{
  if(!planned)return;setBusy(true);try{
   let r=await fetch(API+'/api/estimate/confirm',{method:'POST',headers:{...auth(),'Content-Type':'application/json'},body:JSON.stringify({confirmation_id:planned.confirmation_id})}),d=await r.json();if(!r.ok)throw Error(d.detail||'Confirm failed');
   r=await fetch(API+'/api/create',{method:'POST',headers:{...auth(),'Content-Type':'application/json'},body:JSON.stringify({...planned.draft,confirmation_id:planned.confirmation_id,})});d=await r.json();if(!r.ok)throw Error(d.detail||'Create failed');
   setJob({id:d.job_id,status:d.status||'queued',stage:'queued',progress:0,message:'Đã gửi vào runtime OpenMontage.'});localStorage.removeItem('bao.openmontage.idea');setPlanned(null);setStatus('Job đã vào hàng đợi OpenMontage. Đang theo dõi trạng thái thật.');
  }catch(e){setStatus(String(e))}finally{setBusy(false)}
 };
 useEffect(()=>{if(!token||job?.status!=='completed'||!job?.id)return;let objectUrl='';const controller=new AbortController();fetch(API+'/api/jobs/'+encodeURIComponent(job.id)+'/output',{headers:auth(),signal:controller.signal}).then(async r=>{if(!r.ok)throw Error('MP4 chưa sẵn sàng');objectUrl=URL.createObjectURL(await r.blob());setOutputUrl(objectUrl)}).catch(()=>{});return()=>{controller.abort();if(objectUrl)URL.revokeObjectURL(objectUrl);setOutputUrl('')};},[token,job?.id,job?.status]);
 if(view==='style')return <div style={{padding:12,overflowY:'auto',display:'grid',alignContent:'start',gap:12,color:'#dbeafe',fontSize:13}}>
  <b>Video Styles · 5 nhóm · 226 phong cách</b>
  <span>Chọn hướng hình ảnh riêng cho project này. Sau đó dùng khung chat để cùng chốt ý tưởng/kịch bản; khi đã thống nhất, yêu cầu AI chỉnh trực tiếp timeline. Chọn style không tự chạy pipeline hay render.</span>
  <label>Nhóm theo repo<select aria-label="Nhóm Video Style theo repo" value={styleCategory} onChange={e=>{const category=e.target.value;setStyleCategory(category);const first=VIDEO_STYLES.find(item=>getVideoStyleGroup(item)===category);if(first)setVisualStyleId(first.id)}} style={{display:'block',width:'100%',padding:8}}>{VIDEO_STYLE_GROUPS.map(group=><option key={group.id} value={group.id}>{group.label} · {group.repo} · {group.count} phong cách</option>)}</select></label>
  <label>Phong cách hình ảnh<select aria-label="Chọn Video Style" value={visualStyleId} onChange={e=>setVisualStyleId(e.target.value)} style={{display:'block',width:'100%',padding:8}}><option value="">Chưa chọn</option>{filteredVisualStyles.map(item=><option key={item.id} value={item.id}>{item.name}</option>)}</select></label>
  {selectedVisualStyle&&<section style={{display:'grid',gap:7,padding:10,border:'1px solid #334155',borderRadius:8}}><strong>{selectedVisualStyle.name}</strong><span>{selectedVisualStyle.look}</span>{"sourcePreviewUrl" in selectedVisualStyle&&selectedVisualStyle.sourcePreviewUrl&&(selectedVisualStyle.sourcePreviewUrl.endsWith(".mp4")?<video src={selectedVisualStyle.sourcePreviewUrl} controls muted playsInline preload="metadata" style={{width:"100%",maxHeight:220,background:"#000"}}/>:<img src={selectedVisualStyle.sourcePreviewUrl} alt={selectedVisualStyle.name} loading="lazy" style={{width:"100%",maxHeight:220,objectFit:"contain"}}/>)}{"sourceDocUrl" in selectedVisualStyle&&selectedVisualStyle.sourceDocUrl&&<a href={selectedVisualStyle.sourceDocUrl} target="_blank" rel="noreferrer">Mở quy tắc và mã nguồn gốc</a>}<small>Đang áp dụng cho project này. Mở Chat để bàn nội dung; việc sửa timeline chỉ diễn ra khi bạn yêu cầu.</small><button type="button" onClick={()=>setVisualStyleId('')}>Bỏ chọn style</button></section>}
  <button type="button" onClick={()=>setView('pipeline')}>Mở quy trình OpenMontage (tùy chọn)</button>
 </div>;
 return <div style={{padding:12,overflowY:'auto',display:'grid',gap:9,color:'#dbeafe',fontSize:12}}>
  <button type="button" onClick={()=>setView('style')}></button>
  <b>OpenMontage · 14 pipeline thật</b><span>Manifest, director skills, tool registry và checkpoint chạy trên Backlot. Job có thể chờ duyệt theo quy trình.</span>
  {!token&&<span>Đang chờ phiên Bao Studio đã đăng nhập…</span>}
  <label>Pipeline<select value={pid} onChange={e=>{const v=e.target.value;setPid(v);setStyle(pipelines.find(p=>p[0]===v)![2].split(',')[0])}} style={{display:'block',width:'100%',padding:8}}>{pipelines.map(p=><option value={p[0]} key={p[0]}>{p[1]}</option>)}</select></label>
  <span>Manifest: <b>{selected[1]}</b> · đầu vào nên có: {inputs[pid]}</span>
  <label>Style/playbook<select value={style} onChange={e=>setStyle(e.target.value)} style={{display:'block',width:'100%',padding:8}}>{compatible.map(s=><option key={s} value={s}>{styleNames[s]||s}</option>)}</select></label>
  <span>Ý tưởng lấy từ tin nhắn bạn gửi trong khung chat sau khi chọn pipeline/style.</span>

  {/* Prompt input - điều kiện theo pipeline */}
  {(!['talking-head','clip-factory'].includes(pid)) && (
    <label style={{display:'block',marginTop:8}}><span style={{color:'#ef4444'}}>*</span> Mô tả video (Prompt) <span style={{color:'#ef4444',fontWeight:'bold'}}>(Bắt buộc)</span>
      <textarea
        value={prompt}
        onChange={e=>setPrompt(e.target.value)}
        placeholder="Nhập ý tưởng, chủ đề, nội dung video cần tạo..."
        rows={4}
        style={{display:'block',width:'100%',padding:8,fontFamily:'inherit'}}
        required
      />
    </label>
  )}

  {(['talking-head','clip-factory'].includes(pid)) && (
    <label style={{display:'block',marginTop:8}}><span style={{color:'#fbbf24'}}>~</span> Ghi chú thêm (tùy chọn)
      <textarea
        value={prompt}
        onChange={e=>setPrompt(e.target.value)}
        placeholder="Platform, duration target, style notes... (chủ đề lấy từ footage)"
        rows={2}
        style={{display:'block',width:'100%',padding:8,fontFamily:'inherit'}}
      />
    </label>
  )}

  <div style={{display:'flex',gap:8,marginTop:8}}><label>Thời lượng (giây)<input type="number" min={1} max={3600} value={duration} onChange={e=>setDuration(+e.target.value||1)}/></label><label>Tỷ lệ<select value={ratio} onChange={e=>setRatio(e.target.value)}>{['16:9','9:16','1:1'].map(x=><option key={x}>{x}</option>)}</select></label></div>
  <div style={{display:'flex',gap:8,flexWrap:'wrap',marginTop:8}}>
    <label>Ngôn ngữ<select value={language} onChange={e=>setLanguage(e.target.value)}><option value="vi">Tiếng Việt</option><option value="en">English</option></select></label>
    {!['talking-head','clip-factory'].includes(pid) && <label>Giọng đọc<select value={voice} onChange={e=>setVoice(e.target.value)}><option value="vieneu">VieNeu (runtime VPS)</option><option value="none">Không narration</option></select></label>}
    {pid==='documentary-montage'&&<label>Tone tài liệu<select value={tone} onChange={e=>setTone(e.target.value)}>{['elegiac','urgent','reverent','wry','dreamlike'].map(x=><option key={x}>{x}</option>)}</select></label>}
    <label>Chế độ xử lý<select value={processingMode} onChange={e=>setProcessingMode(e.target.value)}><option value="vps">VPS (local, miễn phí)</option><option value="api">API Media (cần key Bao Studio API/VieNeu)</option></select></label>
  </div>
  <div style={{display:'flex',gap:8,flexWrap:'wrap',marginTop:8}}>
    <label>Max tokens<input type="number" min={256} max={4096} step={256} value={maxTokens} onChange={e=>setMaxTokens(+e.target.value||2048)}/></label>
    {!['talking-head','clip-factory'].includes(pid) && <> <label><input type="checkbox" checked={subtitles} onChange={e=>setSubtitles(e.target.checked)}/> Phụ đề</label> <label><input type="checkbox" checked={musicOptOut} onChange={e=>setMusicOptOut(e.target.checked)}/> Tắt nhạc nền</label> </>}
  </div>
  {pid==='documentary-montage'&&<label style={{marginTop:8}}>Tone tài liệu<select value={tone} onChange={e=>setTone(e.target.value)}>{['elegiac','urgent','reverent','wry','dreamlike'].map(x=><option key={x}>{x}</option>)}</select></label>}
  <section aria-label="Kiểm tra cấu hình pipeline" style={{padding:10,border:'1px solid #475569',borderRadius:8,display:'grid',gap:8}}>
   <b>Cần chuẩn bị cho pipeline · {selected[1]} / {styleNames[style]||style}</b>
   <span>✅ Đã có · ❌ Còn thiếu. Mục ghi “Bắt buộc” cần hoàn tất trước khi lập kế hoạch; mục “Tùy chọn” chỉ cần nếu muốn dùng provider đó. Key media chỉ được gửi cùng job và không bị kiểm tra bằng cách gọi API tạo thử.</span>
   {readiness.map((item,index)=><div key={`${item.label}-${index}`} style={{display:'grid',gridTemplateColumns:'minmax(0,1fr) auto',alignItems:'center',gap:8,padding:'6px 0',borderTop:'1px solid #334155'}}>
    <span><b style={{color:item.ready?'#34d399':item.required?'#f87171':'#94a3b8'}}>{item.ready?'✅':'❌'}</b> {item.label} · <strong style={{color:item.required?'#f87171':'#94a3b8'}}>{item.required?'Bắt buộc':'Tùy chọn'}</strong><br/><small style={{color:item.ready?'#34d399':item.required?'#fca5a5':'#94a3b8'}}>{item.detail}</small></span>
    {item.route&&(!item.ready||!item.required)&&<button type="button" disabled={busy} style={{minHeight:40}} onClick={()=>item.label==='Kết nối OpenRouter với Backlot'?void connectAgentKey():window.dispatchEvent(new CustomEvent('openchatcut:open-settings',{detail:{route:item.route}}))}>Mở Settings</button>}
    {item.required&&item.ready&&item.route&&<span style={{color:'#34d399'}}>Sẵn sàng</span>}
   </div>)}
   {processingMode==='api'&&<small style={{color:'#fbbf24'}}>Chế độ API có thể phát sinh phí từ nhà cung cấp. VPS/local không cần key API media nhưng tùy pipeline có thể cần runtime hoặc công cụ local khả dụng.</small>}
  </section>
  <label>Tư liệu nguồn<input type="file" multiple accept="video/*,image/*,audio/*,.srt,.vtt,.txt" onChange={e=>{void upload(e.target.files);e.currentTarget.value=''}}/></label>
  {files.map((f,i)=><div key={f.path}>{f.name} <select value={f.role} onChange={e=>setFiles(v=>v.map((x,j)=>j===i?{...x,role:e.target.value}:x))}>{['footage','music','narration','reference','avatar','logo','transcript','source'].map(x=><option key={x}>{x}</option>)}</select><button onClick={()=>setFiles(v=>v.filter((_,j)=>i!==j))}>Bỏ</button></div>)}
  {!planned?<button disabled={busy||!token||readiness.some(item=>item.required&&!item.ready)} onClick={()=>void start()}>{busy?'Đang lập kế hoạch…':'Lập kế hoạch từ manifest'}</button>:<section style={{padding:10,border:'1px solid #475569',display:'grid',gap:6}}><b>Estimate · {planned.plan.stages.length} chặng · {planned.plan.checkpoint_policy}</b><span>{planned.plan.stages.map((s:any)=>s.name).join(' → ')}</span><span>{planned.estimate.note}</span><span>Media mode: {planned.draft.processing_mode==='api'?'API media (key chỉ dùng cho job này)':'VPS/local; cần file nguồn hoặc công cụ local khả dụng'}.</span><span>Phí API model có thể phát sinh theo mức OpenRouter; Backlot không báo trước được số tiền chính xác cho pipeline này.</span><div><button disabled={busy} onClick={()=>void confirmAndCreate()}>{busy?'Đang gửi…':'🚀 Tạo video ngay'}</button> <button disabled={busy} onClick={()=>setPlanned(null)}>Sửa cấu hình</button></div></section>}
  {status&&<div role="status">{status}</div>}
  {job&&<section style={{padding:10,border:'1px solid #475569',display:'grid',gap:6}}><b>Job {job.status}</b><span>{job.stage} · {job.progress||0}%</span><progress max={100} value={job.progress||0}/><span>{job.message||job.error}</span>{job.result_project&&<a href={API+'/p/'+encodeURIComponent(job.result_project)} target="_blank" rel="noreferrer">Mở project để duyệt/tiếp tục trong Backlot</a>}{job.status==='completed'&&outputUrl&&<><video controls src={outputUrl} style={{width:'100%',maxHeight:280,background:'#000'}}/><a href={outputUrl} download={(job.result_project||'openmontage')+'.mp4'}>Tải MP4</a></>}</section>}
 </div>
}
