import { app, auth, db } from "./firebase-config.js";
import { initializeSocial } from "./social.js";
import { initializePrivateGroups, getPrivateEventCollection, getSelectedAudience } from "./collaboration.js";
import { onAuthStateChanged, signOut } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-auth.js";
import {
  doc, setDoc, onSnapshot, collection, serverTimestamp, addDoc,
  query, orderBy, where, deleteDoc, updateDoc, deleteField, getDocs, getDoc, runTransaction, writeBatch
} from "https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js";

const GROUP_ID = "copotins";
// Compte administrateur principal Copotins (UID Firebase du propriétaire).
const ADMIN_UID = "m8NgzcuUIZSIlyYZcLasPip8Vxj1";
const isAdmin = () => uid === ADMIN_UID;
const canDeletePhoto = photo => isAdmin() || photo?.uploadedBy === uid;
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
let uid = null, myName = "", myAvailability = {}, people = [], events = [], eventUnsubscribers = new Map(), deferredInstallPrompt = null, notificationUnsubscribe = null, notifications = [];
const ONESIGNAL_APP_ID = "028e5ea8-c344-429a-bfb7-868425554f39";
const ONESIGNAL_SAFARI_WEB_ID = "web.onesignal.auto.6974e7ad-baef-42fd-b71d-7f7df083312f";
const PUSH_WORKER_URL = "https://copotins.eloan-duch.workers.dev/";
let oneSignalInstance = null, oneSignalReady = null, pushEnabled = false;
let saving = false;
let availabilityWriteQueue = Promise.resolve();
let availabilityWritesPending = 0;
const availabilityVersions = new Map();

function setMessage(message, error=false) {
  $("saveStatus").textContent = message;
  $("saveStatus").style.color = error ? "#c14e58" : "";
}
function memberRef(id) { return doc(db,"groups",GROUP_ID,"members",id); }

async function setAvailability(key, status) {
  if (!uid || !myName) {
    setMessage("Ton compte n'est pas encore prêt. Réessaie dans un instant.", true);
    return;
  }

  // On ne mémorise que l'état précédent de cette date : un échec ne doit
  // jamais annuler les changements faits entre-temps sur les autres dates.
  const hadPrevious = myAvailability[key] === "available";
  const version = (availabilityVersions.get(key) || 0) + 1;
  availabilityVersions.set(key, version);

  if (status === "available") myAvailability = {...myAvailability, [key]: "available"};
  else {
    myAvailability = {...myAvailability};
    delete myAvailability[key];
  }

  availabilityWritesPending++;
  saving = true;
  renderCalendar();
  renderGroup();
  setMessage("Enregistrement…");

  // Met à jour uniquement la date concernée. Avec setDoc(..., {merge:true}),
  // retirer une clé d'un objet availability côté JavaScript ne supprimait pas
  // le champ déjà enregistré dans Firestore : l'ancienne disponibilité revenait
  // au prochain snapshot. deleteField() supprime réellement ce champ.
  const availabilityField = `availability.${key}`;
  const change = status === "available" ? "available" : deleteField();
  const write = availabilityWriteQueue.then(() => updateDoc(memberRef(uid), {
    [availabilityField]: change,
    updatedAt: serverTimestamp()
  }));
  availabilityWriteQueue = write.catch(() => {});

  try {
    await write;
    if(status === "available" && !hadPrevious){
      const availableOthers=people.filter(person=>person.id!==uid && person.availability?.[key]==="available").length;
      if(availableOthers>=1) await notifyNewCommonDate(key);
    }
    if (availabilityVersions.get(key) === version) {
      setMessage("Disponibilités enregistrées ✓");
    }
  } catch (error) {
    if (availabilityVersions.get(key) === version) {
      myAvailability = {...myAvailability};
      if (hadPrevious) myAvailability[key] = "available";
      else delete myAvailability[key];
      renderCalendar();
      renderGroup();
      setMessage("La disponibilité n'a pas été enregistrée. Vérifie ta connexion et les règles Firestore.", true);
    }
    console.error("Enregistrement disponibilité", error);
  } finally {
    availabilityWritesPending = Math.max(0, availabilityWritesPending - 1);
    saving = availabilityWritesPending > 0;
  }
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
    const status=myAvailability[key] === "available" ? "available" : "";
    const button=document.createElement("button");
    button.type="button"; button.className="day";
    button.classList.add(status || "unavailable");
    if(holiday) button.classList.add("holiday");
    if(sameDay(d,today)) button.classList.add("today");
    const number=document.createElement("span");number.className="num";number.textContent=n;
    const label=document.createElement("span");label.className="status";
    label.textContent=status==="available"?"Dispo":holiday?holiday.name:"";
    button.append(number,label);
    button.title=`${dateFmt.format(d)}${holiday?" · Vacances "+holiday.name:""} · ${status==="available"?"Disponible":"Non disponible"}`;
    button.setAttribute("aria-pressed", status === "available" ? "true" : "false");
    button.setAttribute("aria-label", `${dateFmt.format(d)} : ${status === "available" ? "Disponible" : "Non disponible"}. Cliquer pour changer le statut.`);
    button.addEventListener("click",()=>{
      setAvailability(key,status==="available"?"":"available");
    });
    root.append(button);
  }
  $("prevMonth").disabled=sameDay(currentMonth,FIRST_MONTH);
  $("nextMonth").disabled=sameDay(currentMonth,LAST_MONTH);
}
async function removeGroupMember(member){
  if(!isAdmin()) return;
  if(!member?.id || member.id===ADMIN_UID || member.id===uid) {
    setMessage("Cette action n'est pas autorisée pour ce compte.",true);
    return;
  }
  const label=member.username ? `@${member.username}` : (member.name || "ce membre");
  const confirmed=window.confirm(`Retirer ${label} de Copotins ?\n\nCette personne perdra l'accès aux données du groupe et ne pourra pas rejoindre à nouveau avec ce compte. Son compte Firebase Authentication ne sera pas supprimé.`);
  if(!confirmed) return;
  try{
    const batch=writeBatch(db);
    batch.set(doc(db,"groups",GROUP_ID,"bannedUsers",member.id),{
      uid:member.id, username:member.username||"", removedBy:uid, removedAt:serverTimestamp(), reason:"Retrait administrateur"
    });
    batch.delete(memberRef(member.id));
    if(member.usernameLower){
      batch.delete(doc(db,"groups",GROUP_ID,"usernames",member.usernameLower));
    }
    await batch.commit();
    setMessage(`${label} a été retiré de Copotins.`);
  }catch(error){
    console.error("Retrait membre",error);
    setMessage("Impossible de retirer ce membre. Vérifie que les règles Firestore V25 sont publiées.",true);
  }
}

