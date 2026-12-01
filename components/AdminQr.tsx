"use client";
import {useEffect,useState,useRef,useCallback} from "react";
import {QrCode,RefreshCw,Smartphone} from "lucide-react";
type RequestData={id:string;scan:string;browser:string;code:string;expiresAt:number;mode:"login"|"pair"};
type QrFactory=(version:number,level:string)=>{addData:(s:string)=>void;make:()=>void;createDataURL:(cell:number,margin:number)=>string};
let qrLoader:Promise<QrFactory>|null=null;
function loadQr(){if(qrLoader)return qrLoader;qrLoader=new Promise<QrFactory>((resolve,reject)=>{const w=window as Window&{qrcode?:QrFactory};if(w.qrcode){resolve(w.qrcode);return;}const script=document.createElement("script");script.src="/vendor/qrcode.js";script.onload=()=>w.qrcode?resolve(w.qrcode):reject(Error("QR недоступен"));script.onerror=()=>reject(Error("Не удалось загрузить QR"));document.head.appendChild(script);}).catch(e=>{qrLoader=null;throw e;});return qrLoader;}
async function request(path:string,data:object={}){const r=await fetch("/api/admin/qr/"+path,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(data),cache:"no-store"});const d=await r.json();if(!r.ok)throw Error(d.message||"Ошибка QR-входа");return d;}
export default function AdminQr({pair=false,compact=false,autoStart=false,onSuccess}:{pair?:boolean;compact?:boolean;autoStart?:boolean;onSuccess?:()=>void|Promise<void>}){
 const [q,setQ]=useState<RequestData|null>(null),[image,setImage]=useState(""),[error,setError]=useState(""),[busy,setBusy]=useState(false),[done,setDone]=useState(false),[now,setNow]=useState(0);
 const callback=useRef(onSuccess);useEffect(()=>{callback.current=onSuccess;},[onSuccess]);
 const startLock=useRef(false);
 const start=useCallback(async()=>{if(startLock.current)return;startLock.current=true;setBusy(true);setError("");setDone(false);setQ(null);setImage("");try{const d=await request(pair?"pair":"start") as RequestData;const factory=await loadQr();const code=factory(0,"M");code.addData("cleango-admin:"+d.id+":"+d.scan);code.make();setImage(code.createDataURL(5,20));setNow(Date.now());setQ(d);}catch(e){setError(e instanceof Error?e.message:"Ошибка");}finally{startLock.current=false;setBusy(false);}},[pair]);
 useEffect(()=>{if(autoStart){const timer=window.setTimeout(()=>void start(),0);return()=>window.clearTimeout(timer);}},[autoStart,start]);
 useEffect(()=>{if(!q)return;let alive=true,locked=false;const timer=window.setInterval(()=>setNow(Date.now()),1000);const poll=async()=>{if(!alive||locked||Date.now()>=q.expiresAt)return;locked=true;try{const d=await request(pair?"pair-consume":"consume",{id:q.id,browser:q.browser});if(alive&&(d.status==="approved"||d.status==="paired")){setDone(true);setQ(null);await callback.current?.();}}catch(e){if(alive){setError(e instanceof Error?e.message:"Ошибка входа");setQ(null);}}finally{locked=false;}};const p=window.setInterval(()=>void poll(),2000);return()=>{alive=false;window.clearInterval(timer);window.clearInterval(p);};},[q,pair]);
 const expired=!!q&&now>=q.expiresAt;
 const seconds=q?Math.max(0,Math.ceil((q.expiresAt-now)/1000)):0;
 if(compact)return <section className="cga-qr-compact" aria-label="Вход по QR-коду">
 <div className="cga-qr-square">{q&&!expired?<img src={image} alt="Одноразовый QR-код CleanGo"/>:<div className="cga-qr-placeholder"><QrCode size={32}/><span>{busy?"Создаём QR…":expired?"QR-код истёк":done?"Вход подтверждён":"QR-код недоступен"}</span></div>}</div>
 <div className="cga-qr-help"><strong>Отсканируйте в приложении CleanGo</strong><span>Профиль → Вход в Admin</span></div>
 {q&&!expired&&<div className="cga-qr-verify"><span>Код проверки</span><strong>{q.code.slice(0,3)} {q.code.slice(3)}</strong></div>}
 <div className="cga-qr-progress" aria-hidden="true"><div style={{width:(seconds/120*100)+"%"}}/></div>
 <div className="cga-qr-controls"><span>{q&&!expired?"Действует ещё "+String(Math.floor(seconds/60)).padStart(2,"0")+":"+String(seconds%60).padStart(2,"0"):expired?"Срок действия истёк":busy?"Подготавливаем…":""}</span><button type="button" disabled={busy||done} onClick={()=>void start()}><RefreshCw size={14}/> Обновить QR</button></div>
 {error&&<p role="alert" className="cga-error">{error}</p>}
 </section>;
 return <div className="space-y-3" style={{marginTop:16}}>{!q&&!done&&<button type="button" className="cga-secondary" disabled={busy} onClick={()=>void start()}><QrCode size={18}/> {busy?"Создаём QR…":pair?"Привязать телефон":"Войти по QR-коду"}</button>}{q&&<div style={{textAlign:"center"}}>{!expired&&<><img src={image} alt="Одноразовый QR-код CleanGo" style={{width:220,height:220,margin:"0 auto",borderRadius:12,background:"white"}}/><p>Код проверки: <strong>{q.code}</strong></p><small>Откройте CleanGo на телефоне → Профиль → Вход в Admin. Сравните код на обоих экранах.</small><p>Осталось {Math.max(0,Math.ceil((q.expiresAt-now)/1000))} сек.</p></>}{expired&&<p>QR-код истёк.</p>}<button type="button" className="cga-secondary" onClick={()=>void start()} disabled={busy}><RefreshCw size={16}/> Новый QR</button></div>}{done&&<p><Smartphone size={18}/> {pair?"Телефон привязан.":"Вход подтверждён."}</p>}{error&&<p role="alert" className="cga-error">{error}</p>}</div>;
}
