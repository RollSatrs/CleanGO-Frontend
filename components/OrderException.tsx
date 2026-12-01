"use client";
import {useEffect,useRef,useState} from "react";
import Link from "next/link";
import {createPortal} from "react-dom";
import {AlertCircle,Clock3,LoaderCircle,Camera,CheckCircle2} from "lucide-react";
import {useAuth} from "@/components/providers/AuthProvider";
import PhotoReport from "@/components/PhotoReport";

type Action="cancel"|"release"|"replacement"|"issue"|"wait";
type Reason={id:string;label:string};
const reasons:Record<string,Reason>=Object.fromEntries([
 ["changed_plans","Изменились планы"],["wrong_address","Неверный адрес"],["cleaner_delay","Клинер задерживается"],["cleaner_unreachable","Клинер не отвечает"],["client_absent","Клиент не открывает дверь"],["client_unreachable","Клиент не отвечает"],["unsafe","Небезопасные условия"],["illness","Плохое самочувствие"],["equipment","Проблема с оборудованием"],["quality","Проблема с качеством уборки"],["damage_partial","Запрос частичного возврата"],["damage_full","Запрос полного возврата"],["damage_review","Рассмотреть возмещение ущерба"],["arrival_unverified","Не удаётся подтвердить прибытие"],["access_disputed","Клиент подтвердил встречу, но доступ не предоставлен"],["other","Другая причина"],["service_question","Вопрос по услуге или недопонимание"],["private_support","Личное обращение в поддержку"]
].map(([id,label])=>[id,{id,label}]));
function options(role:"client"|"cleaner",status:string,action:Action,mode:string,automaticWait:boolean){
 if(mode==="damage")return ["damage_review","damage_partial","damage_full"];
 if(mode==="quality")return ["quality"];
 if(mode==="discussion")return role==="client"?["quality","service_question"]:["service_question"];
 if(mode==="private")return ["private_support"];
 if(mode==="arrival")return ["arrival_unverified"];
 if(mode==="access")return ["access_disputed"];
 if(mode==="safety")return role==="cleaner"?["unsafe","illness","equipment"]:["unsafe"];
 if(action==="replacement")return status==="replacement_pending"?["changed_plans"]:["cleaner_delay","cleaner_unreachable","other"];
 if(action==="cancel")return ["changed_plans","wrong_address",...(status==="pending"||status==="replacement_pending"?[]:["cleaner_delay","cleaner_unreachable","unsafe"]), "other"];
 if(role==="cleaner")return [...(status==="arrived"&&!automaticWait?["client_absent","client_unreachable"]:[]),"unsafe","illness","equipment","wrong_address","other"];
 return ["quality","unsafe","other"];
}
export async function compressEvidencePhoto(file:File):Promise<string>{
 if(file.size>10*1024*1024||!file.type.startsWith("image/"))throw Error("Выберите изображение до 10 МБ");
 const url=URL.createObjectURL(file);
 try{
 const img=await new Promise<HTMLImageElement>((resolve,reject)=>{const image=new Image();image.onload=()=>resolve(image);image.onerror=()=>reject(Error("Не удалось открыть фото"));image.src=url;});
 const canvas=document.createElement("canvas"),scale=Math.min(1,1000/Math.max(img.naturalWidth,img.naturalHeight));
 canvas.width=Math.max(1,Math.round(img.naturalWidth*scale));canvas.height=Math.max(1,Math.round(img.naturalHeight*scale));
 const ctx=canvas.getContext("2d");if(!ctx)throw Error("Не удалось обработать фото");ctx.fillStyle="white";ctx.fillRect(0,0,canvas.width,canvas.height);ctx.drawImage(img,0,0,canvas.width,canvas.height);
 for(const quality of [.75,.6,.45,.3]){const data=canvas.toDataURL("image/jpeg",quality);if(data.startsWith("data:image/jpeg;base64,")&&data.length<=400000)return data;}
 throw Error("Фото слишком большое");
 }finally{URL.revokeObjectURL(url);}
}
export default function OrderException({orderId,status,role,onDone,disabled=false,reviewIssueFooter,onReviewIssueOpenChange}:{orderId:string;status:string;role:"client"|"cleaner";onDone:(resultStatus?:string)=>void|Promise<void>;disabled?:boolean;reviewIssueFooter?:HTMLElement|null;onReviewIssueOpenChange?:(open:boolean)=>void}){
 const {token}=useAuth();
 const [action,setAction]=useState<Action|null>(null),[reason,setReason]=useState(""),[comment,setComment]=useState(""),[photos,setPhotos]=useState<string[]>([]);
 const [submitted,setSubmitted]=useState(false);
 const [busy,setBusy]=useState(false),[photoBusy,setPhotoBusy]=useState(false),[error,setError]=useState(""),[notice,setNotice]=useState("");
 const [waitStarted,setWaitStarted]=useState<string|null>(null),[now,setNow]=useState(0),[offset,setOffset]=useState(0),[departureDeadline,setDepartureDeadline]=useState<string|null>(null),[verifiedAt,setVerifiedAt]=useState<string|null>(null),[mode,setMode]=useState("normal"),[metAt,setMetAt]=useState<string|null>(null);
 const requestId=useRef<string|null>(null),lock=useRef(false);
 const canCancel=!metAt&&role==="client"&&["pending","accepted","en_route","arrived","replacement_pending"].includes(status);
 const canReplace=role==="client"&&["accepted","en_route","replacement_pending"].includes(status);
 const canRelease=!metAt&&role==="cleaner"&&["accepted","en_route","arrived"].includes(status);
 const canIssue=role==="client"&&status==="completed";
 const canSafety=status==="in_progress"||(status==="arrived"&&!!metAt);
 const canDiscussion=status==="in_progress";
 const canAccess=role==="cleaner"&&status==="arrived"&&!!metAt;
 const canDamage=role==="client"&&["in_progress","pending_confirmation","completed"].includes(status);
 const canQuality=role==="client"&&status==="pending_confirmation";
 const externalReviewIssue=canQuality&&action==="issue"&&!!onReviewIssueOpenChange;
 const canArrivalHelp=role==="cleaner"&&status==="en_route";
 const simpleDecision=status==="replacement_pending"&&(action==="cancel"||action==="replacement");
 const evidenceAllowed=["in_progress","pending_confirmation","completed"].includes(status);
 const canWait=!metAt&&role==="cleaner"&&status==="arrived";
 useEffect(()=>{
   if(!["accepted","arrived"].includes(status)||!token)return;
   let alive=true;setNow(Date.now());
   const refresh=async()=>{try{const res=await fetch("/api/backend/orders/"+encodeURIComponent(orderId)+"/exception",{headers:{Authorization:"Bearer "+token},cache:"no-store"});if(res.ok){const data=await res.json();if(alive){setWaitStarted(data.waitStartedAt??null);setDepartureDeadline(data.departureDeadline??null);setVerifiedAt(data.arrivalVerifiedAt??null);setMetAt(data.meetingConfirmedAt??null);if(data.serverNow)setOffset(Date.parse(data.serverNow)-Date.now());}}}catch{/* preserve known timer */}};
   void refresh();const timer=window.setInterval(()=>setNow(Date.now()),1000);const sync=window.setInterval(()=>void refresh(),5000);
   return()=>{alive=false;window.clearInterval(timer);window.clearInterval(sync);};
 },[status,token,orderId]);
 const serverTime=now+offset;
 const elapsed=waitStarted?Math.max(0,Math.floor(((metAt?Date.parse(metAt):serverTime)-Date.parse(waitStarted))/1000)):0;
 const left=waitStarted?Math.max(0,600-elapsed):600;
 const departureLeft=departureDeadline?Math.max(0,Math.ceil((Date.parse(departureDeadline)-serverTime)/1000)):null;
 const fmtTime=(n:number)=>Math.floor(n/60)+":"+String(n%60).padStart(2,"0");
 const noShow=["client_absent","client_unreachable"].includes(reason);
 const commentRequired=["other","service_question","private_support","damage_review","damage_partial","damage_full","arrival_unverified","access_disputed"].includes(reason)||mode==="quality"||mode==="safety"||mode==="discussion";
 function open(next:Action,nextMode="normal"){if(lock.current||disabled)return;setSubmitted(false);if(canQuality)onReviewIssueOpenChange?.(next==="issue");setAction(next);setMode(nextMode);setReason(nextMode==="discussion"?(role==="client"?"quality":"service_question"):nextMode==="private"?"private_support":nextMode==="quality"?"quality":nextMode==="arrival"?"arrival_unverified":nextMode==="access"?"access_disputed":nextMode==="safety"?"unsafe":nextMode==="damage"?"damage_review":(next==="replacement"||next==="cancel")&&status==="replacement_pending"?"changed_plans":"");setComment("");setPhotos([]);setError("");setNotice("");requestId.current=null;}
 async function addPhotos(files:File[]){if(lock.current||photoBusy)return;setPhotoBusy(true);setError("");try{if(files.length>3-photos.length)throw Error("Не более 3 фотографий");const items=await Promise.all(files.map(compressEvidencePhoto));setPhotos(v=>[...v,...items]);requestId.current=null;}catch(e){setError(e instanceof Error?e.message:"Ошибка фото");}finally{setPhotoBusy(false);}}
 async function submit(next:Action){
   if(!token||lock.current||disabled||photoBusy||submitted)return;
   if(next!=="wait"&&(!reason||commentRequired&&!comment.trim())){setError("Укажите причину и при необходимости комментарий");return;}
   if(next!=="wait"&&noShow&&(!waitStarted||left>0)){setError("Сначала дождитесь окончания 10 минут ожидания");return;}
   lock.current=true;setBusy(true);setError("");setNotice("");
   const id=next==="wait"?crypto.randomUUID():(requestId.current??=crypto.randomUUID());
   try{
      const response=await fetch(`/api/backend/orders/${encodeURIComponent(orderId)}/exception`,{method:"POST",headers:{Authorization:`Bearer ${token}`,"Content-Type":"application/json"},body:JSON.stringify({action:next,reason:next==="wait"?"client_absent":reason,expectedStatus:status,requestId:id,...(next==="wait"?{}:{comment,photos})})});
      const data=await response.json().catch(()=>null);
      if(!response.ok)throw Error(typeof data?.message==="string"?data.message:"Не удалось отправить. Проверьте соединение и повторите.");
      if(next==="wait"){setWaitStarted(data.waitStartedAt);setNow(Date.now());setNotice("Ожидание начато");}
      else{setNotice(next==="issue"?"Обращение зарегистрировано":"Действие подтверждено");requestId.current=null;if(externalReviewIssue){setSubmitted(true);try{await onDone(data?.status);}catch{setNotice("Обращение зарегистрировано. Ожидаем обновления статуса заказа.");}}else{setAction(null);await onDone(data?.status);}}
   }catch(e){setError(e instanceof Error?e.message:"Ошибка соединения. Повторите отправку.");}
   finally{lock.current=false;setBusy(false);}
 }
 async function confirmMeeting(){
   if(!token||lock.current||disabled||metAt)return;
   lock.current=true;setBusy(true);setError("");
   try{const res=await fetch("/api/backend/orders/"+encodeURIComponent(orderId)+"/meeting",{method:"PATCH",headers:{Authorization:"Bearer "+token}});const data=await res.json().catch(()=>null);if(!res.ok)throw Error(typeof data?.message==="string"?data.message:"Не удалось подтвердить встречу");setMetAt(data.meetingConfirmedAt);setAction(null);setNotice("Встреча подтверждена. Ожидание остановлено.");}
   catch(e){setError(e instanceof Error?e.message:"Ошибка соединения");}finally{lock.current=false;setBusy(false);}
 }
 const submitDisabled=busy||photoBusy||submitted||!reason||(commentRequired&&!comment.trim())||disabled||(noShow&&(!waitStarted||left>0))||!token;
 function close(){if(lock.current||photoBusy||submitted)return;setAction(null);setError("");if(externalReviewIssue)onReviewIssueOpenChange?.(false);}
 if(!canCancel&&!canReplace&&!canRelease&&!canIssue&&!canWait&&!canArrivalHelp&&!canDamage&&!canQuality&&!canSafety&&status!=="arrived")return null;
 return <div className="cg-card space-y-2.5 p-3">
 <h2 className="flex items-center gap-2 text-sm font-semibold"><AlertCircle size={17} className="text-[#697174]"/> Действия с заказом</h2>
 {status==="accepted"&&departureLeft!==null&&<div className="rounded-xl bg-[#F4F5F2] p-3"><p className="flex items-center gap-2 text-xs font-semibold"><Clock3 size={15}/> {role==="cleaner"?"Время до подтверждения выезда":"Ожидаем выезда клинера"}</p><p className="mt-2 text-2xl font-bold tabular-nums">{fmtTime(departureLeft)}</p><p className="mt-1 text-xs cg-muted">После истечения срока клиент сможет выбрать замену или бесплатную отмену.</p></div>}
 {status==="arrived"&&metAt&&<div className="rounded-xl bg-emerald-50 p-3 text-emerald-900"><p className="flex items-center gap-2 text-sm font-semibold"><CheckCircle2 size={17}/> Встреча подтверждена</p><p className="mt-1 text-xs">{role==="cleaner"?"Ожидание завершено. Подготовьтесь и нажмите «Начать уборку».":"Ожидание остановлено. Клинер готовится начать уборку."}</p></div>}
 {status==="arrived"&&verifiedAt&&!metAt&&<div className="rounded-xl bg-[#F4F5F2] p-3"><p className="flex items-center gap-2 text-xs font-semibold"><Clock3 size={15}/> {elapsed<600?"Осталось бесплатного ожидания":"Ожидание после бесплатных 10 минут"}</p><p className="mt-2 text-2xl font-bold tabular-nums">{fmtTime(elapsed<600?left:Math.max(0,1800-elapsed))}</p><div className="mt-2 h-1.5 overflow-hidden rounded-full bg-[#DDE2DF]"><div className="h-full bg-[#137D79]" style={{width:Math.min(100,(elapsed<600?left/600:Math.max(0,1800-elapsed)/1200)*100)+"%"}}/></div><p className="mt-2 text-xs cg-muted">{elapsed>=1800?"Срок истёк. Ожидаем решение сервера.":elapsed<600?"Первые 10 минут бесплатно.":"До автоматического закрытия по неявке. Списаний пока нет."} Встреча или начало уборки останавливает ожидание.</p></div>}
 {status==="arrived"&&role==="client"&&!metAt&&<button type="button" disabled={busy||disabled} onClick={()=>void confirmMeeting()} className="cg-primary min-h-12 w-full rounded-xl text-sm font-semibold disabled:opacity-50">{busy?"Подтверждаем…":"Я встретил клинера"}</button>}
 {canWait&&!verifiedAt&&<div className="rounded-xl bg-[#F4F5F2] p-3"><p className="text-xs font-semibold">Ожидание по старому заказу</p>{waitStarted?<p className="mt-2 text-lg font-bold tabular-nums">{left>0?fmtTime(left):"Время ожидания прошло"}</p>:<button type="button" disabled={busy||disabled} onClick={()=>void submit("wait")} className="cg-press mt-2 text-xs font-semibold text-[#137D79]">Начать ожидание · 10 мин</button>}<p className="mt-1 text-[11px] cg-muted">Автоматическая отмена применяется только к прибытию, подтверждённому новой проверкой GPS.</p></div>}
 {!action&&<div className="space-y-2">{canReplace&&<button type="button" disabled={disabled||busy} onClick={()=>open("replacement")} className="cg-press cg-primary min-h-10 w-full rounded-xl text-xs font-semibold disabled:opacity-50">{status==="replacement_pending"?"Найти другого клинера":"Запросить замену"}</button>}
 {canCancel&&<button type="button" disabled={disabled||busy} onClick={()=>open("cancel")} className="cg-press min-h-10 w-full rounded-xl border border-[#E6E7E4] text-xs font-semibold text-red-700 disabled:opacity-50">Отменить заказ</button>}
 {canRelease&&<button type="button" disabled={disabled||busy} onClick={()=>open("release")} className="cg-press min-h-10 w-full rounded-xl border border-[#E6E7E4] text-xs font-semibold text-red-700 disabled:opacity-50">Отказаться от заказа</button>}
 {canDiscussion&&<><button type="button" disabled={disabled||busy} onClick={()=>open("issue","discussion")} className="cg-press min-h-11 w-full rounded-xl border border-[#E6E7E4] text-xs font-semibold text-[#137D79]">Обсудить проблему с поддержкой</button><button type="button" disabled={disabled||busy} onClick={()=>open("issue","private")} className="cg-press min-h-10 w-full rounded-xl border border-[#E6E7E4] text-xs font-semibold text-[#137D79]">Личное обращение в поддержку</button></>}{canSafety&&<button type="button" disabled={disabled||busy} onClick={()=>open("issue","safety")} className="cg-press min-h-10 w-full rounded-xl border border-[#E6E7E4] text-xs font-semibold text-[#137D79]">Связаться с поддержкой · безопасность</button>}{canAccess&&<button type="button" disabled={disabled||busy} onClick={()=>open("issue","access")} className="cg-press min-h-10 w-full rounded-xl border border-[#E6E7E4] text-xs font-semibold text-[#137D79]">Клиент не предоставил доступ</button>}{canIssue&&(!canQuality)&&<button type="button" disabled={disabled||busy} onClick={()=>open("issue")} className="cg-press min-h-10 w-full rounded-xl border border-[#E6E7E4] text-xs font-semibold text-[#137D79]">Оспорить результат</button>}{canQuality&&<button type="button" disabled={disabled||busy} onClick={()=>open("issue","quality")} className="cg-press min-h-11 w-full rounded-xl border border-[#E6E7E4] text-xs font-semibold text-[#137D79]">Запросить устранение недостатков</button>}{canDamage&&<button type="button" disabled={disabled||busy} onClick={()=>open("issue","damage")} className="cg-press min-h-11 w-full rounded-xl border border-[#E6E7E4] text-xs font-semibold text-red-700">Повреждено имущество</button>}{canArrivalHelp&&<button type="button" disabled={disabled||busy} onClick={()=>open("issue","arrival")} className="cg-press min-h-10 w-full rounded-xl border border-[#E6E7E4] text-xs font-semibold text-[#137D79]">Не удаётся подтвердить прибытие</button>}</div>}
 {action&&!submitted&&<div className="cg-order-enter space-y-3 rounded-xl border border-[#E6E7E4] p-3">
 <p className="text-sm font-bold">{action==="cancel"?"Отмена заказа":action==="replacement"?"Замена исполнителя":action==="release"?"Отказ от заказа":mode==="damage"?"Претензия по ущербу":mode==="discussion"?"Обсуждение проблемы":mode==="private"?"Личное обращение":mode==="quality"?"Устранение недостатков":mode==="arrival"?"Проблема с геолокацией":mode==="access"?"Доступ не предоставлен":mode==="safety"?"Срочное обращение в поддержку":status==="in_progress"?"Обращение в поддержку":"Претензия к результату"}</p>
 {simpleDecision?<p className="text-xs cg-muted">{action==="replacement"?"Подтвердите повторный поиск. Адрес, площадь и цена сохранятся.":"Исполнитель отказался. Подтвердите отмену без повторного указания причины."}</p>:<div className="space-y-1.5">{options(role,status,action,mode,!!verifiedAt).map(id=><label key={id} className="flex items-center gap-2 rounded-lg bg-[#F4F5F2] p-2 text-xs"><input type="radio" name={`reason-${orderId}`} checked={reason===id} disabled={busy} onChange={()=>{setReason(id);requestId.current=null;}} className="accent-[#137D79]"/>{reasons[id].label}</label>)}</div>}
 {!simpleDecision&&<textarea value={comment} disabled={busy} onChange={e=>{setComment(e.target.value);requestId.current=null;}} maxLength={1000} rows={3} placeholder={commentRequired?"Опишите обстоятельства (обязательно)":"Комментарий (необязательно)"} className="cg-field w-full p-2.5 text-sm"/>}
 {action==="issue"&&evidenceAllowed&&<><p className="flex items-center gap-1.5 text-xs font-semibold"><Camera size={14}/> Фото по желанию · до 3</p><PhotoReport photos={photos} required={false} maxPhotos={3} title="Фотографии к обращению" busy={photoBusy} disabled={busy||photoBusy||photos.length>=3} onAdd={files=>void addPhotos(files)} onRemove={i=>{if(!busy&&!photoBusy){setPhotos(v=>v.filter((_,j)=>j!==i));requestId.current=null;}}}/></>}
 <p className="text-[11px] leading-4 cg-muted">{mode==="discussion"?"Откроется общая переписка. Уборка продолжится.":mode==="private"?"Сообщение увидит только поддержка. Уборка продолжится. Для опасных ситуаций выберите срочное обращение.":mode==="damage"?"Поддержка проверит доказательства и основания возврата или возмещения. Реальные возвраты пока не подключены.":mode==="quality"?"Поддержка согласует доработку с клинером. Повторной оплаты нет; после доработки потребуется новый фотоотчёт.":action==="issue"?"Действие передаст ситуацию на рассмотрение. Незавершённая уборка будет приостановлена до решения поддержки.":action==="release"?"Клиент сможет подтвердить замену или отменить заказ. При неявке создаётся спор.":"Действие изменит текущий статус заказа."} Денежные штрафы и выплаты не применяются автоматически.</p>
 <div className="flex gap-2">{!externalReviewIssue&&<button type="button" disabled={submitDisabled} onClick={()=>void submit(action)} className="cg-press cg-primary flex min-h-11 flex-1 items-center justify-center gap-2 rounded-xl text-xs font-semibold disabled:opacity-50">{busy&&<LoaderCircle size={15} className="cg-loading-spin"/>} Подтвердить</button>}<button type="button" disabled={busy||photoBusy} onClick={close} className={`cg-press min-h-11 rounded-xl border px-3 text-xs ${externalReviewIssue?"w-full":""}`}>{externalReviewIssue?"Назад к проверке":"Назад"}</button></div>
 </div>}
 {externalReviewIssue&&reviewIssueFooter&&createPortal(<div className="space-y-2">
 <button type="button" disabled={submitDisabled} onClick={()=>void submit("issue")} className="cg-primary flex min-h-12 w-full items-center justify-center gap-2 rounded-[13px] px-4 text-sm font-semibold disabled:opacity-50">{busy&&<LoaderCircle size={16} className="cg-loading-spin"/>}{submitted?"Обращение отправлено":busy?"Отправляем…":"Отправить обращение"}</button>
 <p className="text-center text-[11px] cg-muted">{submitted?"Ожидаем обновления статуса заказа.":"Обращение будет передано в поддержку."}</p>
 {error&&<p role="alert" className="text-xs text-red-700">{error}</p>}
 </div>,reviewIssueFooter)}
 {error&&!externalReviewIssue&&<p role="alert" className="text-xs text-red-700">{error}</p>}
 {notice&&<p role="status" className="flex items-center gap-1 text-xs text-[#137D79]"><CheckCircle2 size={14}/>{notice}</p>}
 {notice&&<Link href="/support" className="block text-xs font-semibold text-[#137D79]">Открыть мои обращения</Link>}
 </div>;
}
