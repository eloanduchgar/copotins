import { initializeApp } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-app.js";
import { getAuth } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-auth.js";
import { getFirestore } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js";
const firebaseConfig={apiKey:"AIzaSyCkaXGGOV7dw0Q0MULQfY1fOZD7jawLmYI",authDomain:"copotins.firebaseapp.com",projectId:"copotins",storageBucket:"copotins.firebasestorage.app",messagingSenderId:"623400608886",appId:"1:623400608886:web:925614235abfc0c884eb57"};
export const app=initializeApp(firebaseConfig);export const auth=getAuth(app);export const db=getFirestore(app);
