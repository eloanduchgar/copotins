import { db } from "./firebase-config.js";
import {
  doc, getDoc, setDoc, collection, query, where, onSnapshot,
  addDoc, updateDoc, deleteDoc, serverTimestamp, runTransaction
} from "https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js";

const G = "copotins";
const root = (path) => collection(db, "groups", G, ...path);
const ref = (path) => doc(db, "groups", G, ...path);
const $ = (id) => document.getElementById(id);
let me = null, myName = "", currentUsername = "", stopFns = [], directoryMembers = [], knownFriends = new Set(), pendingOutgoing = new Set();
// Pseudos libres : espaces, accents, majuscules, ponctuation et caractères Unicode.
// 100 caractères maximum ; la clé Firestore est encodée pour accepter les caractères spéciaux.
const cleanUsername = value => String(value ?? "").normalize("NFC").trim().replace(/^@/, "");
const usernameKey = value => encodeURIComponent(cleanUsername(value).toLocaleLowerCase("fr"));
const validUsername = value => {
  const v = cleanUsername(value);
  return [...v].length >= 1 && [...v].length <= 100 && !/[\\u0000-\\u001F\\u007F]/u.test(v);
};
const show = (id, value) => { const el=$(id); if(el) el.textContent=value; };

function stopAll(){ stopFns.forEach(fn=>fn()); stopFns=[]; }
function row(text, cls="social-row"){ const el=document.createElement("div");el.className=cls;el.textContent=text;return el; }
function userLabel(data){ return `@${data.username || "pseudo à définir"}`; }

