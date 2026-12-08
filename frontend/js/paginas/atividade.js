// Shinatal — página "Log de atividade" (Admin e Presidente).
import { db } from "../firebase-init.js";
import {
  collection, query, orderBy, limit, onSnapshot, getDocs, writeBatch
} from "https://www.gstatic.com/firebasejs/10.13.0/firebase-firestore.js";
import { exigirAutenticacao } from "../auth.js";
import { escaparHTML, formatarDataHora, confirmarAcao, mostrarToast, debounce, itemRegistro, itemEstadoVazio } from "../ui-utils.js";
import { registrarLog } from "../log-service.js";

const perfil = await exigirAutenticacao(["admin", "presidente"]);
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

document.getElementById("btn-excluir-log").addEventListener("click", async () => {
  const ok = await confirmarAcao({
    titulo: "Excluir todo o log de atividade",
    mensagem: "Isso apaga PERMANENTEMENTE todo o histórico de ações registradas. Esta ação não pode ser desfeita.",
    textoConfirmar: "Excluir tudo",
    perigo: true
  });
  if (!ok) return;
  try {
    const docs = (await getDocs(collection(db, "logs"))).docs;
    for (let i = 0; i < docs.length; i += 450) {
      const lote = writeBatch(db);
      docs.slice(i, i + 450).forEach((d) => lote.delete(d.ref));
      await lote.commit();
    }
    // Registrado depois de excluir: vira a primeira entrada do log novo (quem limpou e quando).
    await registrarLog(perfil, "log_limpo", `Log de atividade excluído (${docs.length} registro(s) removido(s))`);
    mostrarToast("Log de atividade excluído.", "sucesso");
  } catch (erro) {
    console.error("[Shinatal] Falha ao excluir o log:", erro);
    mostrarToast("Não foi possível excluir o log.", "erro");
  }
});