function renderGroup() {
  const count=people.length;
  $("memberCount").textContent=count;
  const common=[];
  const availabilityCounts=new Map();
  people.forEach(person=>{
    // Le profil local fait foi pendant la synchronisation : sur mobile, le snapshot
    // Firestore peut arriver après le rendu initial.
    const availability = person.id === uid ? myAvailability : (person.availability || {});
    Object.entries(availability).forEach(([key,value])=>{
      if(value==="available") availabilityCounts.set(key,(availabilityCounts.get(key)||0)+1);
    });
  });
  [...availabilityCounts.entries()].filter(([,n])=>n>=2).sort(([a],[b])=>a.localeCompare(b)).forEach(([key,n])=>common.push({key,count:n}));
  $("commonCount").textContent=common.length;
  const commonRoot=$("commonDates"); commonRoot.innerHTML="";
  if(!common.length){
    const p=document.createElement("p");p.className="empty";
    p.textContent=count?"Pas encore de date avec au moins deux personnes disponibles.":"Inscrivez-vous pour faire apparaître les dates communes.";
    commonRoot.append(p);
  } else {
    common.forEach(({key,count})=>{
      const item=document.createElement("div");item.className="common-date";
      const strong=document.createElement("strong");strong.textContent=dateFmt.format(parseKey(key));
      const span=document.createElement("span");span.textContent=`${count} PERSONNES DISPONIBLES`;
      item.append(strong,span);commonRoot.append(item);
    });
  }
  const membersRoot=$("members");membersRoot.innerHTML="";
  if(!count){const p=document.createElement("p");p.className="empty";p.textContent="Aucun membre pour le moment.";membersRoot.append(p);}
  people.slice().sort((a,b)=>(a.name||"").localeCompare(b.name||"","fr")).forEach(p=>{
    const tag=document.createElement("div");tag.className="member-row";
    const name=document.createElement("span");name.className="member";name.textContent=(p.username?`@${p.username}`:"@pseudo-à-définir")+(p.id===uid?" · toi":"");tag.append(name);
    if(isAdmin() && p.id!==ADMIN_UID && p.id!==uid){
      const remove=safeText("button","button danger member-remove-button","Retirer");
      remove.type="button";remove.addEventListener("click",()=>removeGroupMember(p));tag.append(remove);
    }
    membersRoot.append(tag);
  });
}

