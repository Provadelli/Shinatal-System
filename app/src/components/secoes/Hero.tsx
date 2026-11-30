import { useEffect, useRef } from "react";
// m (não motion): com LazyMotion no App, o motor de animação carrega à parte, fora do pacote inicial.
import { m as motion } from "framer-motion";
import { ArrowDown, Pause, Play } from "lucide-react";
import { BotaoPilula } from "@/components/ui/botao-pilula";
import { EASE_BRAND } from "@/lib/movimento";

// ---------------------------------------------------------------------------------------------
// Vídeo do topo — duas versões leves: vertical (celular em pé) e horizontal (computador). Fica
// só no pôster com "reduzir movimento", Data Saver ou 2G. O download começa com o navegador
// ocioso, depois do carregamento, para não disputar banda com a primeira tela.
// ---------------------------------------------------------------------------------------------
function useVideoDeFundo(ref: React.RefObject<HTMLVideoElement>) {
  useEffect(() => {
    const video = ref.current;
    if (!video) return;
    const prefereReduzido = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const conexao = (navigator as Navigator & { connection?: { saveData?: boolean; effectiveType?: string } }).connection;
    const conexaoMuitoFraca = !!conexao && (conexao.saveData || ["slow-2g", "2g"].includes(conexao.effectiveType ?? ""));
    const podeAutoplay = !prefereReduzido && !conexaoMuitoFraca;
    let movimentoPausado = () => false;
    import("@legado/acessibilidade.js").then((m) => { movimentoPausado = m.movimentoPausado; });

    const aoMudarVisibilidade = () => {
      if (!podeAutoplay) return;
      if (document.hidden || movimentoPausado()) video.pause();
      else video.play().catch(() => {});
    };

    if (podeAutoplay) {
      // Lido por acessibilidade.js: "Pausar animações" só retoma o vídeo se o autoplay era permitido.
      video.dataset.autoplayPermitido = "1";
      const retrato = window.matchMedia("(max-aspect-ratio: 1/1)").matches;
      const iniciar = () => {
        if (video.src) return;
        video.src = (retrato ? video.dataset.srcRetrato : video.dataset.srcPaisagem) ?? "";
        video.preload = "auto";
        video.addEventListener("playing", () => video.classList.add("video-pronto"), { once: true });
        if (!movimentoPausado()) video.play().catch(() => {});
      };
      const quandoOcioso = () =>
        "requestIdleCallback" in window ? requestIdleCallback(iniciar, { timeout: 3000 }) : setTimeout(iniciar, 1500);
      if (document.readyState === "complete") quandoOcioso();
      else window.addEventListener("load", quandoOcioso, { once: true });
    }
    document.addEventListener("visibilitychange", aoMudarVisibilidade);
    return () => document.removeEventListener("visibilitychange", aoMudarVisibilidade);
  }, [ref]);
}

/** As palavras do título saem do desfoque e sobem ao lugar, uma depois da outra. */
const PALAVRAS = ["Bem-vindo", "ao", "Shinatal"];

/** Luz do sol que segue o cursor (só com mouse; uma escrita de estilo por quadro). */
function useLuzDoSol(ref: React.RefObject<HTMLElement>) {
  useEffect(() => {
    const secao = ref.current;
    if (!secao || !window.matchMedia("(hover: hover) and (pointer: fine) and (prefers-reduced-motion: no-preference)").matches) return;
    let x = 0, y = 0, quadro = 0;
    const aplicar = () => {
      quadro = 0;
      const caixa = secao.getBoundingClientRect();
      secao.style.setProperty("--luz-x", `${x - caixa.left}px`);
      secao.style.setProperty("--luz-y", `${y - caixa.top}px`);
      secao.dataset.luz = "";
    };
    const mover = (e: PointerEvent) => {
      x = e.clientX;
      y = e.clientY;
      if (!quadro) quadro = requestAnimationFrame(aplicar);
    };
    const sair = () => { delete secao.dataset.luz; };
    secao.addEventListener("pointermove", mover);
    secao.addEventListener("pointerleave", sair);
    return () => {
      cancelAnimationFrame(quadro);
      secao.removeEventListener("pointermove", mover);
      secao.removeEventListener("pointerleave", sair);
    };
  }, [ref]);
}

