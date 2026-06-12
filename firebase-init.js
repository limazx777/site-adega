// Configuração do Firebase SDK
import { initializeApp } from "https://www.gstatic.com/firebasejs/12.14.0/firebase-app.js";
import { getFirestore, collection, onSnapshot, query, orderBy, where, doc, deleteDoc } from "https://www.gstatic.com/firebasejs/12.14.0/firebase-firestore.js";
import { getAnalytics } from "https://www.gstatic.com/firebasejs/12.14.0/firebase-analytics.js";

const firebaseConfig = {
    apiKey: "AIzaSyDAcdIEe5EZuE_Ata9loQY8FEClasEIVnc",
    authDomain: "adega-madruga.firebaseapp.com",
    projectId: "adega-madruga",
    storageBucket: "adega-madruga.firebasestorage.app",
    messagingSenderId: "977732628947",
    appId: "1:977732628947:web:1108b578181523ba2e7f26",
    measurementId: "G-DXJ60K5F92"
};

// Inicializa o App
const app = initializeApp(firebaseConfig);
const analytics = getAnalytics(app);
const db = getFirestore(app);

/**
 * Exportamos os métodos modulares para garantir que todos os arquivos
 * utilizem a mesma instância do banco de dados.
 */
export { db, collection, onSnapshot, query, orderBy, where, doc, deleteDoc };