const eventsCollection = () => collection(db,"groups",GROUP_ID,"events");
const eventSubcollection = (eventId, event, sub) => event?.private
  ? collection(db,"groups",GROUP_ID,"privateGroups",event.groupId,"events",eventId,sub)
  : collection(db,"groups",GROUP_ID,"events",eventId,sub);
const eventSubdoc = (eventId, event, sub, childId) => event?.private
  ? doc(db,"groups",GROUP_ID,"privateGroups",event.groupId,"events",eventId,sub,childId)
  : doc(db,"groups",GROUP_ID,"events",eventId,sub,childId);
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
    const currentEvent=events.find(e=>e.id===eventId);
    await setDoc(eventSubdoc(eventId,currentEvent,"responses",uid),{
      uid, username:window.copotinsProfile?.username||"", status, updatedAt:serverTimestamp()
    });
    const event=events.find(e=>e.id===eventId);
    if(event?.createdBy && event.createdBy!==uid){
      await createNotification(event.createdBy,{title:"Nouvelle réponse",message:`@${window.copotinsProfile?.username||"un membre"} a répondu « ${responseLabel(status)} » à ${event.title||"un événement"}.`,type:"response",eventId});
    }
  } catch(error) {
    console.error(error);
    setMessage("Impossible d’enregistrer ta réponse à cet événement.",true);
  }
}
function subscribeEventResponses(eventId, card) {
  const responseBox=card.querySelector(".event-responses");
  const currentEvent=events.find(e=>e.id===eventId);
  const responseQuery=eventSubcollection(eventId,currentEvent,"responses");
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
          .map(r=>`@${people.find(p=>p.id===r.uid)?.username||"pseudo-à-définir"} : ${responseLabel(r.status)}`).join("  •  "));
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
    if(event.createdBy===uid){
      const editButton=safeText("button","button secondary event-edit-button","✎ Modifier");
      editButton.type="button";
      editButton.addEventListener("click",()=>editEvent(event));
      top.append(editButton);
      const deleteButton=safeText("button","button danger event-delete-button","Supprimer");
      deleteButton.type="button";
      deleteButton.addEventListener("click",()=>deleteEvent(event));
      top.append(deleteButton);
    }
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
    subscribeEventPhotos(event.id,gallery,event.title);
  });
}
async function editEvent(event){
  const title=window.prompt("Nom de l’événement :",event.title||"");
  if(title===null)return;
  const cleanTitle=title.trim();
  if(!cleanTitle||cleanTitle.length>70){setMessage("Le nom doit contenir entre 1 et 70 caractères.",true);return;}
  const date=window.prompt("Date (AAAA-MM-JJ) :",event.date||"");
  if(date===null)return;
  if(!/^\d{4}-\d{2}-\d{2}$/.test(date)){setMessage("Date invalide. Utilise le format AAAA-MM-JJ.",true);return;}
  const time=window.prompt("Heure (facultative) :",event.time||"");
  if(time===null)return;
  const place=window.prompt("Lieu (facultatif) :",event.place||"");
  if(place===null)return;
  const description=window.prompt("Description (facultative) :",event.description||"");
  if(description===null)return;
  try{
    const eventRef=event.private
      ? doc(db,"groups",GROUP_ID,"privateGroups",event.groupId,"events",event.id)
      : doc(eventsCollection(),event.id);
    await updateDoc(eventRef,{
      title:cleanTitle,date,time:time.trim(),place:place.trim(),description:description.trim(),
      updatedAt:serverTimestamp()
    });
    setMessage("Événement modifié ✓");
  }catch(error){
    console.error("Modification événement",error);
    setMessage("Impossible de modifier cet événement. Vérifie les règles Firestore.",true);
  }
}

