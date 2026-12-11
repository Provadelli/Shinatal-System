// Shinatal — utilidades de UI compartilhadas entre todas as páginas.
// Sem dependências externas além do DOM. Módulo ES (importado com <script type="module">).
import { prenderFoco } from "./acessibilidade.js";

/** Escapa `& < > " '` para uso seguro dentro de innerHTML — usar sempre que um texto vindo do
 * usuário/banco (nome, cargo, motivo, descrição etc.) for interpolado num template HTML, para
 * evitar XSS armazenado. Não é necessário para atribuições a .textContent/.value, que já escapam
 * sozinhas. */
function escaparHTML(valor) {
  const mapa = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
  return String(valor ?? "").replace(/[&<>"']/g, (c) => mapa[c]);
}

/** HTML do avatar (foto ou iniciais) de um usuário — usado no "canto" do header. */
function construirAvatarHTML(usuario) {
  const iniciais = (usuario?.nome || "?").trim().split(/\s+/).slice(0, 2).map((s) => s[0]).join("").toUpperCase();
  return usuario?.fotoBase64
    ? `<img src="${escaparHTML(usuario.fotoBase64)}" alt="${escaparHTML(usuario.nome)}" class="w-full h-full object-cover" />`
    : iniciais;
}

/**
 * Preenche o avatar-link do header mobile e dá a ele um nome acessível que CONTÉM o que está
 * visível (WCAG 2.5.3): sem foto, o link mostra as iniciais, então o nome é "AS — Meu perfil";
 * com foto, só "Meu perfil" (a imagem entra como decorativa, o nome já diz para onde o link leva).
 */
function preencherAvatarLink(elemento, usuario) {
  if (!elemento) return;
  elemento.innerHTML = construirAvatarHTML(usuario);
  const img = elemento.querySelector("img");
  if (img) img.alt = "";
  const iniciais = img ? "" : elemento.textContent.trim();
  elemento.setAttribute("aria-label", iniciais ? `${iniciais}, Meu perfil` : "Meu perfil");
}

/**
 * Lê um arquivo de imagem, redimensiona (mantendo a proporção, lado maior = tamanhoMax) num
 * <canvas> offscreen e devolve um data URL JPEG comprimido. Necessário porque este projeto não
 * tem Cloud Storage (plano Spark) — fotoBase64 é sempre gravada inline em usuarios/{uid}, e o
 * Firestore limita cada documento a ~1MiB; uma foto de celular sem esse redimensionamento nunca
 * caberia.
 * @param {File} arquivo
 * @param {{tamanhoMax?: number, qualidade?: number}} [opcoes]
 * @returns {Promise<string>} data URL "data:image/jpeg;base64,..."
 */
function redimensionarImagemParaBase64(arquivo, { tamanhoMax = 256, qualidade = 0.8 } = {}) {
  return new Promise((resolve, reject) => {
    const leitor = new FileReader();
    leitor.onload = (e) => {
      const img = new Image();
      img.onload = () => {
        const escala = Math.min(tamanhoMax / img.width, tamanhoMax / img.height, 1);
        const canvas = document.createElement("canvas");
        canvas.width = Math.round(img.width * escala);
        canvas.height = Math.round(img.height * escala);
        canvas.getContext("2d").drawImage(img, 0, 0, canvas.width, canvas.height);
        resolve(canvas.toDataURL("image/jpeg", qualidade));
      };
      img.onerror = () => reject(new Error("Não foi possível carregar a imagem."));
      img.src = e.target.result;
    };
    leitor.onerror = () => reject(new Error("Não foi possível ler o arquivo."));
    leitor.readAsDataURL(arquivo);
  });
}

/** Formata um número em Real brasileiro. */
function formatarMoeda(valor) {
  const numero = Number.isFinite(valor) ? valor : 0;
  return numero.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
}

/** Converte a carga horária diária salva (8/6/4, ver calculo-shinatal.js) para o texto de
 * jornada semanal exibido em toda a UI (dia × 5 dias úteis). O cálculo do fundo continua em
 * horas diárias — isto é só formatação de exibição. */
function formatarJornadaSemanal(cargaHorariaDiaria) {
  const n = Number(cargaHorariaDiaria);
  if (!Number.isFinite(n) || n <= 0) return "Não informado";
  return `${n * 5}h semanais`;
}

/** Formata uma data ISO (yyyy-mm-dd) para dd/mm/aaaa. */
function formatarData(isoOuData) {
  const d = isoOuData instanceof Date ? isoOuData : new Date(isoOuData + "T00:00:00");
  if (Number.isNaN(d.getTime())) return "Não informado";
  return d.toLocaleDateString("pt-BR");
}

/** Formata um mês/ano "aaaa-mm" (ex.: input type="month") para "mm/aaaa". */
function formatarMesAno(mesAno) {
  const [ano, mes] = (mesAno || "").split("-");
  if (!ano || !mes) return "Não informado";
  return `${mes}/${ano}`;
}

/** Formata um Timestamp do Firestore (ou Date/ISO) para "dd/mm/aaaa às HH:mm". */
function formatarDataHora(valor) {
  const d = valor?.toDate ? valor.toDate() : (valor instanceof Date ? valor : new Date(valor));
  if (Number.isNaN(d.getTime())) return "Não informado";
  return `${d.toLocaleDateString("pt-BR")} às ${d.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })}`;
}

/**
 * Mostra uma notificação "toast" no canto inferior da tela.
 * tipo: 'sucesso' | 'erro' | 'info'
 */
/**
 * Contêiner dos toasts, com duas regiões vivas: `status` (educada — sucesso/informação) e
 * `alert` (assertiva — erro). Criado no carregamento da página, vazio: um leitor de tela só
 * anuncia com segurança o que é inserido numa região que JÁ existia (WCAG 4.1.3). Antes o
 * contêiner nascia junto com a primeira mensagem e não tinha papel nenhum — as mensagens de
 * erro e de sucesso eram só visuais.
 */
function obterContainerToast() {
  let container = document.getElementById("toast-container");
  if (container) return container;
  container = document.createElement("div");
  container.id = "toast-container";
  container.className =
    "fixed z-[9999] bottom-4 md:bottom-6 left-1/2 -translate-x-1/2 flex flex-col gap-2 items-center w-[calc(100%-2rem)] max-w-sm pointer-events-none";
  container.innerHTML =
    `<div data-toast-regiao="status" role="status" aria-live="polite" class="flex flex-col gap-2 items-center w-full"></div>` +
    `<div data-toast-regiao="alerta" role="alert" class="flex flex-col gap-2 items-center w-full"></div>`;
  document.body.appendChild(container);
  return container;
}
if (document.body) obterContainerToast();

function mostrarToast(mensagem, tipo = "info") {
  const container = obterContainerToast();

  const cores = {
    sucesso: "bg-secondary text-on-secondary",
    erro: "bg-christmas-red text-white",
    info: "bg-primary text-on-primary"
  };
  const icones = { sucesso: "check_circle", erro: "error", info: "info" };

  const toast = document.createElement("div");
  toast.className = `pointer-events-auto w-full shadow-lg rounded-lg px-4 py-3 flex items-center gap-2 font-body text-body-md ${cores[tipo] || cores.info} animate-[toast-in_0.25s_ease-out]`;
  toast.innerHTML = `<span class="material-symbols-outlined text-xl" aria-hidden="true">${icones[tipo] || icones.info}</span><span>${escaparHTML(mensagem)}</span>`;
  container.querySelector(`[data-toast-regiao="${tipo === "erro" ? "alerta" : "status"}"]`).appendChild(toast);

  // Tempo proporcional ao texto (5 a 10 s) e pausado enquanto o ponteiro está sobre a mensagem —
  // 4,2 s fixos não bastavam para ler as mensagens longas (WCAG 2.2.1).
  const duracaoMs = Math.min(10000, Math.max(5000, 2500 + String(mensagem).length * 70));
  let temporizador;
  const remover = () => {
    toast.style.transition = "opacity 0.3s ease, transform 0.3s ease";
    toast.style.opacity = "0";
    toast.style.transform = "translateY(8px)";
    setTimeout(() => toast.remove(), 300);
  };
  const agendar = () => { temporizador = setTimeout(remover, duracaoMs); };
  toast.addEventListener("mouseenter", () => clearTimeout(temporizador));
  toast.addEventListener("mouseleave", agendar);
  agendar();
}

/**
 * Renderiza um widget Cloudflare Turnstile em `containerId` usando a API JS explícita (em vez do
 * modo automático `cf-turnstile`, que depende de timing entre o <script> externo e este módulo
 * ES — a API explícita evita a corrida). Resolve com o id do widget (usado depois para ler o
 * token e para resetar em caso de falha), ou `null` se o Turnstile ainda não foi configurado
 * (site key placeholder — ver turnstile-config.js e docs/guias/SETUP.md).
 */
function montarTurnstile(containerId, siteKey) {
  return new Promise((resolve) => {
    const container = document.getElementById(containerId);
    if (!container || !siteKey || siteKey.startsWith("SUBSTITUA")) {
      resolve(null);
      return;
    }
    (function aguardarScript() {
      if (!window.turnstile) { setTimeout(aguardarScript, 80); return; }
      resolve(window.turnstile.render(container, { sitekey: siteKey, theme: "light" }));
    })();
  });
}

/** Token atual do widget Turnstile (string vazia se ainda não resolvido ou não configurado). */
function tokenTurnstile(widgetId) {
  if (widgetId == null || !window.turnstile) return "";
  return window.turnstile.getResponse(widgetId) || "";
}

/** Reseta o widget Turnstile — chamar após qualquer falha, já que cada token é de uso único. */
function resetarTurnstile(widgetId) {
  if (widgetId != null && window.turnstile) window.turnstile.reset(widgetId);
}

/** Liga o botão "olho" de mostrar/ocultar senha a um input de senha. */
function ligarToggleSenha(botaoId, inputId) {
  const botao = document.getElementById(botaoId);
  const input = document.getElementById(inputId);
  const icone = botao?.querySelector(".material-symbols-outlined");
  if (!botao || !input || !icone) return;
  botao.addEventListener("click", () => {
    // Só troca o glifo do <span> do ícone — nunca o textContent do botão inteiro, que apagaria
    // o <span class="material-symbols-outlined" aria-hidden="true"> e mostraria o nome do ícone como texto puro.
    const senhaFicaVisivel = input.type === "password";
    input.type = senhaFicaVisivel ? "text" : "password";
    icone.textContent = senhaFicaVisivel ? "visibility_off" : "visibility";
    botao.setAttribute("aria-label", senhaFicaVisivel ? "Ocultar senha" : "Mostrar senha");
  });
}

/**
 * Modal de confirmação genérico (substitui window.confirm()). Cria o próprio DOM sob demanda —
 * nenhuma página precisa de markup próprio — e empilha acima de qualquer modal já aberto, com
 * seu próprio backdrop/Esc (não reaproveita o listener genérico de fechar-modal da página, pra
 * não fechar um modal pai por engano).
 * @param {{titulo?: string, mensagem: string, textoConfirmar?: string, textoCancelar?: string, perigo?: boolean}} opcoes
 * @returns {Promise<boolean>}
 */
function confirmarAcao({ titulo = "Confirmar ação", mensagem, textoConfirmar = "Confirmar", textoCancelar = "Cancelar", perigo = false }) {
  return new Promise((resolve) => {
    const overlay = document.createElement("div");
    overlay.className = "fixed inset-0 z-[100] flex items-center justify-center p-4 bg-inverse-surface/40";
    overlay.innerHTML = `
      <div class="painel-confirmacao glass-card-active !bg-white rounded-xl p-6 w-full max-w-sm" role="alertdialog" aria-modal="true" aria-labelledby="confirmar-acao-titulo" aria-describedby="confirmar-acao-mensagem">
        <h2 id="confirmar-acao-titulo" class="font-display text-headline-md text-on-surface mb-2">${escaparHTML(titulo)}</h2>
        <p id="confirmar-acao-mensagem" class="font-body text-body-md text-on-surface-variant mb-6">${escaparHTML(mensagem)}</p>
        <div class="flex gap-3">
          <button type="button" data-cancelar class="btn-fantasma flex-1">${escaparHTML(textoCancelar)}</button>
          <button type="button" data-confirmar class="btn-primario flex-1 ${perigo ? "!bg-christmas-red" : ""}">${escaparHTML(textoConfirmar)}</button>
        </div>
      </div>`;
    // Quem tinha o foco antes (o botão "Excluir" da linha, p.ex.) recebe-o de volta ao fechar.
    const origemDoFoco = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    document.body.appendChild(overlay);
    const soltarFoco = prenderFoco(overlay);

    function concluir(resultado) {
      document.removeEventListener("keydown", aoTeclar);
      soltarFoco();
      overlay.remove();
      if (origemDoFoco && document.contains(origemDoFoco)) origemDoFoco.focus();
      resolve(resultado);
    }
    function aoTeclar(e) {
      if (e.key === "Escape") concluir(false);
    }
    overlay.querySelector("[data-cancelar]").addEventListener("click", () => concluir(false));
    overlay.querySelector("[data-confirmar]").addEventListener("click", () => concluir(true));
    overlay.addEventListener("click", (e) => { if (e.target === overlay) concluir(false); });
    document.addEventListener("keydown", aoTeclar);
    // Ação destrutiva: o foco inicial vai para "Cancelar", para um Enter por reflexo não excluir.
    overlay.querySelector(perigo ? "[data-cancelar]" : "[data-confirmar]").focus();
  });
}

/** Marca o item ativo da navegação (topo e dock inferior) pelo data-nav. */
function marcarNavAtiva(chave) {
  document.querySelectorAll(`[data-nav]`).forEach((el) => {
    const ativo = el.dataset.nav === chave;
    el.classList.toggle("nav-ativo", ativo);
    if (ativo) el.setAttribute("aria-current", "page");
    else el.removeAttribute("aria-current");
  });
}

/** Alterna a exibição de um bloco (accordion), gira o ícone associado e informa o estado ao
 * leitor de tela pelo `aria-expanded` do botão que disparou (`gatilho`). */
function alternarAccordion(conteudoId, iconeId, gatilho = null) {
  const conteudo = document.getElementById(conteudoId);
  const icone = document.getElementById(iconeId);
  if (!conteudo) return;
  const abrindo = conteudo.classList.contains("hidden");
  conteudo.classList.toggle("hidden");
  if (gatilho) gatilho.setAttribute("aria-expanded", String(abrindo));
  if (icone) icone.style.transform = abrindo ? "rotate(180deg)" : "rotate(0deg)";
}

/** Máscara simples de contador regressivo mm:ss para reenvio de código. */
function iniciarContagemReenvio(botaoId, segundos = 60) {
  const botao = document.getElementById(botaoId);
  if (!botao) return;
  let restante = segundos;
  botao.disabled = true;
  // Guarda o HTML (não só o texto) para devolver o ícone junto; com textContent o nome do ícone
  // ("mail") voltava como palavra solta ao fim da contagem.
  const conteudoOriginal = botao.dataset.conteudoOriginal || botao.innerHTML;
  botao.dataset.conteudoOriginal = conteudoOriginal;
  const intervalo = setInterval(() => {
    restante -= 1;
    botao.textContent = `Reenviar em ${restante}s`;
    if (restante <= 0) {
      clearInterval(intervalo);
      botao.disabled = false;
      botao.innerHTML = conteudoOriginal;
    }
  }, 1000);
}

/**
 * Anima um número crescendo de 0 até `valorFinal` (requestAnimationFrame). Se o usuário
 * preferir menos movimento, pula direto para o valor final.
 * @param {HTMLElement} elemento
 * @param {number} valorFinal
 * @param {{duracaoMs?: number, formatador?: (v: number) => string}} opcoes
 */
function animarNumero(elemento, valorFinal, { duracaoMs = 1200, formatador = (v) => Math.round(v).toString() } = {}) {
  if (!elemento) return;
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
    elemento.textContent = formatador(valorFinal);
    return;
  }
  const inicio = performance.now();
  function passo(agora) {
    const progresso = Math.min((agora - inicio) / duracaoMs, 1);
    const suavizado = 1 - Math.pow(1 - progresso, 3); // ease-out cúbico
    elemento.textContent = formatador(valorFinal * suavizado);
    if (progresso < 1) requestAnimationFrame(passo);
  }
  requestAnimationFrame(passo);
}

/**
 * Mostra um valor em que cada algarismo gira até o lugar, da direita para a esquerda, como um
 * mostrador. Só a primeira exibição parte do zero; depois, gira apenas o que mudou. O leitor de
 * tela recebe o texto inteiro. Com movimento reduzido ou pausado, o texto aparece pronto.
 * @param {HTMLElement} elemento
 * @param {string} texto valor já formatado (ex.: "R$ 2.700,00")
 */
function rolarValor(elemento, texto) {
  if (!elemento || elemento.dataset.valor === texto) return;
  elemento.dataset.valor = texto;
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches || document.documentElement.classList.contains("movimento-pausado")) {
    elemento.textContent = texto;
    return;
  }
  const ehAlgarismo = (c) => c >= "0" && c <= "9";
  const molde = texto.replace(/d/g, "0");
  let mostrador = elemento.querySelector(".mostrador");
  if (!mostrador || mostrador.dataset.molde !== molde) {
    elemento.textContent = "";
    const lido = document.createElement("span");
    lido.className = "sr-only";
    mostrador = document.createElement("span");
    mostrador.className = "mostrador";
    mostrador.dataset.molde = molde;
    mostrador.setAttribute("aria-hidden", "true");
    [...texto].forEach((c, i) => {
      const casa = document.createElement("span");
      casa.style.setProperty("--ordem", texto.length - 1 - i);
      if (ehAlgarismo(c)) {
        casa.className = "mostrador-casa";
        const fita = document.createElement("span");
        fita.className = "mostrador-fita";
        for (let n = 0; n < 10; n++) fita.appendChild(document.createElement("span")).textContent = n;
        casa.appendChild(fita);
      } else {
        casa.className = "mostrador-sinal";
        casa.textContent = c === " " || c === " " ? " " : c;
      }
      mostrador.appendChild(casa);
    });
    elemento.append(lido, mostrador);
  }
  elemento.querySelector(".sr-only").textContent = texto;
  const girar = (tentativa = 0) => {
    // Espera a tela de carregamento sair: senão o giro acontece escondido.
    const tela = document.getElementById("tela-carregamento");
    if (tela && !tela.classList.contains("tela-carregamento-oculta") && tentativa < 80) {
      setTimeout(() => girar(tentativa + 1), 100);
      return;
    }
    mostrador.getBoundingClientRect(); // fixa o zero na tela antes de girar
    mostrador.classList.add("mostrador--pronto");
    const atual = elemento.dataset.valor;
    [...atual].forEach((c, i) => {
      const fita = mostrador.children[i]?.querySelector(".mostrador-fita");
      if (fita && ehAlgarismo(c)) fita.style.transform = `translateY(${c * -10}%)`;
    });
  };
  girar();
}

