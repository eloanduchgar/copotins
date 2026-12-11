import { auth, db } from "./firebase-config.js";
import { onAuthStateChanged, signOut } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-auth.js";
import {
  doc, setDoc, onSnapshot, collection, serverTimestamp, addDoc,
  query, orderBy
} from "https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js";

const GROUP_ID = "copotins";
const FIRST_MONTH = new Date(2026, 8, 1); // septembre 2026
const LAST_MONTH = new Date(2027, 7, 1);  // août 2027
const holidays = [
  { start:"2026-10-17", end:"2026-11-01", name:"Toussaint" },
  { start:"2026-12-19", end:"2027-01-03", name:"Noël" },
  { start:"2027-02-06", end:"2027-02-21", name:"Hiver" },
  { start:"2027-04-03", end:"2027-04-18", name:"Printemps" },
  { start:"2027-07-03", end:"2027-08-31", name:"Été" }
];

const $ = id => document.getElementById(id);
const dateKey = d => `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,"0")}-${String(d.getDate()).padStart(2,"0")}`;
const parseKey = key => { const [y,m,d]=key.split("-").map(Number); return new Date(y,m-1,d); };
const sameDay = (a,b) => a.getFullYear()===b.getFullYear() && a.getMonth()===b.getMonth() && a.getDate()===b.getDate();
const isHoliday = key => holidays.find(h => key>=h.start && key<=h.end);
const monthFmt = new Intl.DateTimeFormat("fr-FR",{month:"long",year:"numeric"});
const dateFmt = new Intl.DateTimeFormat("fr-FR",{weekday:"long",day:"numeric",month:"long",year:"numeric"});
let currentMonth = new Date(2026, 11, 1);
let uid = null, myName = "", myAvailability = {}, people = [], events = [], eventUnsubscribers = new Map(), deferredInstallPrompt = null;
let saving = false;

function setMessage(message, error=false) {
  $("saveStatus").textContent = message;
  $("saveStatus").style.color = error ? "#c14e58" : "";
}
function memberRef(id) { return doc(db,"groups",GROUP_ID,"members",id); }

async function setAvailability(key, status) {
  if (!uid || !myName) { setMessage("Ton compte ne contient pas de nom de profil. Déconnecte-toi puis reconnecte-toi.",true); return; }
  myAvailability = {...myAvailability};
  if (status) myAvailability[key] = status; else delete myAvailability[key];
  renderCalendar();
  saving = true; setMessage("Enregistrement…");
  try {
    await setDoc(memberRef(uid), {name:myName, availability:myAvailability, updatedAt:serverTimestamp()}, {merge:true});
    setMessage("Disponibilités enregistrées ✓");
  } catch(e) {
    setMessage("Erreur d'enregistrement. Vérifie les règles Firestore.",true);
    console.error(e);
  } finally { saving = false; }
}

function renderCalendar() {
  const year=currentMonth.getFullYear(), month=currentMonth.getMonth();
  $("monthLabel").textContent=monthFmt.format(currentMonth);
  const first=new Date(year,month,1), days=new Date(year,month+1,0).getDate();
  const offset=(first.getDay()+6)%7;
  const root=$("calendar"); root.innerHTML="";
  for(let i=0;i<offset;i++){const blank=document.createElement("div");blank.className="day empty";root.append(blank);}
  const today=new Date();
  for(let n=1;n<=days;n++){
    const d=new Date(year,month,n), key=dateKey(d), holiday=isHoliday(key);
    const status=myAvailability[key]||"";
    const button=document.createElement("button");
    button.type="button"; button.className="day";
    if(status) button.classList.add(status);
    if(holiday) button.classList.add("holiday");
    if(sameDay(d,today)) button.classList.add("today");
    const number=document.createElement("span");number.className="num";number.textContent=n;
    const label=document.createElement("span");label.className="status";
    label.textContent=status==="available"?"Dispo":status==="unavailable"?"Pas dispo":holiday?holiday.name:"";
    button.append(number,label);
    button.title=`${dateFmt.format(d)}${holiday?" · Vacances "+holiday.name:""} · ${status==="available"?"Disponible":status==="unavailable"?"Indisponible":"Non renseigné"}`;
    button.addEventListener("click",()=>{
      const next=status===""?"available":status==="available"?"unavailable":"";
      setAvailability(key,next);
    });
    root.append(button);
  }
  $("prevMonth").disabled=sameDay(currentMonth,FIRST_MONTH);
  $("nextMonth").disabled=sameDay(currentMonth,LAST_MONTH);
}
function renderGroup() {
  const count=people.length;
  $("memberCount").textContent=count;
  const common=[];
  if(count>0){
    const keys=new Set();
    people.forEach(p=>Object.entries(p.availability||{}).forEach(([k,v])=>{if(v==="available")keys.add(k);}));
    [...keys].sort().forEach(k=>{
      if(people.every(p=>p.availability?.[k]==="available")) common.push(k);
    });
  }
  $("commonCount").textContent=common.length;
  const commonRoot=$("commonDates"); commonRoot.innerHTML="";
  if(!common.length){
    const p=document.createElement("p");p.className="empty";
    p.textContent=count?"Pas encore de date où tout le monde est disponible.":"Inscrivez-vous pour faire apparaître les dates communes.";
    commonRoot.append(p);
  } else {
    common.forEach(k=>{
      const item=document.createElement("div");item.className="common-date";
      const strong=document.createElement("strong");strong.textContent=dateFmt.format(parseKey(k));
      const span=document.createElement("span");span.textContent="TOUS DISPONIBLES";
      item.append(strong,span);commonRoot.append(item);
    });
  }
  const membersRoot=$("members");membersRoot.innerHTML="";
  if(!count){const p=document.createElement("p");p.className="empty";p.textContent="Aucun membre pour le moment.";membersRoot.append(p);}
  people.slice().sort((a,b)=>(a.name||"").localeCompare(b.name||"","fr")).forEach(p=>{
    const tag=document.createElement("span");tag.className="member";tag.textContent=(p.name||"Membre")+(p.id===uid?" · toi":"");membersRoot.append(tag);
  });
}

