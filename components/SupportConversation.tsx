"use client";
import {useEffect,useRef,useState} from "react";
import {Send,Paperclip,LoaderCircle,X,Lock,Users} from "lucide-react";
import {compressEvidencePhoto} from "@/components/OrderException";
import {useAuth} from "@/components/providers/AuthProvider";
import PhotoReport from "@/components/PhotoReport";
type Message={id?:string;role:string;body:string|null;photos?:string[]|null;createdAt:string};
type Thread={id:string;status:string;shared:boolean;initial:Message;response:string|null;messages:Message[];truncated:boolean;nextBefore?:string|null};
const names:Record<string,string>={client:"Клиент",cleaner:"Клинер",admin:"Поддержка"};
type Props={caseId:string;admin?:boolean;onSent?:()=>void};
export default function SupportConversation(props:Props){return props.admin?<Conversation {...props} token={null} myRole="admin"/>:<UserConversation {...props}/>;}
function UserConversation(props:Props){const {token,user}=useAuth();return <Conversation {...props} token={token} myRole={user?.role??""}/>;}
function Conversation({caseId,admin=false,onSent,token,myRole}:Props&{token:string|null;myRole:string}){
 const [thread,setThread]=useState<Thread|null>(null),[body,setBody]=useState(""),[photos,setPhotos]=useState<string[]>([]),[error,setError]=useState(""),[busy,setBusy]=useState(false),[photoBusy,setPhotoBusy]=useState(false);
 const [older,setOlder]=useState<Message[]>([]),[olderCursor,setOlderCursor]=useState<string|null|undefined>(undefined),[olderBusy,setOlderBusy]=useState(false);
 const locked=useRef(false),generation=useRef(0),input=useRef<HTMLInputElement>(null),scroll=useRef<HTMLDivElement>(null);
 const olderLock=useRef(false);
 const url=(admin?"/api/admin/cases/":"/api/backend/support/cases/")+encodeURIComponent(caseId)+"/messages";
 const headers:Record<string,string>=admin?{}:{Authorization:"Bearer "+token};
 useEffect(()=>{if(!admin&&!token)return;let active=true;const ac=new AbortController();
 const refresh=async()=>{if(locked.current)return;const seq=++generation.current;try{const r=await fetch(url,{headers:admin?{}:{Authorization:"Bearer "+token},cache:"no-store",signal:ac.signal});if(!r.ok)throw Error("Не удалось загрузить переписку");const data=await r.json() as Thread;if(active&&seq===generation.current){setThread(data);setError("");}}catch(e){if(active&&seq===generation.current)setError(e instanceof Error?e.message:"Ошибка связи");}};
 void refresh();const timer=window.setInterval(()=>void refresh(),5000);return()=>{active=false;ac.abort();window.clearInterval(timer);};
 },[url,admin,token]);
 async function add(files:File[]){if(photoBusy||locked.current)return;setPhotoBusy(true);setError("");try{if(files.length>3-photos.length)throw Error("Не более 3 фото");const next=await Promise.all(files.map(compressEvidencePhoto));setPhotos(p=>[...p,...next]);}catch(e){setError(e instanceof Error?e.message:"Ошибка фотографии");}finally{setPhotoBusy(false);}}
 async function send(){if(locked.current||photoBusy||(!body.trim()&&!photos.length)||thread?.status==="resolved")return;locked.current=true;++generation.current;setBusy(true);setError("");try{const r=await fetch(url,{method:"POST",headers:{...headers,"Content-Type":"application/json"},body:JSON.stringify({body,photos})});const data=await r.json();if(!r.ok)throw Error(typeof data?.message==="string"?data.message:"Не удалось отправить сообщение");setThread(data);setBody("");setPhotos([]);onSent?.();}catch(e){setError(e instanceof Error?e.message:"Ошибка отправки");}finally{locked.current=false;setBusy(false);}}
 const cursor=olderCursor===undefined?thread?.nextBefore:olderCursor;
 async function loadEarlier(){if(!cursor||olderLock.current)return;olderLock.current=true;setOlderBusy(true);try{const r=await fetch(url+"?before="+encodeURIComponent(cursor),{headers,cache:"no-store"});if(!r.ok)throw Error("Не удалось загрузить предыдущие сообщения");const data=await r.json() as Thread;setOlder(v=>[...data.messages,...v]);setOlderCursor(data.nextBefore??null);}catch(e){setError(e instanceof Error?e.message:"Ошибка загрузки");}finally{olderLock.current=false;setOlderBusy(false);}}
 const history=Array.from(new Map([...older,...(thread?.messages??[])].map(m=>[m.id,m])).values()).sort((a,b)=>a.createdAt.localeCompare(b.createdAt)||(a.id??"").localeCompare(b.id??""));
 const messages=thread?[...(thread.initial.body||thread.initial.photos?.length?[thread.initial]:[]),...(!history.length&&thread.response?[{role:"admin",body:thread.response,createdAt:""}]:[]),...history]:[];
 const newest=thread?.messages.at(-1)?.id??thread?.id;
 useEffect(()=>{const el=scroll.current;if(el)el.scrollTop=el.scrollHeight;},[newest]);
 return <div className="space-y-3" style={{marginTop:12}}>
 <div className="flex items-center gap-2 text-sm font-semibold">{thread?.shared?<Users size={16}/>:<Lock size={16}/>} {thread?.shared?"Клиент · Клинер · Поддержка":"Конфиденциальная переписка"}</div>
 {!thread&&!error&&<p className="text-xs opacity-70">Загружаем переписку…</p>}
 <div ref={scroll} className="space-y-2 overflow-y-auto" style={{maxHeight:460}}>
 {cursor&&<button type="button" className="w-full rounded-lg border p-2 text-xs" disabled={olderBusy} onClick={()=>void loadEarlier()}>{olderBusy?"Загружаем…":"Показать предыдущие сообщения"}</button>}
 {thread?.truncated&&!thread.nextBefore&&<p className="text-xs opacity-70">Показаны последние сообщения.</p>}
 {messages.map((m,i)=><div key={m.id??"initial-"+i} className="rounded-xl border p-3 text-sm" style={{borderColor:"rgba(128,150,145,.25)",background:m.role===myRole?"rgba(19,125,121,.12)":"transparent",marginLeft:m.role===myRole?"10%":0,marginRight:m.role===myRole?0:"10%"}}><div className="mb-1 flex justify-between gap-2 text-xs opacity-70"><b>{names[m.role]??"Система"}</b><span>{m.createdAt?new Date(m.createdAt).toLocaleTimeString("ru-RU",{hour:"2-digit",minute:"2-digit"}):"Ранее"}</span></div>{m.body&&<p className="whitespace-pre-wrap break-words">{m.body}</p>}{!!m.photos?.length&&<PhotoReport photos={m.photos}/>}</div>)}
 </div>
 {error&&<p role="alert" className="text-xs text-red-600">{error}</p>}
 {thread?.status==="resolved"?<p className="text-xs opacity-70">Обращение закрыто. Переписка сохранена.</p>:thread&&<div className="space-y-2">
 {photos.length>0&&<div className="flex gap-2">{photos.map((p,i)=><div key={i} className="relative"><img src={p} alt={"Вложение "+(i+1)} className="h-16 w-16 rounded-lg object-cover"/><button type="button" aria-label="Удалить фото" disabled={busy} onClick={()=>setPhotos(v=>v.filter((_,j)=>i!==j))} className="absolute right-0 top-0 rounded-full bg-black p-1 text-white"><X size={12}/></button></div>)}</div>}
 <textarea className={admin?"":"cg-field w-full p-3 text-sm"} rows={2} value={body} maxLength={1500} disabled={busy} onChange={e=>setBody(e.target.value)} placeholder="Написать сообщение…"/>
 <div className="flex items-center gap-2"><input ref={input} type="file" accept="image/*" multiple hidden onChange={e=>{void add(Array.from(e.target.files??[]));e.target.value="";}}/><button type="button" className={admin?"cga-secondary":"cg-press rounded-xl border p-3"} aria-label="Добавить фото" disabled={busy||photoBusy||photos.length>=3} onClick={()=>input.current?.click()}><Paperclip size={18}/></button><button type="button" className={admin?"cga-primary":"cg-primary flex min-h-11 flex-1 items-center justify-center gap-2 rounded-xl px-3 text-sm font-semibold disabled:opacity-50"} disabled={busy||photoBusy||(!body.trim()&&!photos.length)} onClick={()=>void send()}>{busy||photoBusy?<LoaderCircle size={16} className="animate-spin"/>:<Send size={16}/>} {busy?"Отправляем…":photoBusy?"Обрабатываем фото…":"Отправить"}</button></div>
 </div>}
 </div>;
}