/**
 * Revela com fade + leve subida os elementos que casam com `seletor` conforme entram na tela
 * (usa IntersectionObserver, uma única vez por elemento). Se o usuário preferir menos movimento,
 * mostra tudo de uma vez, sem observar nada.
 */
function ativarRevelacaoAoRolar(seletor = "[data-reveal]") {
  const elementos = document.querySelectorAll(seletor);
  if (!elementos.length) return;

  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
    elementos.forEach((el) => el.classList.add("is-visible"));
    return;
  }

  const observer = new IntersectionObserver((entradas, obs) => {
    entradas.forEach((entrada) => {
      if (entrada.isIntersecting) {
        entrada.target.classList.add("is-visible");
        obs.unobserve(entrada.target);
      }
    });
  }, { threshold: 0 }); // 0, nunca uma fração: bloco mais alto que a tela não chegaria nela e ficaria invisível

  elementos.forEach((el) => {
    el.classList.add("reveal-on-scroll");
    observer.observe(el);
  });
}

/**
 * Pausa (animation-play-state, via a classe .anim-pausada) elementos com animação CSS contínua
 * assim que saem da viewport, e retoma ao voltar — pensado pras faixas decorativas em loop
 * infinito (marquees de texto/fotos/valores), que sem isso continuam animando indefinidamente
 * mesmo depois que o usuário rola bem além delas, gastando CPU/GPU à toa numa sessão de scroll
 * longa. Usa a classe "anim-pausada", só que
 * aqui a pausa é por visibilidade na tela, não por aba oculta.
 */