const eventsCollection = () => collection(db,"groups",GROUP_ID,"events");
const eventDateLabel = (date, time) => {
  if(!date) return "Date à définir";
  const [y,m,d]=date.split("-").map(Number);
  const label=new Intl.DateTimeFormat("fr-FR",{weekday:"long",day:"numeric",month:"long",year:"numeric"}).format(new Date(y,m-1,d));
  return time ? `${label} · ${time}` : label;
};
function safeText(tag, className, value) {
  const node=document.createElement(tag);
  if(className) node.className=className;
  node.textContent=value || "";
  return node;
}
function responseLabel(status) {
  return status==="present"?"Présent":status==="absent"?"Absent":status==="ask"?"Je dois demander":"Pas encore répondu";
}
async function answerEvent(eventId,status) {
  try {
    await setDoc(doc(db,"groups",GROUP_ID,"events",eventId,"responses",uid),{
      uid, name:myName, status, updatedAt:serverTimestamp()
    });
  } catch(error) {
    console.error(error);
    setMessage("Impossible d’enregistrer ta réponse à cet événement.",true);
  }
}
function subscribeEventResponses(eventId, card) {
  const responseBox=card.querySelector(".event-responses");
  const responseQuery=collection(db,"groups",GROUP_ID,"events",eventId,"responses");
  const unsub=onSnapshot(responseQuery,snapshot=>{
    const rows=snapshot.docs.map(d=>d.data());
    responseBox.innerHTML="";
    const counts={present:0,absent:0,ask:0};
    rows.forEach(r=>{if(counts[r.status]!==undefined)counts[r.status]++;});
    const summary=safeText("p","response-summary",
      `${counts.present} présent${counts.present>1?"s":""} · ${counts.absent} absent${counts.absent>1?"s":""} · ${counts.ask} à confirmer`);
    responseBox.append(summary);
    if(rows.length){
      const names=safeText("p","response-names",
        rows.sort((a,b)=>(a.name||"").localeCompare(b.name||"","fr"))
          .map(r=>`${r.name||"Membre"} : ${responseLabel(r.status)}`).join("  •  "));
      responseBox.append(names);
    }
  },error=>console.error("Réponses événement",error));
  eventUnsubscribers.set(eventId,unsub);
}
function renderEvents() {
  const root=$("eventsList");
  if(!root) return;
  root.innerHTML="";
  if(!events.length){
    root.append(safeText("p","empty","Aucun événement pour le moment. Crée le premier !"));
    return;
  }
  const sorted=events.slice().sort((a,b)=>(a.date||"9999").localeCompare(b.date||"9999"));
  sorted.forEach(event=>{
    const card=document.createElement("article");card.className="event-card";
    const top=document.createElement("div");top.className="event-card-top";
    const info=document.createElement("div");info.className="event-info";
    info.append(safeText("p","event-date",eventDateLabel(event.date,event.time)));
    info.append(safeText("h3","event-title",event.title||"Événement"));
    if(event.place) info.append(safeText("p","event-place",`⌖ ${event.place}`));
    if(event.description) info.append(safeText("p","event-description",event.description));
    top.append(info);
    const mine=event.responses?.[uid];
    const actions=document.createElement("div");actions.className="rsvp-actions";
    [
      ["present","Présent"],["absent","Absent"],["ask","Je dois demander"]
    ].forEach(([status,label])=>{
      const btn=document.createElement("button");btn.type="button";btn.className=`rsvp-button ${status}`;
      if(mine===status)btn.classList.add("selected");
      btn.textContent=label;
      btn.addEventListener("click",()=>answerEvent(event.id,status));
      actions.append(btn);
    });
    card.append(top,actions);
    const responses=document.createElement("div");responses.className="event-responses";
    responses.append(safeText("p","response-summary","Chargement des réponses…"));
    card.append(responses);

    const album=document.createElement("div");album.className="event-album";
    const albumHead=document.createElement("div");albumHead.className="album-head";
    albumHead.append(safeText("h4","", "Album photo de la journée"));
    const uploadLabel=document.createElement("label");uploadLabel.className="button secondary upload-label";
    uploadLabel.textContent="＋ Ajouter des photos";
    const fileInput=document.createElement("input");fileInput.type="file";fileInput.accept="image/*";fileInput.multiple=true;fileInput.hidden=true;
    fileInput.addEventListener("change",()=>uploadEventPhotos(event.id,fileInput.files,album));
    uploadLabel.append(fileInput);albumHead.append(uploadLabel);album.append(albumHead);
    const gallery=document.createElement("div");gallery.className="photo-gallery";gallery.id=`gallery-${event.id}`;
    gallery.append(safeText("p","empty","Les photos de cette journée apparaîtront ici."));
    album.append(gallery);card.append(album);
    root.append(card);
    subscribeEventResponses(event.id,card);
    subscribeEventPhotos(event.id,gallery);
  });
}
async function createEvent(event) {
  event.preventDefault();
  const title=$("eventTitle").value.trim();
  const date=$("eventDate").value;
  if(!title||!date){$("eventFormMessage").textContent="Indique au minimum un nom et une date.";return;}
  try {
    await addDoc(eventsCollection(),{
      title, date, time:$("eventTime").value,
      place:$("eventPlace").value.trim(),
      description:$("eventDescription").value.trim(),
      createdBy:uid, createdByName:myName, createdAt:serverTimestamp()
    });
    $("eventForm").reset();$("eventForm").classList.add("hidden");
    $("eventFormMessage").textContent="";
  } catch(error) {
    console.error(error);$("eventFormMessage").textContent="Échec de la création. Vérifie les règles Firestore.";
  }
}
async function compressPhoto(file) {
  const bitmap = await createImageBitmap(file);
  const maxDimension = 1280;
  const scale = Math.min(1, maxDimension / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(bitmap.width * scale));
  canvas.height = Math.max(1, Math.round(bitmap.height * scale));
  const context = canvas.getContext("2d", { alpha: false });
  context.fillStyle = "#ffffff";
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();

  // Firestore document maximum is 1 MiB. Keep a safe margin for metadata.
  let quality = 0.78;
  let dataUrl = canvas.toDataURL("image/jpeg", quality);
  while (dataUrl.length > 880000 && quality > 0.35) {
    quality -= 0.08;
    dataUrl = canvas.toDataURL("image/jpeg", quality);
  }
  while (dataUrl.length > 880000 && canvas.width > 480) {
    const next = document.createElement("canvas");
    next.width = Math.round(canvas.width * 0.8);
    next.height = Math.round(canvas.height * 0.8);
    const ctx = next.getContext("2d", { alpha: false });
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, next.width, next.height);
    ctx.drawImage(canvas, 0, 0, next.width, next.height);
    canvas.width = next.width;
    canvas.height = next.height;
    const resized = document.createElement("canvas");
    resized.width = next.width;
    resized.height = next.height;
    resized.getContext("2d", { alpha: false }).drawImage(next, 0, 0);
    dataUrl = resized.toDataURL("image/jpeg", 0.55);
    if (dataUrl.length <= 880000) break;
    // Keep the resized canvas for the next reduction.
    canvas.width = resized.width;
    canvas.height = resized.height;
    canvas.getContext("2d", { alpha: false }).drawImage(resized, 0, 0);
  }
  if (dataUrl.length > 880000) {
    throw new Error("Cette image est trop volumineuse même après compression.");
  }
  return dataUrl;
}

