/**
 * Shinatal — reseta a autoavaliação de quem já respondeu com as perguntas antigas.
 *
 * Decisão de 10/12/2026: a autoavaliação deixou de ter perguntas próprias e passou a usar as
 * mesmas 6 perguntas do formulário do gestor (Liderança ou Liderado), para dar um comparativo
 * direto. Quem já enviou a autoavaliação neste ciclo respondeu com as perguntas antigas
 * (genéricas, 5 notas + 1 texto) e precisa responder de novo com o formulário novo.
 *
 * Para cada ciclo do ano configurado com concluidas.auto == true:
 *   • se a nota AINDA NÃO fechou (notaFechadaEm == null): apaga a resposta
 *     respostasAvaliacao/{ano}_{uid}_auto e volta concluidas.auto para false. A pessoa vê a
 *     pendência de novo e responde com as perguntas novas.
 *   • se a nota JÁ fechou (notaFechadaEm != null): NÃO mexe sozinho — a nota fechada já pode ter
 *     sido usada no subfundo dos bônus. Só lista o uid para decisão manual.
 *
 * Uso (dentro de backend/scripts, com service-account.json):
 *   node resetar-autoavaliacoes.mjs --simular   Só leitura: lista o que seria feito.
 *   node resetar-autoavaliacoes.mjs --aplicar   Aplica de verdade.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import admin from "firebase-admin";

const DIR = path.dirname(fileURLToPath(import.meta.url));
const modo = process.argv[2];
if (!["--simular", "--aplicar"].includes(modo)) {
  console.error("Uso: node resetar-autoavaliacoes.mjs --simular | --aplicar");
  process.exit(1);
}

const credencial = JSON.parse(fs.readFileSync(path.join(DIR, "service-account.json"), "utf8"));
admin.initializeApp({ credential: admin.credential.cert(credencial) });
const db = admin.firestore();

const config = (await db.doc("configuracoes/avaliacaoDesempenho").get()).data();
if (!config?.ano) {
  console.error("configuracoes/avaliacaoDesempenho não existe ou não tem `ano`. Nada a fazer.");
  process.exit(1);
}
const ano = config.ano;

const ciclosSnap = await db.collection("ciclosAvaliacao")
  .where("ano", "==", ano)
  .where("concluidas.auto", "==", true)
  .get();

const abertos = ciclosSnap.docs.filter((d) => !d.data().notaFechadaEm);
const fechados = ciclosSnap.docs.filter((d) => d.data().notaFechadaEm);

console.log(`Ciclo ${ano}: ${ciclosSnap.size} autoavaliação(ões) já enviada(s) com as perguntas antigas.`);
console.log(`  ${abertos.length} com a nota ainda aberta: serão resetadas.`);
for (const d of abertos) console.log(`    - ${d.data().uid}`);

if (fechados.length) {
  console.warn(`  ${fechados.length} com a NOTA JÁ FECHADA: não mexidas automaticamente, decida à mão:`);
  for (const d of fechados) console.warn(`    - ${d.data().uid} (nota ${d.data().media}, conceito ${d.data().conceito})`);
}

if (modo === "--simular") {
  console.log("\nSimulação: nada foi gravado. Rode com --aplicar para gravar.");
  process.exit(0);
}

for (const d of abertos) {
  const uid = d.data().uid;
  const lote = db.batch();
  lote.delete(db.doc(`respostasAvaliacao/${ano}_${uid}_auto`));
  lote.update(d.ref, { "concluidas.auto": false, atualizadoEm: admin.firestore.FieldValue.serverTimestamp() });
  await lote.commit();
}
console.log(`\n${abertos.length} autoavaliação(ões) resetada(s). A pessoa verá a pendência de novo, com o formulário atualizado.`);
process.exit(0);
