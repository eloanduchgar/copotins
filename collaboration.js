import {db} from "./firebase-config.js";
import {
  collection,doc,addDoc,setDoc,getDoc,getDocs,onSnapshot,query,where,orderBy,
  serverTimestamp
} from "https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js";

const ROOT=["groups","copotins"];
const c=(...p)=>collection(db,...ROOT,...p);
const d=(...p)=>doc(db,...ROOT,...p);
const $=id=>document.getElementById(id);
let me=null,myName="",myUsername="",friends=[],groups=[],selectedGroup=null,selectedChatType=null,selectedChatId=null;
let stops=[],messageStop=null,privateEventStops=[];
const esc=s=>String(s||"").slice(0,1000);

function stopAll(){stops.forEach(x=>x());stops=[];if(messageStop)messageStop();messageStop=null;privateEventStops.forEach(x=>x());privateEventStops=[];}
function status(id,msg){if($(id))$(id).textContent=msg;}
function renderFriendChoices(){
 const el=$("privateGroupFriendChoices");el.innerHTML="";
 if(!friends.length){el.textContent="Ajoute d'abord des amis pour créer un groupe privé.";return;}
 friends.forEach(f=>{
  const label=document.createElement("label");label.className="private-friend-choice";
  const cb=document.createElement("input");cb.type="checkbox";cb.value=f.uid;
  const span=document.createElement("span");span.textContent=`@${f.username || "pseudo à définir"}`;
  label.append(cb,span);el.append(label);
 });
}
function renderGroups(){
 const el=$("privateGroupsList");el.innerHTML="";
 if(!groups.length){el.append(Object.assign(document.createElement("p"),{className:"empty",textContent:"Tu ne fais partie d'aucun groupe privé."}));}
 groups.forEach(g=>{
  const b=document.createElement("button");b.type="button";b.className="social-row group-select"+(selectedGroup===g.id?" selected":"");
  b.textContent=`${g.name} · ${g.memberIds.length} membres`;
  b.addEventListener("click",()=>selectGroup(g));el.append(b);
 });
 const select=$("eventAudience");
 if(select){
  const keep=select.value;select.innerHTML='<option value="public">Tout le monde</option>';
  groups.forEach(g=>{const o=document.createElement("option");o.value=g.id;o.textContent=`Groupe privé : ${g.name}`;select.append(o);});
  if([...select.options].some(o=>o.value===keep))select.value=keep;
 }
}
function openChatShell(title,subtitle,avatar){
 $("privateChatTitle").textContent=title;
 $("privateChatSubtitle").textContent=subtitle;
 $("privateChatAvatar").textContent=avatar||"C";
 $("privateChatInput").disabled=false;$("privateChatForm").querySelector("button").disabled=false;
}
function renderMessages(snap){
 const el=$("privateChatMessages");el.innerHTML="";
 if(snap.empty){el.append(Object.assign(document.createElement("p"),{className:"empty",textContent:"Aucun message pour le moment. Dis bonjour !"}));return;}
 snap.docs.forEach(ds=>{
  const m=ds.data(),bubble=document.createElement("article");
  bubble.className="chat-message"+(m.senderUid===me?" mine":"");
  const author=document.createElement("strong");author.textContent=m.senderUid===me?"Toi":`@${m.senderUsername||"membre"}`;
  const body=document.createElement("p");body.textContent=m.text||"";
  const time=document.createElement("small");time.textContent=m.createdAt?.toDate?m.createdAt.toDate().toLocaleTimeString("fr-FR",{hour:"2-digit",minute:"2-digit"}):"";
  bubble.append(author,body,time);el.append(bubble);
 });
 el.scrollTop=el.scrollHeight;
}
function selectGroup(g){
 selectedGroup=g.id;selectedChatType="group";selectedChatId=g.id;renderGroups();
 openChatShell(g.name,`${g.memberIds.length} membres · groupe privé`,g.name.slice(0,1).toUpperCase());
 if(messageStop)messageStop();
 const q=query(c("privateGroups",g.id,"messages"),orderBy("createdAt","asc"));
 messageStop=onSnapshot(q,renderMessages,e=>{console.error(e);status("privateChatStatus","Impossible de charger cette discussion.");});
}
function selectFriend(friend){
 selectedGroup=null;selectedChatType="direct";
 const pair=[me,friend.uid].sort();selectedChatId=pair.join("_");
 renderGroups();renderChatFriends();
 openChatShell(`@${friend.username}`,"Discussion privée",friend.username.slice(0,1).toUpperCase());
 const chatRef=d("directChats",selectedChatId);
 setDoc(chatRef,{participants:pair,updatedAt:serverTimestamp()},{merge:true}).catch(e=>{console.error(e);status("privateChatStatus","Impossible d'ouvrir cette conversation.");});
 if(messageStop)messageStop();
 const q=query(c("directChats",selectedChatId,"messages"),orderBy("createdAt","asc"));
 messageStop=onSnapshot(q,renderMessages,e=>{console.error(e);status("privateChatStatus","Impossible de charger cette discussion.");});
}
function renderChatFriends(){
 const el=$("chatFriendList");if(!el)return;el.innerHTML="";
 if(!friends.length){el.textContent="Ajoute des amis pour démarrer une discussion.";return;}
 friends.forEach(f=>{
  const b=document.createElement("button");b.type="button";b.className="chat-contact"+(selectedChatType==="direct"&&selectedChatId===[me,f.uid].sort().join("_")?" active":"");
  const av=document.createElement("span");av.className="member-avatar";av.textContent=[...f.username][0]?.toUpperCase()||"?";
  const name=document.createElement("strong");name.textContent=`@${f.username}`;
  b.append(av,name);b.addEventListener("click",()=>selectFriend(f));el.append(b);
 });
}
async function createGroup(e){
 e.preventDefault();const name=esc($("privateGroupName").value).trim();
 if(name.length<2){status("privateGroupStatus","Le nom doit contenir au moins 2 caractères.");return;}
 const selected=[...$("privateGroupFriendChoices").querySelectorAll("input:checked")].map(x=>x.value);
 if(!selected.length){status("privateGroupStatus","Choisis au moins un ami.");return;}
 try{
  const memberIds=[...new Set([me,...selected])];
  const created=await addDoc(c("privateGroups"),{name,ownerUid:me,memberIds,createdAt:serverTimestamp(),updatedAt:serverTimestamp()});
  $("privateGroupForm").reset();status("privateGroupStatus","Groupe créé ✓");
  const snap=await getDoc(created);selectGroup({id:created.id,...snap.data()});
 }catch(e){console.error(e);status("privateGroupStatus","Création impossible. Vérifie les règles Firestore.");}
}
async function sendMessage(e){
 e.preventDefault();if(!selectedChatType||!selectedChatId)return;
 const input=$("privateChatInput"),text=input.value.trim();if(!text)return;
 try{
  const path=selectedChatType==="direct"?c("directChats",selectedChatId,"messages"):c("privateGroups",selectedChatId,"messages");
  const messageRef=await addDoc(path,{senderUid:me,senderUsername:myUsername,text,createdAt:serverTimestamp()});
  if(selectedChatType==="direct"){
   const recipientId=selectedChatId.split("_").find(id=>id!==me);
   await window.copotinsCreateNotification?.(recipientId,{title:"Nouveau message",message:`@${myUsername||"Un membre"} t'a envoyé un message.`,type:"message",chatId:selectedChatId,messageId:messageRef.id,chatType:"direct"});
  }else{
   const group=groups.find(g=>g.id===selectedGroup);
   await Promise.all((group?.memberIds||[]).filter(id=>id!==me).map(id=>window.copotinsCreateNotification?.(id,{title:"Nouveau message de groupe",message:`@${myUsername||"Un membre"} a écrit dans « ${group?.name||"un groupe"} ».`,type:"group_message",chatId:selectedChatId,messageId:messageRef.id,chatType:"group"}).catch(console.error)));
  }
  input.value="";status("privateChatStatus","");
 }catch(e){console.error(e);status("privateChatStatus","Envoi impossible. Vérifie les règles Firestore.");}
}
function watchPrivateEvents(callback){
 privateEventStops.forEach(x=>x());privateEventStops=[];
 const collected=new Map();
 groups.forEach(g=>{
  const q=query(c("privateGroups",g.id,"events"),orderBy("date","asc"));
  const stop=onSnapshot(q,snap=>{
   for(const [id,event] of collected)if(event.groupId===g.id)collected.delete(id);
   snap.docs.forEach(ds=>collected.set(ds.id,{id:ds.id,...ds.data(),groupId:g.id,private:true}));
   callback([...collected.values()]);
  },e=>console.error("Événements privés",e));
  privateEventStops.push(stop);
 });
 callback([...collected.values()]);
}
export function getPrivateEventCollection(groupId){return c("privateGroups",groupId,"events");}
export function getPrivateEventDoc(groupId,eventId){return d("privateGroups",groupId,"events",eventId);}
export function getSelectedAudience(){return $("eventAudience")?.value||"public";}
export function initializePrivateGroups(user,name,username,onPrivateEvents){
 me=user.uid;myName=name;myUsername=username||"";
 stopAll();
 $("privateGroupForm").addEventListener("submit",createGroup);
 $("privateChatForm").addEventListener("submit",sendMessage);
 const fq=query(c("friendships"),where("participants","array-contains",me));
 stops.push(onSnapshot(fq,async snap=>{
  const next=[];
  for(const fs of snap.docs){
   const f=fs.data(),friendUid=f.participants.find(x=>x!==me);
   const member=await getDoc(d("members",friendUid));
   if(member.exists())if(member.data().username)next.push({uid:friendUid,username:member.data().username});
  }
  friends=next;renderFriendChoices();renderChatFriends();
 }));
 const gq=query(c("privateGroups"),where("memberIds","array-contains",me));
 stops.push(onSnapshot(gq,snap=>{
  groups=snap.docs.map(ds=>({id:ds.id,...ds.data()}));
  renderGroups();watchPrivateEvents(onPrivateEvents);
  if(selectedGroup&&!groups.some(g=>g.id===selectedGroup)){selectedGroup=null;selectedChatType=null;selectedChatId=null;messageStop?.();messageStop=null;}
 }));
}