async function uploadEventPhotos(eventId, files, album) {
  const gallery=album.querySelector(".photo-gallery");
  if(!files?.length)return;
  const allowed=[...files].filter(f=>f.type.startsWith("image/"));
  if(allowed.length!==files.length){
    setMessage("Seules les images sont acceptées.",true);
  }
  for(const file of allowed){
    try{
      const dataUrl=await compressPhoto(file);
      await addDoc(collection(db,"groups",GROUP_ID,"events",eventId,"photos"),{
        name:file.name.slice(0,100),
        dataUrl,
        uploadedBy:uid,
        uploadedByName:myName,
        createdAt:serverTimestamp()
      });
    }catch(error){
      console.error(error);
      setMessage(error.message || "Une photo n’a pas pu être ajoutée.",true);
    }
  }
  setMessage("Album photo mis à jour.");
}

function subscribeEventPhotos(eventId,gallery) {
  onSnapshot(collection(db,"groups",GROUP_ID,"events",eventId,"photos"),snapshot=>{
    gallery.innerHTML="";
    if(snapshot.empty){gallery.append(safeText("p","empty","Les photos de cette journée apparaîtront ici."));return;}
    snapshot.docs.forEach(photoDoc=>{
      const photo=photoDoc.data();
      const figure=document.createElement("figure");figure.className="photo-item";
      const img=document.createElement("img");img.src=photo.dataUrl;img.alt=photo.name||"Photo de l’événement";img.loading="lazy";
      const caption=safeText("figcaption","",`Par ${photo.uploadedByName||"un copotin"}`);
      figure.append(img,caption);gallery.append(figure);
    });
  },error=>console.error("Album photo",error));
}
function setupInstallButton() {
  const button=$("installButton");
  window.addEventListener("beforeinstallprompt",event=>{
    event.preventDefault();deferredInstallPrompt=event;button.hidden=false;
  });
  button.addEventListener("click",async()=>{
    if(deferredInstallPrompt){
      deferredInstallPrompt.prompt();
      await deferredInstallPrompt.userChoice;
      deferredInstallPrompt=null;button.hidden=true;
    } else {
      alert("Sur iPhone : ouvre le menu Partager de Safari puis « Sur l’écran d’accueil ». Sur Android : ouvre le menu du navigateur puis « Installer l’application » ou « Ajouter à l’écran d’accueil ».");
    }
  });
  window.addEventListener("appinstalled",()=>{button.hidden=true;});
  if("serviceWorker" in navigator) window.addEventListener("load",()=>navigator.serviceWorker.register("./sw.js").catch(console.error));
}
$("showEventForm").addEventListener("click",()=>{$("eventForm").classList.toggle("hidden");});
$("cancelEvent").addEventListener("click",()=>{$("eventForm").reset();$("eventForm").classList.add("hidden");});
$("eventForm").addEventListener("submit",createEvent);
function watchEvents(){
  onSnapshot(query(eventsCollection(),orderBy("date","asc")),snapshot=>{
    events=snapshot.docs.map(d=>({id:d.id,...d.data()}));
    renderEvents();
  },error=>{console.error(error);$("eventsList").textContent="Impossible de charger les événements. Vérifie les règles Firestore.";});
}
setupInstallButton();