/** Entrada do apoio e das ações, depois da frase. 0.01 (não 0) por causa do LCP. */
const apoio = (atraso: number) => ({
  initial: { opacity: 0.01, y: 14 },
  animate: { opacity: 1, y: 0 },
  transition: { duration: 0.8, ease: EASE_BRAND, delay: atraso }
});

/** Topo: boas-vindas, apresentação ao centro e as duas ações. Nenhum valor do Fundo aparece aqui, a pedido da direção. */
export function Hero() {
  const secaoRef = useRef<HTMLElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const ano = new Date().getFullYear();
  useVideoDeFundo(videoRef);
  useLuzDoSol(secaoRef);

  return (
    <section ref={secaoRef} className="secao-hero-video hero-central">
      {/* O vídeo nasce numa janela ao centro e se abre até a tela inteira. */}
      <div className="hero-quadro">
        <video
          ref={videoRef}
          id="video-hero"
          data-video-fundo=""
          data-src-retrato="/assets/hero-retrato-v3.mp4"
          data-src-paisagem="/assets/hero-paisagem-v3.mp4"
          muted
          loop
          playsInline
          preload="none"
          disablePictureInPicture
          {...{ disableremoteplayback: "" }}
          aria-hidden="true"
          tabIndex={-1}
        />
      </div>
      <span aria-hidden="true" className="hero-luz" />
      {/* Ícone e texto trocados por js/acessibilidade.js (aria-pressed + .botao-movimento-texto). */}
      <button type="button" data-pausar-movimento="" aria-pressed="false" aria-label="Pausar animações da página" className="botao-movimento">
        <Pause className="icone-pausar h-5 w-5" aria-hidden="true" />
        <Play className="icone-retomar h-5 w-5" aria-hidden="true" />
        <span className="botao-movimento-texto">Pausar animações</span>
      </button>

      <div className="hero-video-conteudo">
        <motion.p {...apoio(0.5)} className="hero-selo">{`Programa de premiação voluntária de ${ano}`}</motion.p>

        <h1 className="hero-titulo">
          {PALAVRAS.map((palavra, i) => (
            <span key={palavra}>
              <motion.span
                className="hero-palavra"
                initial={{ opacity: 0.01, y: "0.4em", filter: "blur(12px)" }}
                animate={{ opacity: 1, y: "0em", filter: "blur(0px)" }}
                transition={{ duration: 1, ease: EASE_BRAND, delay: 0.65 + i * 0.1 }}
              >
                {palavra}
              </motion.span>{" "}
            </span>
          ))}
        </h1>

        <motion.div {...apoio(1.05)} className="hero-apoio">
          <p className="hero-lead">O reconhecimento de quem faz a Shine Rio acontecer.</p>
          <p className="hero-texto">Na Shine Rio, o ano termina com reconhecimento, gratidão e uma premiação.</p>
        </motion.div>

        <motion.div {...apoio(1.15)} className="hero-acoes">
          <BotaoPilula href="/login" estilo="solido" seta>Fazer login</BotaoPilula>
          <BotaoPilula href="/cadastro" estilo="vidro">Criar cadastro</BotaoPilula>
        </motion.div>

        <motion.p {...apoio(1.25)} className="hero-par">
          <span>Durante todo o ano, construímos juntos.</span>{" "}
          <span>No Natal, compartilhamos juntos.</span>
        </motion.p>
      </div>

      <a href="#como-funciona" className="link-claro hero-descer">
        Como funciona o Shinatal
        <ArrowDown className="h-4 w-4" aria-hidden="true" />
      </a>
    </section>
  );
}
