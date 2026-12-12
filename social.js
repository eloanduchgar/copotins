import { db } from "./firebase-config.js";
import {
  doc, getDoc, setDoc, collection, query, where, onSnapshot,
  addDoc, updateDoc, deleteDoc, serverTimestamp, runTransaction
} from "https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js";

const G = "copotins";
const root = (path) => collection(db, "groups", G, ...path);
const ref = (path) => doc(db, "groups", G, ...path);
const $ = (id) => document.getElementById(id);
let me = null, myName = "", currentUsername = "", stopFns = [];
const cleanUsername = value => value.trim().toLowerCase().replace(/^@/, "");
const validUsername = value => /^[a-z0-9._]{3,20}$/.test(value);
const show = (id, value) => { const el=$(id); if(el) el.textContent=value; };

function stopAll(){ stopFns.forEach(fn=>fn()); stopFns=[]; }
function row(text, cls="social-row"){ const el=document.createElement("div");el.className=cls;el.textContent=text;return el; }
function userLabel(data){ return `@${data.username || "pseudo à définir"}`; }

async function reserveUsername(username){
  const usernameRef=ref(["usernames", username]);
  const memberRef=ref(["members", me]);
  await runTransaction(db, async tx=>{
    const existing=await tx.get(usernameRef);
    if(existing.exists() && existing.data().uid!==me) throw new Error("Ce pseudo est déjà utilisé.");
    const old=await tx.get(memberRef);
    const oldUsername=old.data()?.usernameLower;
    tx.set(usernameRef,{uid:me, username, createdAt:serverTimestamp()});
    tx.set(memberRef,{name:myName,availability:old.data()?.availability||{},updatedAt:serverTimestamp(),username,usernameLower:username,profileUpdatedAt:serverTimestamp()},{merge:true});
    if(oldUsername && oldUsername!==username){
      const oldRef=ref(["usernames",oldUsername]);
      tx.delete(oldRef);
    }
  });
  currentUsername=username;
  show("socialCurrentUsername",`@${username}`);
}

function watchSocial(){
  stopAll();
  const incoming=query(root(["friendRequests"]),where("recipientUid","==",me),where("status","==","pending"));
  const outgoing=query(root(["friendRequests"]),where("senderUid","==",me),where("status","==","pending"));
  const friends=query(root(["friendships"]),where("participants","array-contains",me));
  stopFns.push(onSnapshot(incoming,s=>renderRequests("incomingRequests",s.docs,true),e=>console.error(e)));
  stopFns.push(onSnapshot(outgoing,s=>renderRequests("outgoingRequests",s.docs,false),e=>console.error(e)));
  stopFns.push(onSnapshot(friends,s=>renderFriends(s.docs),e=>console.error(e)));
}
function renderRequests(id,docs,incoming){
  const el=$(id); if(!el)return; el.innerHTML="";
  if(!docs.length){el.append(row(incoming?"Aucune demande reçue.":"Aucune demande en attente."));return;}
  docs.forEach(d=>{
    const x=d.data(); const line=document.createElement("div");line.className="social-row social-row-actions";
    const label=document.createElement("span");label.textContent=`@${x.senderUsername||"pseudo à définir"}`;
    line.append(label);
    if(incoming){
      const accept=document.createElement("button");accept.className="button primary";accept.textContent="Accepter";accept.addEventListener("click",()=>acceptRequest(d.id,x).catch(e=>alert(e.message)));
      const decline=document.createElement("button");decline.className="button secondary";decline.textContent="Refuser";decline.addEventListener("click",()=>updateDoc(d.ref,{status:"declined",updatedAt:serverTimestamp()}).catch(console.error));
      line.append(accept,decline);
    }
    el.append(line);
  });
}
function renderFriends(docs){
  const el=$("friendsList"); if(!el)return;el.innerHTML="";
  if(!docs.length){el.append(row("Tu n'as pas encore d'amis sur Copotins."));return;}
  docs.forEach(d=>{const x=d.data();const friendId=x.participants.find(id=>id!==me);const username=x.usernames?.[friendId]||"pseudo à définir";el.append(row(`@${username}`));});
}