function render(){renderCalendar();renderGroup();}
$("prevMonth").addEventListener("click",()=>{const d=new Date(currentMonth.getFullYear(),currentMonth.getMonth()-1,1);if(d>=FIRST_MONTH){currentMonth=d;renderCalendar();}});
$("nextMonth").addEventListener("click",()=>{const d=new Date(currentMonth.getFullYear(),currentMonth.getMonth()+1,1);if(d<=LAST_MONTH){currentMonth=d;renderCalendar();}});

$("logoutButton").addEventListener("click",async()=>{try{await signOut(auth);window.location.replace("login.html");}catch(e){setMessage("Déconnexion impossible.",true);console.error(e);}});

onAuthStateChanged(auth, async user=>{
  if(!user){window.location.replace("login.html");return;}
  uid=user.uid;
  // Le prénom est récupéré automatiquement depuis le compte Firebase connecté.
  myName=(user.displayName || user.email?.split("@")[0] || "Membre").trim().slice(0,24);
  $("currentUserName").textContent=myName;
  setMessage("Connecté en tant que " + myName + ".");
  watchEvents();
  onSnapshot(collection(db,"groups",GROUP_ID,"members"),snapshot=>{
    people=snapshot.docs.map(d=>({id:d.id,...d.data()}));
    const me=people.find(p=>p.id===uid);
    myAvailability=me?.availability||{};
    // Crée le membre ou synchronise son nom avec le profil du compte.
    if(!me || me.name!==myName){
      setDoc(memberRef(uid), {name:myName, availability:myAvailability, updatedAt:serverTimestamp()}, {merge:true})
        .catch(error=>{setMessage("Impossible de synchroniser ton compte avec le groupe.",true);console.error(error);});
    }
    render();
  },error=>{setMessage("Lecture impossible : vérifie les règles Firestore.",true);console.error(error);});
});
