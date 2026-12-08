// Shinatal — página "Minhas faltas" (colaborador).
import { db } from "../firebase-init.js";
import { collection, query, where, getDocs } from "https://www.gstatic.com/firebasejs/10.13.0/firebase-firestore.js";
import { exigirAutenticacao } from "../auth.js";
import { formatarData, escaparHTML, itemRegistro, itemEstadoVazio } from "../ui-utils.js";

const perfil = await exigirAutenticacao(["colaborador"]);
const lista = document.getElementById("lista-faltas");

try {
  const snap = await getDocs(query(collection(db, "faltas"), where("uid", "==", perfil.uid)));
  const faltas = snap.docs.map((d) => d.data()).sort((a, b) => (a.data < b.data ? 1 : -1));
  const injustificadas = faltas.filter((f) => !f.justificada).length;
  document.getElementById("faltas-total").textContent = faltas.length;
  document.getElementById("faltas-injustificadas").textContent = injustificadas;
  document.getElementById("faltas-justificadas").textContent = faltas.length - injustificadas;

  lista.innerHTML = faltas.length
    ? faltas.map((f) => itemRegistro({
      titulo: f.justificada ? "Falta justificada" : "Falta injustificada",
      detalhe: escaparHTML(f.motivo) || "Sem motivo registrado",
      data: formatarData(f.data),
      selo: `<span class="badge ${f.justificada ? "badge-sucesso" : "badge-perigo"}">${f.justificada ? "Não desconta" : "Desconta 1/30"}</span>`
    })).join("")
    : itemEstadoVazio("celebration", "Nenhuma falta registrada", "Continue assim para garantir o bônus de excelência.");
} catch (erro) {
  console.error("[Shinatal] Falha ao carregar faltas:", erro);
  lista.innerHTML = itemEstadoVazio("error", "Não foi possível carregar suas faltas", "Tente novamente em instantes.");
}