async function deleteEvent(event){
  if(!window.confirm(`Supprimer définitivement « ${event.title||"cet événement"} » et toutes ses photos/réponses ?`))return;
  try{
    for(const sub of ["photos","responses"]){
      const snap=await getDocs(eventSubcollection(event.id,event,sub));
      for(let i=0;i<snap.docs.length;i+=450){
        const batch=writeBatch(db);
        snap.docs.slice(i,i+450).forEach(item=>batch.delete(item.ref));
        await batch.commit();
      }
    }
    const ref=event.private
      ? doc(db,"groups",GROUP_ID,"privateGroups",event.groupId,"events",event.id)
      : doc(eventsCollection(),event.id);
    await deleteDoc(ref);
    setMessage("Événement et contenu associé supprimés ✓");
  }catch(error){
    console.error("Suppression événement",error);
    setMessage("Suppression impossible. Vérifie les règles Firestore et les droits du créateur.",true);
  }
}

async function createEvent(event) {
  event.preventDefault();
  const title=$("eventTitle").value.trim();
  const date=$("eventDate").value;
  if(!title||!date){$("eventFormMessage").textContent="Indique au minimum un nom et une date.";return;}
  try {
    const audience=getSelectedAudience();
    const eventData={
      title, date, time:$("eventTime").value,
      place:$("eventPlace").value.trim(),
      description:$("eventDescription").value.trim(),
      createdBy:uid, createdByUsername:window.copotinsProfile?.username||"", createdAt:serverTimestamp()
    };
    let createdEvent;
    if(audience==="public"){
      createdEvent=await addDoc(eventsCollection(),eventData);
      await notifyMembers({title:"Nouvel événement", message:`@${window.copotinsProfile?.username||"un membre"} a créé « ${title} ».`, type:"event", eventId:createdEvent.id});
    } else {
      eventData.groupId=audience;
      createdEvent=await addDoc(getPrivateEventCollection(audience),eventData);
    }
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
      const currentEvent=events.find(e=>e.id===eventId);
      const uploadedPhoto = await addDoc(eventSubcollection(eventId,currentEvent,"photos"),{
        name:file.name.slice(0,100),
        dataUrl,
        uploadedBy:uid,
        uploadedByUsername:window.copotinsProfile?.username||"",
        createdAt:serverTimestamp()
      });
      const event=events.find(e=>e.id===eventId);
      const photoNotice={title:"Nouvelle photo",message:`@${window.copotinsProfile?.username||"un membre"} a ajouté une photo à « ${event?.title||"un événement"} ».`,type:"photo",eventId,photoId:uploadedPhoto.id};
      await notifyMembers(photoNotice);
      if(ADMIN_UID && uid!==ADMIN_UID && !people.some(member=>member.id===ADMIN_UID)){
        await createNotification(ADMIN_UID,{...photoNotice,title:"Nouvelle photo publiée",message:`@${window.copotinsProfile?.username||"un membre"} a ajouté une photo à « ${event?.title||"un événement"} ».`,type:"admin_photo"});
      }
    }catch(error){
      console.error(error);
      setMessage(error.message || "Une photo n’a pas pu être ajoutée.",true);
    }
  }
  setMessage("Album photo mis à jour.");
}

