const APP_ID = "028e5ea8-c344-429a-bfb7-868425554f39";
const FIREBASE_API_KEY = "AIzaSyCkaXGGOV7dw0Q0MULQfY1fOZD7jawLmYI";
const PROJECT_ID = "copotins";
const GROUP_ID = "copotins";
const ALLOWED_ORIGIN = "https://eloanduchgar.github.io";
const FIRESTORE_ROOT = `https://firestore.googleapis.com/v1/projects/${PROJECT_ID}/databases/(default)/documents`;

function reply(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Access-Control-Allow-Origin": ALLOWED_ORIGIN,
      "Access-Control-Allow-Methods": "POST, OPTIONS",
      "Access-Control-Allow-Headers": "Authorization, Content-Type",
      "Vary": "Origin",
      "Cache-Control": "no-store"
    }
  });
}

function value(fields, key) {
  const field = fields?.[key];
  if (!field) return undefined;
  if ("stringValue" in field) return field.stringValue;
  if ("integerValue" in field) return Number(field.integerValue);
  if ("booleanValue" in field) return field.booleanValue;
  return undefined;
}

async function getDocument(path, idToken) {
  const response = await fetch(`${FIRESTORE_ROOT}/${path}`, {
    headers: { Authorization: `Bearer ${idToken}` }
  });
  if (response.status === 404) return null;
  if (!response.ok) throw new Error(`Firestore read failed (${response.status})`);
  return response.json();
}


export default {
  async fetch(request, env) {
    const origin = request.headers.get("Origin") || "";
    if (origin !== ALLOWED_ORIGIN) return reply({ error: "Origine non autorisée." }, 403);
    if (request.method === "OPTIONS") return new Response(null, {
      status: 204,
      headers: {
        "Access-Control-Allow-Origin": ALLOWED_ORIGIN,
        "Access-Control-Allow-Methods": "POST, OPTIONS",
        "Access-Control-Allow-Headers": "Authorization, Content-Type",
        "Vary": "Origin"
      }
    });
    if (request.method !== "POST") return reply({ error: "Méthode non autorisée." }, 405);
    if (!env.ONESIGNAL_REST_API_KEY) return reply({ error: "Secret OneSignal manquant dans Cloudflare." }, 500);

    try {
      const authorization = request.headers.get("Authorization") || "";
      const idToken = authorization.startsWith("Bearer ") ? authorization.slice(7) : "";
      if (!idToken) return reply({ error: "Connexion Firebase requise." }, 401);

      const identityResponse = await fetch(
        `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${FIREBASE_API_KEY}`,
        { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ idToken }) }
      );
      if (!identityResponse.ok) return reply({ error: "Session Firebase invalide." }, 401);
      const identity = await identityResponse.json();
      const senderId = identity.users?.[0]?.localId;
      if (!senderId) return reply({ error: "Utilisateur non identifié." }, 401);

      const body = await request.json();
      const recipientId = String(body.recipientId || "");
      const type = String(body.type || "");
      const eventId = String(body.eventId || "");
      const photoId = String(body.photoId || "");
      if (!recipientId || recipientId === senderId || !eventId || !["event", "response", "photo"].includes(type)) {
        return reply({ error: "Paramètres de notification invalides." }, 400);
      }

      // Les règles Firestore vérifient que l'utilisateur connecté appartient au groupe.
      const [senderDoc, recipientDoc, eventDoc] = await Promise.all([
        getDocument(`groups/copotins/members/${encodeURIComponent(senderId)}`, idToken),
        getDocument(`groups/copotins/members/${encodeURIComponent(recipientId)}`, idToken),
        getDocument(`groups/copotins/events/${encodeURIComponent(eventId)}`, idToken)
      ]);
      if (!senderDoc || !recipientDoc || !eventDoc) return reply({ error: "Expéditeur, destinataire ou événement introuvable dans le groupe." }, 403);

      const senderName = String(value(senderDoc.fields, "name") || "Un copotin").slice(0, 24);
      const eventTitle = String(value(eventDoc.fields, "title") || "un événement").slice(0, 70);
      let title = "Copotins";
      let message = "Une nouveauté dans le groupe.";

      if (type === "event") {
        if (value(eventDoc.fields, "createdBy") !== senderId) return reply({ error: "Tu n'es pas à l'origine de cet événement." }, 403);
        title = "Nouvel événement";
        message = `${senderName} a créé « ${eventTitle} ».`;
      }

      if (type === "response") {
        if (value(eventDoc.fields, "createdBy") !== recipientId) return reply({ error: "Le destinataire n'est pas le créateur de cet événement." }, 403);
        const responseDoc = await getDocument(`groups/copotins/events/${encodeURIComponent(eventId)}/responses/${encodeURIComponent(senderId)}`, idToken);
        if (!responseDoc) return reply({ error: "Réponse à l'événement introuvable." }, 403);
        const status = value(responseDoc.fields, "status");
        const labels = { present: "Présent", absent: "Absent", ask: "Je dois demander" };
        if (!labels[status]) return reply({ error: "Statut de réponse invalide." }, 400);
        title = "Nouvelle réponse";
        message = `${senderName} a répondu « ${labels[status]} » à ${eventTitle}.`;
      }

      if (type === "photo") {
        if (!photoId) return reply({ error: "Identifiant de photo manquant." }, 400);
        const photoDoc = await getDocument(`groups/copotins/events/${encodeURIComponent(eventId)}/photos/${encodeURIComponent(photoId)}`, idToken);
        if (!photoDoc || value(photoDoc.fields, "uploadedBy") !== senderId) return reply({ error: "Photo introuvable ou non autorisée." }, 403);
        title = "Nouvelle photo";
        message = `${senderName} a ajouté une photo à « ${eventTitle} ».`;
      }

      const pushResponse = await fetch("https://api.onesignal.com/notifications", {
        method: "POST",
        headers: {
          Authorization: `Key ${env.ONESIGNAL_REST_API_KEY}`,
          "Content-Type": "application/json"
        },
        body: JSON.stringify({
          app_id: APP_ID,
          include_aliases: { external_id: [recipientId] },
          target_channel: "push",
          headings: { fr: title, en: title },
          contents: { fr: message, en: message },
          url: "https://eloanduchgar.github.io/copotins/index.html"
        })
      });
      const pushResult = await pushResponse.json().catch(() => ({}));
      if (!pushResponse.ok) {
        console.error("OneSignal error", pushResult);
        return reply({ error: "OneSignal a refusé l'envoi." }, 502);
      }
      return reply({ success: true, recipients: pushResult.recipients ?? null, message: "Demande d'envoi transmise à OneSignal." });
    } catch (error) {
      console.error("Worker error", error);
      return reply({ error: "Erreur interne du service de notifications." }, 500);
    }
  }
};