async function reserveUsername(username){
  const usernameRef=ref(["usernames", usernameKey(username)]);
  const memberRef=ref(["members", me]);
  await runTransaction(db, async tx=>{
    const existing=await tx.get(usernameRef);
    if(existing.exists() && existing.data().uid!==me) throw new Error("Ce pseudo est déjà utilisé.");
    const old=await tx.get(memberRef);
    const oldUsername=old.data()?.usernameLower;
    tx.set(usernameRef,{uid:me, username, usernameKey:usernameKey(username), createdAt:serverTimestamp()});
    tx.set(memberRef,{name:myName,availability:old.data()?.availability||{},updatedAt:serverTimestamp(),username,usernameLower:usernameKey(username),profileUpdatedAt:serverTimestamp()},{merge:true});
    if(oldUsername && oldUsername!==username){
      const oldRef=ref(["usernames",usernameKey(oldUsername)]);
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
  const members=collection(db,"groups",G,"members");
  stopFns.push(onSnapshot(incoming,s=>renderRequests("incomingRequests",s.docs,true),e=>console.error(e)));
  stopFns.push(onSnapshot(outgoing,s=>renderRequests("outgoingRequests",s.docs,false),e=>console.error(e)));
  stopFns.push(onSnapshot(friends,s=>{
    knownFriends=new Set(s.docs.map(d=>d.data().participants.find(uid=>uid!==me)));
    renderFriends(s.docs); renderMemberDirectory();
  },e=>console.error(e)));
  stopFns.push(onSnapshot(members,s=>{
    directoryMembers=s.docs.map(d=>({uid:d.id,...d.data()})).filter(x=>x.uid!==me && x.username);
    renderMemberDirectory();
  },e=>console.error(e)));
}
function renderRequests(id,docs,incoming){
  const el=$(id); if(!el)return; el.innerHTML="";
  if(!incoming) pendingOutgoing=new Set(docs.map(d=>d.data().recipientUid));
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
function renderMemberDirectory(){
  const el=$("memberDirectory"); if(!el)return;
  const filter=($("memberSearchInput")?.value||"").trim().toLocaleLowerCase("fr");
  el.innerHTML="";
  const list=directoryMembers.filter(x=>String(x.username||"").toLocaleLowerCase("fr").includes(filter));
  if(!list.length){el.append(row(filter?"Aucun membre ne correspond.":"Aucun autre membre avec un pseudo pour le moment."));return;}
  list.forEach(member=>{
    const line=document.createElement("div");line.className="member-directory-row";
    const avatar=document.createElement("span");avatar.className="member-avatar";avatar.textContent=[...member.username][0]?.toUpperCase()||"?";
    const label=document.createElement("strong");label.textContent=`@${member.username}`;
    const action=document.createElement("button");action.type="button";action.className="button small";
    if(knownFriends.has(member.uid)){action.textContent="Déjà amis";action.disabled=true;}
    else if(pendingOutgoing.has(member.uid)){action.textContent="Demande envoyée";action.disabled=true;}
    else {action.textContent="Ajouter";action.classList.add("primary");action.addEventListener("click",()=>sendFriendRequestTo(member,action));}
    line.append(avatar,label,action);el.append(line);
  });
}
async function sendFriendRequestTo(target,button){
  button.disabled=true;button.textContent="Envoi…";
  try{
    const requestId=`${me}_${target.uid}`,requestRef=ref(["friendRequests",requestId]);
    const old=await getDoc(requestRef);
    if(old.exists() && old.data().status==="pending")throw new Error("Demande déjà envoyée.");
    if(old.exists())await deleteDoc(requestRef);
    await setDoc(requestRef,{
      senderUid:me,recipientUid:target.uid,status:"pending",
      senderName:currentUsername,senderUsername:currentUsername,
      recipientName:target.name||"Membre",recipientUsername:target.username||"",
      createdAt:serverTimestamp(),updatedAt:serverTimestamp()
    });
    pendingOutgoing.add(target.uid);button.textContent="Demande envoyée";
  }catch(e){button.disabled=false;button.textContent="Ajouter";alert(e.message||"Impossible d'envoyer la demande.");}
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
  if(!validUsername(username)){status.textContent="Pseudo invalide : entre 1 et 100 caractères. Les espaces, accents, signes et emojis sont autorisés.";return;}
  status.textContent="Recherche…";
  try{
    const usernameSnap=await getDoc(ref(["usernames",usernameKey(username)]));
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
  const saved=memberSnap.data()?.username || "";
  currentUsername=saved;
  if(saved){show("socialCurrentUsername",`@${saved}`);$("usernameInput").value=saved;window.copotinsProfile={username:saved};}
  else{
    document.body.classList.add("username-required");
    $("usernameSetup").classList.add("username-gate");
    const suggested=cleanUsername(displayName.normalize("NFD").replace(/[\u0300-\u036f]/g,"").replace(/[^a-zA-Z0-9._]/g,".").replace(/\.+/g,".").replace(/^\.|\.$/g,"").slice(0,20));
    $("usernameInput").value=validUsername(suggested)?suggested:"copotin";
    $("usernameSetup").classList.remove("hidden");
  }
  const editUsernameButton=$("editUsernameButton");
  if(editUsernameButton){
    editUsernameButton.onclick=()=>{
      $("usernameInput").value=currentUsername;
      $("usernameStatus").textContent="Tu peux choisir un nouveau pseudo (100 caractères maximum).";
      $("usernameSetup").classList.remove("hidden");
      $("usernameSetup").classList.remove("username-gate");
      $("usernameInput").focus();
    };
  }
  $("saveUsernameButton").onclick=async()=>{
    const value=cleanUsername($("usernameInput").value);
    const status=$("usernameStatus");
    if(!validUsername(value)){status.textContent="Entre 1 et 100 caractères. Espaces, accents, ponctuation et emojis autorisés.";return;}
    try{await reserveUsername(value);status.textContent="Pseudo enregistré ✓";$("usernameSetup").classList.add("hidden");$("usernameSetup").classList.remove("username-gate");document.body.classList.remove("username-required");window.copotinsProfile={username:value};document.dispatchEvent(new CustomEvent("copotins-username-ready",{detail:{username:value}}));}
    catch(e){status.textContent=e.message||"Impossible d'enregistrer ce pseudo.";}
  };
  $("memberSearchInput").addEventListener("input",renderMemberDirectory);
  watchSocial();
  if(!saved) await new Promise(resolve=>document.addEventListener("copotins-username-ready",resolve,{once:true}));
}
