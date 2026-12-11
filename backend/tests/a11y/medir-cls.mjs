// Mede o CLS e lista os elementos que se deslocam, em celular, nas páginas logadas da demo local
// (emuladores, dados fictícios). Uso: com a demo no ar (DEMO=1 ...), `node medir-cls.mjs`.
import puppeteer from "puppeteer-core";
import { existsSync } from "node:fs";

const CHROME = [process.env.CHROME_PATH, "C:/Program Files/Google/Chrome/Application/chrome.exe",
  "C:/Program Files (x86)/Google/Chrome/Application/chrome.exe", "/usr/bin/google-chrome"].filter(Boolean).find((c) => existsSync(c));

const BASE = process.env.BASE || "http://127.0.0.1:5055";
const SENHA = "Auditoria#2026"; // senha das contas fictícias da demo (ver auditar.mjs)
const CELULAR = { width: 390, height: 844, isMobile: true, hasTouch: true, deviceScaleFactor: 2 };
const LARGURAS = [320, 360, 375, 390, 430, 768, 1024, 1280, 1440, 1920];
const paginas = (process.argv[2] || "/dashboard,/perfil,/contratos,/gestao,/avaliacao").split(",");
const conta = process.argv[3] || "presidente@shinerio.com";

const navegador = await puppeteer.launch({ executablePath: CHROME, headless: true });
const pagina = await navegador.newPage();
await pagina.setViewport(CELULAR);
await pagina.evaluateOnNewDocument(() => {
  window.__cls = { total: 0, fontes: [] };
  new PerformanceObserver((lista) => {
    for (const e of lista.getEntries()) {
      if (e.hadRecentInput) continue;
      window.__cls.total += e.value;
      for (const s of e.sources || []) {
        const n = s.node;
        const nome = n?.id ? `#${n.id}` : n?.className ? `${n.nodeName}.${String(n.className).split(" ").slice(0, 2).join(".")}` : n?.nodeName;
        window.__cls.fontes.push({ valor: +e.value.toFixed(4), nome, de: s.previousRect?.y, para: s.currentRect?.y });
      }
    }
  }).observe({ type: "layout-shift", buffered: true });
});

await pagina.goto(`${BASE}/login`, { waitUntil: "networkidle2" });
await pagina.type("#email", conta);
await pagina.type("#senha", SENHA);
await Promise.all([pagina.waitForNavigation({ waitUntil: "networkidle2" }), pagina.click("#btn-entrar")]);

// Mesmas condições do Lighthouse para celular: 4G lenta e processador 4x mais lento.
if (process.env.LENTO !== "0") {
  await pagina.emulateCPUThrottling(4);
  await pagina.emulateNetworkConditions({ download: 1.6 * 1024 * 1024 / 8, upload: 750 * 1024 / 8, latency: 150 });
}

for (const caminho of paginas) {
  await pagina.setViewport(CELULAR);
  await pagina.goto(`${BASE}${caminho}`, { waitUntil: "networkidle2" });
  await new Promise((r) => setTimeout(r, 6000));
  const { total, fontes } = await pagina.evaluate(() => window.__cls);
  const maiores = fontes.sort((a, b) => b.valor - a.valor).slice(0, 6);
  console.log(`\n${caminho}  CLS ${total.toFixed(3)}`);
  for (const f of maiores) console.log(`   ${f.valor}  ${f.nome}  y ${f.de} → ${f.para}`);
  const estouros = [];
  for (const w of LARGURAS) {
    await pagina.setViewport({ width: w, height: 900 });
    await new Promise((r) => setTimeout(r, 300));
    const sobra = await pagina.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    if (sobra > 0) estouros.push(`${w}px (+${sobra})`);
  }
  console.log(`   rolagem horizontal: ${estouros.length ? estouros.join(", ") : "nenhuma nas 10 larguras"}`);
}
await navegador.close();