async function acceptRequest(requestId,data){
  const requestRef=ref(["friendRequests",requestId]);
  const a=[data.senderUid, data.recipientUid].sort();
  const friendshipRef=ref(["friendships",`${a[0]}_${a[1]}`]);
  await runTransaction(db,async tx=>{
    const req=await tx.get(requestRef);
    if(!req.exists()||req.data().recipientUid!==me||req.data().status!=="pending")throw new Error("Cette demande n'est plus disponible.");
    tx.update(requestRef,{status:"accepted",updatedAt:serverTimestamp()});
    tx.set(friendshipRef,{
      participants:a,
      names:{[data.senderUid]:data.senderName||"Membre",[data.recipientUid]:data.recipientName||"Membre"},
      usernames:{[data.senderUid]:data.senderUsername||"",[data.recipientUid]:data.recipientUsername||""},
      createdAt:serverTimestamp()
    });
  });
}

async function searchAndSend(){
  const input=$("friendSearchInput"), status=$("friendSearchStatus");
  const username=cleanUsername(input.value);
  if(!validUsername(username)){status.textContent="Pseudo invalide : 3 à 20 caractères (lettres, chiffres, point ou tiret bas).";return;}
  status.textContent="Recherche…";
  try{
    const usernameSnap=await getDoc(ref(["usernames",username]));
    if(!usernameSnap.exists()){status.textContent="Aucun membre ne possède ce pseudo.";return;}
    const targetUid=usernameSnap.data().uid;
    if(targetUid===me){status.textContent="Tu ne peux pas t'ajouter toi-même.";return;}
    const targetSnap=await getDoc(ref(["members",targetUid]));
    if(!targetSnap.exists()){status.textContent="Ce profil n'est pas disponible.";return;}
    const target=targetSnap.data();
    const ids=[me,targetUid].sort();
    const friendship=await getDoc(ref(["friendships",`${ids[0]}_${ids[1]}`]));
    if(friendship.exists()){status.textContent="Vous êtes déjà amis.";return;}
    const requestId=`${me}_${targetUid}`;
    const requestRef=ref(["friendRequests",requestId]);
    const old=await getDoc(requestRef);
    if(old.exists() && old.data().status==="pending"){status.textContent="Une demande est déjà en attente.";return;}
    if(old.exists() && old.data().status==="declined" && old.data().senderUid===me) await deleteDoc(requestRef);
    await setDoc(requestRef,{
      senderUid:me,recipientUid:targetUid,status:"pending",
      senderName:currentUsername,
      senderUsername:currentUsername,
      recipientName:target.name||"Membre",recipientUsername:target.username||"",
      createdAt:serverTimestamp(),updatedAt:serverTimestamp()
    });
    status.textContent=`Demande envoyée à @${target.username||username} ✓`;
    input.value="";
  }catch(e){console.error(e);status.textContent=e.message||"Impossible d'envoyer la demande.";}
}

export async function initializeSocial(user, displayName){
  me=user.uid;myName=displayName;
  const memberSnap=await getDoc(ref(["members",me]));
  const saved=memberSnap.data()?.usernameLower || memberSnap.data()?.username || "";
  currentUsername=saved;
  if(saved){show("socialCurrentUsername",`@${saved}`);$("usernameInput").value=saved;window.copotinsProfile={username:saved};}
  else{
    document.body.classList.add("username-required");
    $("usernameSetup").classList.add("username-gate");
    const suggested=cleanUsername(displayName.normalize("NFD").replace(/[\u0300-\u036f]/g,"").replace(/[^a-zA-Z0-9._]/g,".").replace(/\.+/g,".").replace(/^\.|\.$/g,"").slice(0,20));
    $("usernameInput").value=validUsername(suggested)?suggested:"copotin";
    $("usernameSetup").classList.remove("hidden");
  }
  $("saveUsernameButton").onclick=async()=>{
    const value=cleanUsername($("usernameInput").value);
    const status=$("usernameStatus");
    if(!validUsername(value)){status.textContent="3 à 20 caractères : lettres minuscules, chiffres, points et tirets bas.";return;}
    try{await reserveUsername(value);status.textContent="Pseudo enregistré ✓";$("usernameSetup").classList.add("hidden");$("usernameSetup").classList.remove("username-gate");document.body.classList.remove("username-required");window.copotinsProfile={username:value};document.dispatchEvent(new CustomEvent("copotins-username-ready",{detail:{username:value}}));}
    catch(e){status.textContent=e.message||"Impossible d'enregistrer ce pseudo.";}
  };
  $("sendFriendRequest").onclick=searchAndSend;
  watchSocial();
  if(!saved) await new Promise(resolve=>document.addEventListener("copotins-username-ready",resolve,{once:true}));
}
