// Shinatal — página "Log de atividade" (Admin e Presidente).
import { db } from "../firebase-init.js";
import {
  collection, query, orderBy, limit, onSnapshot
} from "https://www.gstatic.com/firebasejs/10.13.0/firebase-firestore.js";
import { exigirAutenticacao } from "../auth.js";
import { escaparHTML, formatarDataHora, debounce, itemRegistro, itemEstadoVazio } from "../ui-utils.js";

await exigirAutenticacao(["admin", "presidente"]);
const lista = document.getElementById("lista-log");

onSnapshot(query(collection(db, "logs"), orderBy("criadoEm", "desc"), limit(100)), debounce((snap) => {
  if (!snap.size) {
    lista.innerHTML = itemEstadoVazio("history", "Nenhuma ação registrada ainda");
    return;
  }
  lista.innerHTML = snap.docs.map((d) => {
    const l = d.data();
    return itemRegistro({
      titulo: escaparHTML(l.descricao || l.tipo),
      detalhe: `${escaparHTML(l.operadorNome) || "Sistema"}${l.alvoNome ? ` <span class="material-symbols-outlined align-middle text-[16px] mx-0.5" aria-hidden="true">arrow_forward</span><span class="sr-only">sobre</span> ${escaparHTML(l.alvoNome)}` : ""}`,
      data: l.criadoEm ? formatarDataHora(l.criadoEm) : "agora"
    });
  }).join("");
}, 150), (erro) => {
  console.error("[Shinatal] Falha ao carregar o log:", erro);
  lista.innerHTML = itemEstadoVazio("error", "Não foi possível carregar o log de atividade", "Tente novamente em instantes.");
});
