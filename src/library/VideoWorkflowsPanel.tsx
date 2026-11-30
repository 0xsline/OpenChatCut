import { useEffect, useState } from 'react';
const API='https://montage.baobaooo.com';
const pipelines=[
['animated-explainer','Animated Explainer','clean-professional,flat-motion-graphics,minimalist-diagram'],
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
const inputs:Record<string,string>={'animated-explainer':'Ý tưởng hoặc nội dung cần giải thích','animation':'Ý tưởng và mô tả chuyển động','avatar-spokesperson':'Thông điệp/lời thoại; ảnh hoặc video avatar nếu có','cartoon-3d-short':'Ý tưởng, nhân vật, bối cảnh và hướng hình ảnh','character-animation':'Nhân vật và nội dung cần giải thích','cinematic':'Ý tưởng hoặc cốt truyện','clip-factory':'Video nguồn cần cắt','documentary-montage':'Chủ đề và tư liệu video/ảnh','hybrid':'Ý tưởng hoặc footage nguồn','localization-dub':'Video nguồn và ngôn ngữ đích','podcast-repurpose':'Podcast/video hoặc transcript','screen-demo':'Video màn hình hoặc danh sách thao tác','talking-head':'Video người nói','topic-broll':'Lời dẫn hoặc chủ đề'};
const styleNames:Record<string,string>={'anime-ghibli':'Anime Ghibli','clean-professional':'Clean Professional','flat-motion-graphics':'Flat Motion Graphics','footage-led-documentary':'Footage-led Documentary','minimalist-diagram':'Minimalist Diagram','premium-minimalist':'Premium Minimalist'};
export function VideoWorkflowsPanel({token,activeModel}:{token:string;activeModel:{provider:string;model:string;backend:string}|null}){
 const [pid,setPid]=useState(pipelines[0][0]),[style,setStyle]=useState('clean-professional');
 const [prompt,setPrompt]=useState(''),[saved,setSaved]=useState(false);
 const [duration,setDuration]=useState(30),[ratio,setRatio]=useState('16:9'),[language,setLanguage]=useState('vi'),[voice,setVoice]=useState('vieneu'),[subtitles,setSubtitles]=useState(true),[musicOptOut,setMusicOptOut]=useState(false),[tone,setTone]=useState('elegiac'),[files,setFiles]=useState<any[]>([]),[status,setStatus]=useState(''),[busy,setBusy]=useState(false),[job,setJob]=useState<any>(null),[planned,setPlanned]=useState<any>(null),[outputUrl,setOutputUrl]=useState('');
 const selected=pipelines.find(p=>p[0]===pid)||pipelines[0], compatible=selected[2].split(',');
 useEffect(()=>{if(!token)return;fetch(API+'/api/agent/provider-key?provider=openrouter',{headers:{Authorization:'Bearer '+token}}).then(r=>r.json()).then(d=>setSaved(!!d.saved)).catch(()=>{})},[token]);
 useEffect(()=>{const receive=(e:Event)=>{const text=(e as CustomEvent).detail?.text;if(typeof text==='string'&&text.trim())setPrompt(text.trim())};window.addEventListener('bao-openmontage-chat-idea',receive);return()=>window.removeEventListener('bao-openmontage-chat-idea',receive)},[]);
 useEffect(()=>{localStorage.setItem('bao.openmontage.selection',JSON.stringify({pipeline:pid,style}))},[pid,style]);
 useEffect(()=>{if(!token||!job?.id||['completed','failed','cancelled'].includes(job.status))return;const t=setInterval(()=>fetch(API+'/api/jobs/'+job.id,{headers:{Authorization:'Bearer '+token}}).then(r=>r.json()).then(d=>setJob({...d,id:d.id||job.id})).catch(()=>{}),5000);return()=>clearInterval(t)},[token,job?.id,job?.status]);
 const auth=()=>({Authorization:'Bearer '+token});
 const upload=async(list:FileList|null)=>{if(!list?.length)return;setBusy(true);try{const form=new FormData();Array.from(list).forEach(f=>form.append('files',f,f.name));const r=await fetch(API+'/api/upload',{method:'POST',headers:auth(),body:form}),d=await r.json();if(!r.ok)throw Error(d.detail||'Upload failed');setFiles(v=>[...v,...d.files.map((x:any)=>({...x,role:'footage'}))]);setStatus('Đã tải tư liệu lên Backlot.')}catch(e){setStatus(String(e))}finally{setBusy(false)}};
 const start=async()=>{
  if(!token||!prompt.trim()||!activeModel||activeModel.backend!=='api'||activeModel.provider!=='openrouter'||!saved){setStatus(!token?'Mở Edit từ Bao Studio đã đăng nhập.':!prompt.trim()?'Gửi ý tưởng trong chat sau khi chọn pipeline/style.':!activeModel||activeModel.provider!=='openrouter'?'Chọn model OpenRouter ở thanh chat.':!saved?'Kết nối OpenRouter trong Settings trước.':'');return}
  setBusy(true);try{
   const jobMediaKeys={};
   const draft:any={prompt:prompt.trim(),pipeline:pid,provider:'openrouter',processing_mode:Object.keys(jobMediaKeys).length?'api':'vps',media_keys:jobMediaKeys,media_key_names:Object.keys(jobMediaKeys),agent_key_present:true,options:{visual_style:style,openrouter_model:activeModel.model,duration_seconds:duration,aspect_ratio:ratio,resolution:'1080p',max_output_tokens:2048,workflow_mode:'guided',stage_modes:{},stage_inputs:{},voice,language,subtitles,music_opt_out:musicOptOut,documentary_tone:tone,files}};
   const r=await fetch(API+'/api/estimate',{method:'POST',headers:{...auth(),'Content-Type':'application/json'},body:JSON.stringify(draft)}),d=await r.json();if(!r.ok)throw Error(d.detail||'Estimate failed');
   setPlanned({confirmation_id:d.confirmation_id,draft,plan:d.plan,estimate:d.estimate});
   setStatus('Kế hoạch đã được kiểm tra theo manifest. Xem chặng và lưu ý chi phí bên dưới rồi xác nhận tạo job.');
  }catch(e){setStatus(String(e))}finally{setBusy(false)}
 };
 const confirmAndCreate=async()=>{
  if(!planned)return;setBusy(true);try{
   let r=await fetch(API+'/api/estimate/confirm',{method:'POST',headers:{...auth(),'Content-Type':'application/json'},body:JSON.stringify({confirmation_id:planned.confirmation_id})}),d=await r.json();if(!r.ok)throw Error(d.detail||'Confirm failed');
   r=await fetch(API+'/api/create',{method:'POST',headers:{...auth(),'Content-Type':'application/json'},body:JSON.stringify({...planned.draft,confirmation_id:planned.confirmation_id,})});d=await r.json();if(!r.ok)throw Error(d.detail||'Create failed');
   setJob({id:d.job_id,status:d.status||'queued',stage:'queued',progress:0,message:'Đã gửi vào runtime OpenMontage.'});setPlanned(null);setStatus('Job đã vào hàng đợi OpenMontage. Đang theo dõi trạng thái thật.');
  }catch(e){setStatus(String(e))}finally{setBusy(false)}
 };
 useEffect(()=>{if(!token||job?.status!=='completed'||!job?.id)return;let objectUrl='';const controller=new AbortController();fetch(API+'/api/jobs/'+encodeURIComponent(job.id)+'/output',{headers:auth(),signal:controller.signal}).then(async r=>{if(!r.ok)throw Error('MP4 chưa sẵn sàng');objectUrl=URL.createObjectURL(await r.blob());setOutputUrl(objectUrl)}).catch(()=>{});return()=>{controller.abort();if(objectUrl)URL.revokeObjectURL(objectUrl);setOutputUrl('')};},[token,job?.id,job?.status]);
 return <div style={{padding:12,overflowY:'auto',display:'grid',gap:9,color:'#dbeafe',fontSize:12}}>
  <b>OpenMontage · 14 pipeline thật</b><span>Manifest, director skills, tool registry và checkpoint chạy trên Backlot. Job có thể chờ duyệt theo quy trình.</span>
  {!token&&<span>Đang chờ phiên Bao Studio đã đăng nhập…</span>}
  <label>Pipeline<select value={pid} onChange={e=>{const v=e.target.value;setPid(v);setStyle(pipelines.find(p=>p[0]===v)![2].split(',')[0])}} style={{display:'block',width:'100%',padding:8}}>{pipelines.map(p=><option value={p[0]} key={p[0]}>{p[1]}</option>)}</select></label>
  <span>Manifest: <b>{selected[1]}</b> · đầu vào nên có: {inputs[pid]}</span>
  <label>Style/playbook<select value={style} onChange={e=>setStyle(e.target.value)} style={{display:'block',width:'100%',padding:8}}>{compatible.map(s=><option key={s} value={s}>{styleNames[s]||s}</option>)}</select></label>
  <span>Ý tưởng lấy từ tin nhắn bạn gửi trong khung chat sau khi chọn pipeline/style.</span>
  <div style={{display:'flex',gap:8}}><label>Thời lượng (giây)<input type="number" min={1} max={3600} value={duration} onChange={e=>setDuration(+e.target.value||1)}/></label><label>Tỷ lệ<select value={ratio} onChange={e=>setRatio(e.target.value)}>{['16:9','9:16','1:1'].map(x=><option key={x}>{x}</option>)}</select></label></div>
  <div style={{display:'flex',gap:8,flexWrap:'wrap'}}>
   <label>Ngôn ngữ<select value={language} onChange={e=>setLanguage(e.target.value)}><option value="vi">Tiếng Việt</option><option value="en">English</option></select></label>
   <label>Giọng đọc<select value={voice} onChange={e=>setVoice(e.target.value)}><option value="vieneu">VieNeu (runtime VPS)</option><option value="none">Không narration</option></select></label>
   {pid==='documentary-montage'&&<label>Tone tài liệu<select value={tone} onChange={e=>setTone(e.target.value)}>{['elegiac','urgent','reverent','wry','dreamlike'].map(x=><option key={x}>{x}</option>)}</select></label>}
   <label><input type="checkbox" checked={subtitles} onChange={e=>setSubtitles(e.target.checked)}/> Phụ đề</label>
   <label><input type="checkbox" checked={musicOptOut} onChange={e=>setMusicOptOut(e.target.checked)}/> Tắt nhạc nền</label>
  </div>
  <section style={{padding:8,border:'1px solid #475569',display:'grid',gap:5}}><b>Kết nối cần cho pipeline này</b><span>Ảnh/video/nhạc/TTS được quản lý trong Settings. Mở Settings để thêm API key; workflow không lưu key riêng ở đây.</span><button type="button" onClick={()=>window.dispatchEvent(new CustomEvent('openchatcut:open-settings',{detail:{section:'providers'}}))}>Mở Settings · API</button><span>OpenRouter trong thanh chat: {activeModel?.provider==='openrouter'?activeModel.model:'Chưa chọn model OpenRouter'} · Key {saved?'đã kết nối':'chưa kết nối'}</span></section>
  <label>Tư liệu nguồn<input type="file" multiple accept="video/*,image/*,audio/*,.srt,.vtt,.txt" onChange={e=>{void upload(e.target.files);e.currentTarget.value=''}}/></label>
  {files.map((f,i)=><div key={f.path}>{f.name} <select value={f.role} onChange={e=>setFiles(v=>v.map((x,j)=>j===i?{...x,role:e.target.value}:x))}>{['footage','music','narration','reference','avatar','logo','transcript','source'].map(x=><option key={x}>{x}</option>)}</select><button onClick={()=>setFiles(v=>v.filter((_,j)=>i!==j))}>Bỏ</button></div>)}
  {!planned?<button disabled={busy||!token} onClick={()=>void start()}>{busy?'Đang lập kế hoạch…':'Lập kế hoạch từ manifest'}</button>:<section style={{padding:10,border:'1px solid #475569',display:'grid',gap:6}}><b>Estimate · {planned.plan.stages.length} chặng · {planned.plan.checkpoint_policy}</b><span>{planned.plan.stages.map((s:any)=>s.name).join(' → ')}</span><span>{planned.estimate.note}</span><span>Media mode: {planned.draft.processing_mode==='api'?'API media (key chỉ dùng cho job này)':'VPS/local; cần file nguồn hoặc công cụ local khả dụng'}.</span><span>Phí API model có thể phát sinh theo mức OpenRouter; Backlot không báo trước được số tiền chính xác cho pipeline này.</span><div><button disabled={busy} onClick={()=>void confirmAndCreate()}>{busy?'Đang gửi…':'Xác nhận và tạo job'}</button> <button disabled={busy} onClick={()=>setPlanned(null)}>Sửa cấu hình</button></div></section>}
  {status&&<div role="status">{status}</div>}
  {job&&<section style={{padding:10,border:'1px solid #475569',display:'grid',gap:6}}><b>Job {job.status}</b><span>{job.stage} · {job.progress||0}%</span><progress max={100} value={job.progress||0}/><span>{job.message||job.error}</span>{job.result_project&&<a href={API+'/p/'+encodeURIComponent(job.result_project)} target="_blank" rel="noreferrer">Mở project để duyệt/tiếp tục trong Backlot</a>}{job.status==='completed'&&outputUrl&&<><video controls src={outputUrl} style={{width:'100%',maxHeight:280,background:'#000'}}/><a href={outputUrl} download={(job.result_project||'openmontage')+'.mp4'}>Tải MP4</a></>}</section>}
 </div>
}
