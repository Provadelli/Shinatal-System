// Shinatal — página "Minhas advertências" (colaborador).
import { db } from "../firebase-init.js";
import { collection, query, where, getDocs } from "https://www.gstatic.com/firebasejs/10.13.0/firebase-firestore.js";
import { exigirAutenticacao } from "../auth.js";
import { formatarData, escaparHTML, itemRegistro, itemEstadoVazio } from "../ui-utils.js";

const ROTULOS = {
  verbal: "Advertência verbal",
  escrita: "Advertência escrita",
  suspensao1: "1ª suspensão",
  suspensao2: "2ª suspensão",
  suspensao3: "3ª suspensão"
};

const perfil = await exigirAutenticacao(["colaborador"]);
const lista = document.getElementById("lista-advertencias");

try {
  const snap = await getDocs(query(collection(db, "advertencias"), where("uid", "==", perfil.uid)));
  const itens = snap.docs.map((d) => d.data()).sort((a, b) => (a.data < b.data ? 1 : -1));
  const suspensoes = itens.filter((a) => String(a.tipo).startsWith("suspensao")).length;
  document.getElementById("adv-advertencias").textContent = itens.length - suspensoes;
  document.getElementById("adv-suspensoes").textContent = suspensoes;

  lista.innerHTML = itens.length
    ? itens.map((a) => {
      const suspensao = String(a.tipo).startsWith("suspensao");
      return itemRegistro({
        titulo: escaparHTML(ROTULOS[a.tipo] || a.tipo),
        detalhe: escaparHTML(a.motivo) || "Sem motivo registrado",
        data: formatarData(a.data),
        selo: `<span class="badge ${suspensao ? "badge-perigo" : "badge-atencao"}">${suspensao ? "Suspensão" : "Advertência"}</span>`
      });
    }).join("")
    : itemEstadoVazio("verified", "Nenhuma advertência registrada", "Seu histórico disciplinar está limpo.");
} catch (erro) {
  console.error("[Shinatal] Falha ao carregar advertências:", erro);
  lista.innerHTML = itemEstadoVazio("error", "Não foi possível carregar suas advertências", "Tente novamente em instantes.");
}