function pausarAnimacaoForaDaTela(seletor) {
  const elementos = document.querySelectorAll(seletor);
  if (!elementos.length || !("IntersectionObserver" in window)) return;
  const observer = new IntersectionObserver((entradas) => {
    entradas.forEach((entrada) => {
      entrada.target.classList.toggle("anim-pausada", !entrada.isIntersecting);
    });
  }, { threshold: 0 });
  elementos.forEach((el) => observer.observe(el));
}

/**
 * Mede a altura real do header fixo (.header-flutuante — só o que estiver de fato visível,
 * desktop ou mobile) e publica como --altura-header no :root, consumida por .pt-header-fixo
 * (styles.css). Sem isso, .pt-header-fixo usa um valor fixo que assume o header sempre com uma
 * linha só — quando a nav quebra em 2 linhas (poucos itens já não cabem, zoom do navegador,
 * fonte maior), o conteúdo da página fica embaixo do header fixo. Roda ao carregar, em resize, e
 * observa o próprio header via ResizeObserver (pega mudanças de altura que não vêm de um resize
 * da janela, como a nav quebrando linha ou a fonte terminando de carregar).
 */
function sincronizarAlturaHeader() {
  const headers = document.querySelectorAll(".header-flutuante");
  if (!headers.length) return;

  const aplicar = () => {
    // offsetParent não serve aqui: é sempre null pra elementos position:fixed (é o próprio caso
    // do header), independente de estarem visíveis. getClientRects().length é o jeito correto de
    // checar "está renderizado" (fica vazio só quando o elemento ou um ancestral tem display:none
    // — exatamente o que as classes hidden/md:flex do Tailwind alternam).
    const altura = [...headers]
      .filter((el) => el.getClientRects().length > 0)
      .reduce((max, el) => Math.max(max, el.getBoundingClientRect().height), 0);
    if (altura > 0) document.documentElement.style.setProperty("--altura-header", `${altura}px`);
  };

  aplicar();
  window.addEventListener("resize", aplicar);
  if (window.ResizeObserver) {
    const observer = new ResizeObserver(aplicar);
    headers.forEach((el) => observer.observe(el));
  }
}