function dataUrlToBlob(dataUrl) {
  const [header, encoded] = dataUrl.split(",");
  const mime = header.match(/data:([^;]+)/)?.[1] || "image/jpeg";
  const binary = atob(encoded);
  const bytes = new Uint8Array(binary.length);
  for (let i=0;i<binary.length;i++) bytes[i]=binary.charCodeAt(i);
  return new Blob([bytes],{type:mime});
}
function safeFilename(name) {
  return (name||"photo.jpg").replace(/[\\/:*?"<>|]+/g,"_").slice(0,90) || "photo.jpg";
}
function downloadPhoto(photo) {
  const url=URL.createObjectURL(dataUrlToBlob(photo.dataUrl));
  const a=document.createElement("a");a.href=url;a.download=safeFilename(photo.name);document.body.append(a);a.click();a.remove();
  setTimeout(()=>URL.revokeObjectURL(url),1500);
}
async function downloadAlbum(eventId,eventTitle) {
  const status=$("saveStatus");
  try {
    status.textContent="Préparation du ZIP…";
    const currentEvent=events.find(e=>e.id===eventId);
    const snap=await getDocs(eventSubcollection(eventId,currentEvent,"photos"));
    if(snap.empty){status.textContent="Cet album ne contient aucune photo.";return;}
    const JSZip=(await import("https://cdn.jsdelivr.net/npm/jszip@3.10.1/+esm")).default;
    const zip=new JSZip();
    snap.docs.forEach((d,i)=>{const photo=d.data();zip.file(`${String(i+1).padStart(2,"0")}-${safeFilename(photo.name)}`,dataUrlToBlob(photo.dataUrl));});
    const blob=await zip.generateAsync({type:"blob"});
    const url=URL.createObjectURL(blob),a=document.createElement("a");
    a.href=url;a.download=`Copotins-${safeFilename(eventTitle||"album")}.zip`;document.body.append(a);a.click();a.remove();
    setTimeout(()=>URL.revokeObjectURL(url),3000);
    status.textContent=`${snap.size} photo(s) téléchargée(s) en ZIP ✓`;
  } catch(error) { console.error(error);status.textContent="Impossible de créer le ZIP. Réessaie."; }
}
async function deletePhoto(eventId,photoId) {
  if(!confirm("Supprimer définitivement cette photo de l’album ?"))return;
  try { const currentEvent=events.find(e=>e.id===eventId);
  await deleteDoc(eventSubdoc(eventId,currentEvent,"photos",photoId));setMessage("Photo supprimée ✓"); }
  catch(error){console.error(error);setMessage("Suppression impossible. Vérifie les droits de ton compte et les règles Firestore.",true);}
}
function subscribeEventPhotos(eventId,gallery,eventTitle) {
  const currentEvent=events.find(e=>e.id===eventId);
  onSnapshot(eventSubcollection(eventId,currentEvent,"photos"),snapshot=>{
    gallery.innerHTML="";
    const albumTools=document.createElement("div");albumTools.className="album-tools";
    const zipButton=safeText("button","button secondary zip-button","↓ Télécharger tout l’album (.zip)");zipButton.type="button";zipButton.disabled=snapshot.empty;
    zipButton.addEventListener("click",()=>downloadAlbum(eventId,eventTitle));
    albumTools.append(zipButton);gallery.append(albumTools);
    if(snapshot.empty){gallery.append(safeText("p","empty","Les photos de cette journée apparaîtront ici."));return;}
    snapshot.docs.forEach(photoDoc=>{
      const photo=photoDoc.data();
      const figure=document.createElement("figure");figure.className="photo-item";
      const img=document.createElement("img");img.src=photo.dataUrl;img.alt=photo.name||"Photo de l’événement";img.loading="lazy";
      const caption=safeText("figcaption","",`Par @${photo.uploadedByUsername||"pseudo à définir"}`);
      const tools=document.createElement("div");tools.className="photo-tools";
      const download=safeText("button","photo-action","↓ Télécharger");download.type="button";download.addEventListener("click",()=>downloadPhoto(photo));tools.append(download);
      if(canDeletePhoto(photo)){const remove=safeText("button","photo-action danger",isAdmin() && photo.uploadedBy!==uid ? "Supprimer (admin)" : "Supprimer");remove.type="button";remove.addEventListener("click",()=>deletePhoto(eventId,photoDoc.id));tools.append(remove);}
      figure.append(img,caption,tools);gallery.append(figure);
    });
  },error=>console.error("Album photo",error));
}

// Notifications Firestore (centre interne) + push OneSignal.
const notificationsCollection=()=>collection(db,"groups",GROUP_ID,"notifications");
async function notifyNewCommonDate(key){
  const alertRef=doc(db,"groups",GROUP_ID,"commonDateAlerts",key);
  try{
    const created=await runTransaction(db,async tx=>{
      const existing=await tx.get(alertRef);
      if(existing.exists()) return false;
      tx.set(alertRef,{date:key,createdBy:uid,createdAt:serverTimestamp()});
      return true;
    });
    if(created){
      const label=dateFmt.format(parseKey(key));
      await notifyMembers({title:"Nouvelle date commune",message:`Au moins deux personnes sont disponibles le ${label}.`,type:"common_date",commonDate:key});
    }
  }catch(error){console.warn("Notification date commune",error);}
}

function initializeOneSignal() {
  if (oneSignalReady) return oneSignalReady;
  oneSignalReady = new Promise((resolve, reject) => {
    window.OneSignalDeferred = window.OneSignalDeferred || [];
    window.OneSignalDeferred.push(async (OneSignal) => {
      try {
        await OneSignal.init({
          appId: ONESIGNAL_APP_ID,
          safari_web_id: ONESIGNAL_SAFARI_WEB_ID,
          serviceWorkerPath: "/copotins/OneSignalSDKWorker.js",
          serviceWorkerParam: { scope: "/copotins/" }
        });
        oneSignalInstance = OneSignal;
        resolve(OneSignal);
      } catch (error) {
        console.error("Initialisation OneSignal", error);
        reject(error);
      }
    });
  });
  return oneSignalReady;
}

async function sendPushToMember(recipientId, payload) {
  if (!recipientId || recipientId === uid) return;
  const user = auth.currentUser;
  if (!user) throw new Error("Session Firebase absente.");
  const idToken = await user.getIdToken();
  const response = await fetch(PUSH_WORKER_URL, {
    method: "POST",
    headers: {
      "Authorization": `Bearer ${idToken}`,
      "Content-Type": "application/json"
    },
    body: JSON.stringify({
      recipientId,
      type: payload.type,
      eventId: payload.eventId || "",
      photoId: payload.photoId || "",
      requestId: payload.requestId || "",
      chatId: payload.chatId || "",
      messageId: payload.messageId || "",
      chatType: payload.chatType || "",
      commonDate: payload.commonDate || "",
      title: payload.title || "Copotins",
      message: payload.message || "Une nouveauté dans Copotins."
    })
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(result.error || `Erreur du service push (${response.status}).`);
  return result;
}

async function createNotification(recipientId,payload) {
  if(!recipientId || recipientId===uid)return;
  await addDoc(notificationsCollection(),{...payload,recipientId,senderId:uid,senderUsername:window.copotinsProfile?.username||"",createdAt:serverTimestamp(),read:false});
  // Le centre Firestore reste fonctionnel même si le push est temporairement indisponible.
  try { await sendPushToMember(recipientId,payload); }
  catch(error) { console.warn("Notification interne enregistrée, push non envoyé :",error); }
}
async function notifyMembers(payload) {
  const targets=people.filter(p=>p.id!==uid);
  await Promise.all(targets.map(p=>createNotification(p.id,payload).catch(e=>console.warn("Notification non envoyée",e))));
}
window.copotinsCreateNotification=createNotification;
window.copotinsNotifyMembers=notifyMembers;
function renderNotifications() {
  const list=$("notificationList"),badge=$("notificationBadge");
  if(!list||!badge)return;
  list.innerHTML="";
  const unread=notifications.filter(n=>!n.read).length;
  badge.textContent=unread>9?"9+":String(unread);badge.hidden=unread===0;
  if(!notifications.length){list.append(safeText("p","empty","Aucune notification pour le moment."));return;}
  notifications.slice(0,30).forEach(n=>{
    const item=document.createElement("button");item.type="button";item.className=`notification-item${n.read?" read":""}`;
    item.append(safeText("strong","",n.title||"Notification"),safeText("span","",n.message||""));
    if(!n.read)item.addEventListener("click",()=>updateDoc(doc(db,"groups",GROUP_ID,"notifications",n.id),{read:true}).catch(console.error));
    list.append(item);
  });
}
function watchNotifications() {
  notificationUnsubscribe?.();
  const q=query(notificationsCollection(),where("recipientId","==",uid));
  notificationUnsubscribe=onSnapshot(q,snapshot=>{
    notifications=snapshot.docs.map(d=>({id:d.id,...d.data()})).sort((a,b)=>(b.createdAt?.toMillis?.()||0)-(a.createdAt?.toMillis?.()||0));
    renderNotifications();
  },error=>console.error("Notifications",error));
}

function updatePushWelcome(enabled){
  const welcome=$("pushWelcome");
  if(!welcome)return;
  const dismissed=sessionStorage.getItem("copotins-push-later")==="1";
  const denied=("Notification" in window) && Notification.permission==="denied";
  welcome.classList.toggle("hidden",!!enabled || dismissed);
  const text=$("pushWelcomeText"),button=$("pushWelcomeEnable");
  if(denied){
    if(text)text.textContent="Les notifications sont bloquées par ton navigateur. Autorise-les dans les réglages du site, puis recharge Copotins.";
    if(button){button.textContent="Voir les instructions";button.disabled=true;}
  }else{
    if(text)text.textContent="Pour être averti des nouveaux messages, demandes d’amis et événements, même lorsque Copotins est fermé.";
    if(button){button.textContent="Activer";button.disabled=false;}
  }
}
async function refreshPushButton() {
  const button=$("enableNotifications"), status=$("pushStatus");
  try {
    const OneSignal = await initializeOneSignal();
    pushEnabled = !!OneSignal.User.PushSubscription.optedIn;
    button.textContent = pushEnabled ? "Désactiver les notifications push" : "Activer les notifications push";
    status.textContent = pushEnabled ? "Notifications push activées sur cet appareil ✓" : "Active les notifications pour recevoir les nouveautés même lorsque Copotins est fermé.";
    updatePushWelcome(pushEnabled);

  } catch (error) {
    pushEnabled = false;
    button.textContent = "Activer les notifications push";
    status.textContent = "Initialisation push impossible. Vérifie la configuration OneSignal et le service worker.";
    updatePushWelcome(false);
    console.error(error);
  }
}

async function disablePushNotifications() {
  const status=$("pushStatus");
  try {
    const OneSignal = await initializeOneSignal();
    await OneSignal.User.PushSubscription.optOut();
    pushEnabled=false;
    $("enableNotifications").textContent="Activer les notifications push";
    status.textContent="Notifications push désactivées sur cet appareil.";
    updatePushWelcome(false);
  } catch(error) {
    console.error("Désactivation push",error);
    status.textContent="Impossible de désactiver les notifications.";
  }
}

async function enablePushNotifications() {
  const button=$("enableNotifications"), status=$("pushStatus");
  try {
    if (!window.isSecureContext) { status.textContent="Les notifications push nécessitent HTTPS."; return; }
    if (!("Notification" in window) || !("serviceWorker" in navigator)) { status.textContent="Ce navigateur ne prend pas en charge les notifications push."; return; }
    if (Notification.permission === "denied") { status.textContent="Les notifications sont bloquées dans les réglages du navigateur. Autorise-les pour Copotins."; return; }
    button.disabled=true;
    const OneSignal = await initializeOneSignal();
    // La demande de permission est déclenchée par le clic explicite de l'utilisateur.
    await OneSignal.Notifications.requestPermission();
    if (Notification.permission !== "granted") { status.textContent="Autorisation non accordée."; return; }
    await OneSignal.User.PushSubscription.optIn();
    pushEnabled=true;
    $("pushWelcome")?.classList.add("hidden");
    sessionStorage.removeItem("copotins-push-later");
    button.textContent="Désactiver les notifications push";
    status.textContent="Notifications push activées sur cet appareil ✓";
  } catch(error) {
    console.error("Activation push",error);
    status.textContent="Activation impossible : "+(error.message||"vérifie la configuration OneSignal.");
  } finally { button.disabled=false; }
}
function setupNotifications() {
  const toggle=$("notificationButton"),panel=$("notificationPanel"),permission=$("enableNotifications");
  $("pushWelcomeEnable")?.addEventListener("click",enablePushNotifications);
  $("pushWelcomeLater")?.addEventListener("click",()=>{sessionStorage.setItem("copotins-push-later","1");$("pushWelcome").classList.add("hidden");});
  toggle.addEventListener("click",()=>{panel.classList.toggle("hidden");});
  permission.addEventListener("click",async()=>{
    if(pushEnabled){await disablePushNotifications();return;}
    await enablePushNotifications();
  });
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
  // OneSignal enregistre OneSignalSDKWorker.js avec le scope /copotins/.
  // Ne pas enregistrer un second worker sur le même scope. 
}
$("showEventForm").addEventListener("click",()=>{$("eventForm").classList.toggle("hidden");});

$("cancelEvent").addEventListener("click",()=>{$("eventForm").reset();$("eventForm").classList.add("hidden");});
$("eventForm").addEventListener("submit",createEvent);
let publicEvents=[];
function watchEvents(){
  onSnapshot(query(eventsCollection(),orderBy("date","asc")),snapshot=>{
    publicEvents=snapshot.docs.map(d=>({id:d.id,...d.data(),private:false}));
    events=[...publicEvents,...(window.copotinsPrivateEvents||[])];
    renderEvents();
  },error=>{console.error(error);$("eventsList").textContent="Impossible de charger les événements. Vérifie les règles Firestore.";});
}
setupInstallButton();
setupNotifications();

function render(){renderCalendar();renderGroup();}
$("prevMonth").addEventListener("click",()=>{const d=new Date(currentMonth.getFullYear(),currentMonth.getMonth()-1,1);if(d>=FIRST_MONTH){currentMonth=d;renderCalendar();}});
$("nextMonth").addEventListener("click",()=>{const d=new Date(currentMonth.getFullYear(),currentMonth.getMonth()+1,1);if(d<=LAST_MONTH){currentMonth=d;renderCalendar();}});

$("logoutButton").addEventListener("click",async()=>{try{if(oneSignalInstance)await oneSignalInstance.logout();await signOut(auth);window.location.replace("login.html");}catch(e){setMessage("Déconnexion impossible.",true);console.error(e);}});


// Navigation en pages distinctes : chaque espace possède sa propre URL.
const allowedPages = new Set(["chat","calendar","events","friends"]);
const requestedPage = new URLSearchParams(window.location.search).get("page") || "chat";
const activePage = allowedPages.has(requestedPage) ? requestedPage : "chat";
document.querySelectorAll(".main-tab").forEach(link=>{
  const selected = link.dataset.tabTarget === activePage;
  link.classList.toggle("active", selected);
  if(selected) link.setAttribute("aria-current","page");
  else link.removeAttribute("aria-current");
});
document.querySelectorAll(".tab-content").forEach(panel=>{
  panel.classList.toggle("active", panel.dataset.tab === activePage);
});

onAuthStateChanged(auth, async user=>{
  if(!user){window.location.replace("login.html");return;}
  uid=user.uid;
  document.body.classList.toggle("copotins-admin",isAdmin());
  // Le chargement de OneSignal ne bloque jamais l'ouverture de l'application.
  initializeOneSignal().then(async OneSignal=>{
    await OneSignal.login(uid);
    await refreshPushButton();
  }).catch(error=>{
    $("pushStatus").textContent="Le service push n'est pas encore initialisé. Les notifications internes restent disponibles.";
    console.error(error);
  });
  // Le nom interne reste privé ; l’interface affiche uniquement le pseudo.
  myName=(user.displayName || user.email?.split("@")[0] || "Membre").trim().slice(0,24);
  let isFirstCopotinsProfile=false;
  try{const before=await getDoc(memberRef(uid));isFirstCopotinsProfile=!before.exists();}
  catch(error){console.error("Vérification du nouveau compte",error);}
  initializeSocial(user, myName).then(async()=>{
    const username=window.copotinsProfile?.username||"";
    if(isFirstCopotinsProfile && uid!==ADMIN_UID){
      await createNotification(ADMIN_UID,{title:"Nouveau compte Copotins",message:`@${username||myName} vient de rejoindre Copotins.`,type:"new_account"}).catch(console.error);
    }
    $("currentUserName").textContent=username?`@${username}`:"";
    setMessage(username?`Connecté en tant que @${username}.`:"Connecté.");
    watchEvents();
    watchNotifications();
    if(!window.copotinsGroupsInitialized && people.length){
      window.copotinsGroupsInitialized=true;
      initializePrivateGroups(user,myName,username,privateEvents=>{window.copotinsPrivateEvents=privateEvents;events=[...publicEvents,...privateEvents];renderEvents();});
    }
  }).catch(error=>console.error("Profil social",error));
  onSnapshot(collection(db,"groups",GROUP_ID,"members"),snapshot=>{
    people=snapshot.docs.map(d=>({id:d.id,...d.data()}));
    if(!window.copotinsGroupsInitialized && window.copotinsProfile?.username){
      window.copotinsGroupsInitialized=true;
      initializePrivateGroups(user,myName,people.find(p=>p.id===uid)?.username||"",privateEvents=>{
        window.copotinsPrivateEvents=privateEvents;
        events=[...publicEvents,...privateEvents];renderEvents();
      });
    }
    const me=people.find(p=>p.id===uid);
    // Ne pas laisser un ancien snapshot remplacer les clics optimistes encore en cours d’écriture.
    if(availabilityWritesPending===0) myAvailability=me?.availability||{};
    // Crée le membre ou synchronise son nom avec le profil du compte.
    if(!me || me.name!==myName){
      setDoc(memberRef(uid), {name:myName, availability:myAvailability, updatedAt:serverTimestamp()}, {merge:true})
        .catch(error=>{setMessage("Impossible de synchroniser ton compte avec le groupe.",true);console.error(error);});
    }
    render();
  },error=>{setMessage("Lecture impossible : vérifie les règles Firestore.",true);console.error(error);});
});