/** Atrasa a chamada de fn até `ms` depois da última invocação — usado em buscas locais e em
 * listeners onSnapshot que podem emitir em rajada, pra evitar refazer trabalho de render a cada
 * disparo. */
function debounce(fn, ms) {
  let temporizador;
  return (...args) => {
    clearTimeout(temporizador);
    temporizador = setTimeout(() => fn(...args), ms);
  };
}

/** Item de lista para lista vazia ou erro de carregamento, igual em todas as telas de registro. */
function itemEstadoVazio(icone, titulo, texto = "") {
  return `<li class="estado-vazio"><span class="material-symbols-outlined" aria-hidden="true">${icone}</span><p class="estado-vazio-titulo">${escaparHTML(titulo)}</p>${texto ? `<p>${escaparHTML(texto)}</p>` : ""}</li>`;
}

/** Linha padrão das listas de registro: o que aconteceu à esquerda, quando (e o selo) à direita. */
function itemRegistro({ titulo, detalhe = "", data = "", selo = "", extra = "" }) {
  return `
      <li>
        <div class="registro-corpo">
          <p class="registro-titulo">${titulo}</p>
          ${detalhe ? `<p class="registro-detalhe">${detalhe}</p>` : ""}
          ${extra}
        </div>
        ${data || selo ? `<div class="registro-meta">${selo}${data ? `<span class="registro-data">${data}</span>` : ""}</div>` : ""}
      </li>`;
}

export {
  itemEstadoVazio,
  itemRegistro,
  rolarValor,
  escaparHTML,
  debounce,
  construirAvatarHTML,
  preencherAvatarLink,
  redimensionarImagemParaBase64,
  sincronizarAlturaHeader,
  formatarMoeda,
  formatarJornadaSemanal,
  formatarData,
  formatarMesAno,
  formatarDataHora,
  mostrarToast,
  ligarToggleSenha,
  montarTurnstile,
  tokenTurnstile,
  resetarTurnstile,
  confirmarAcao,
  marcarNavAtiva,
  alternarAccordion,
  iniciarContagemReenvio,
  animarNumero,
  ativarRevelacaoAoRolar,
  pausarAnimacaoForaDaTela
};
