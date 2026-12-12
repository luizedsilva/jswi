/*
 * MVS — Máquina Virtual Simples.
 *
 * Adaptação de jsimples/app/src/core/mvs/mvs.js para uso sem React e sem módulos ES:
 * define a global JSimplesMVS (no navegador) ou module.exports (no Node).
 * A semântica das instruções é a mesma do jsimples; só a execução foi reorganizada
 * num laço assíncrono que devolve o controle ao navegador a cada FRAME_BUDGET_MS.
 *
 * Uso:
 *   const vm = JSimplesMVS.run(codigoMVS, {
 *     output: (valor) => ...,          // chamado a cada ESCR; com ESCR n (n > 1), recebe a lista dos n valores
 *     input: (tipo) => Promise<valor>, // chamado a cada LEIA; tipo: "inteiro", "real",
 *                                      // "logico" ou "literal" (argumento do LEIA)
 *     maxJumps: 100000,                // limite de desvios (proteção contra laço infinito)
 *   });
 *   vm.stop();                         // interrompe
 *
 * Passo a passo (depurador): com step: true a máquina para antes de cada instrução e
 * chama onPause(estado); vm.next() executa uma instrução e vm.resume() segue até o fim.
 * estado = { i, D, s, M, frames }: frames lista os registros de ativação abertos
 * ({ label, D }), na ordem das chamadas.
 * Com pauseWhen(i, profundidade, state) a máquina para só quando a função devolve true
 * (o depurador de alto nível para no início de comandos); profundidade = frames abertos.
 *   vm.done.then(({ status, message }) => ...);  // status: "ok" | "stopped" | "error"
 *
 * Cada posição da Pilha M guarda um valor completo: inteiro ou real (number),
 * logico (true/false) ou literal (string). Instruções além das 31 da MVS original:
 * DIVR (divisão real) e o argumento opcional de LEIA, que diz o tipo a ler.
 */
(function (global) {
  "use strict";

  const FRAME_BUDGET_MS = 12;
  const now = () =>
    typeof performance !== "undefined" ? performance.now() : Date.now();
  const yieldToHost = () =>
    new Promise((resolve) =>
      typeof requestAnimationFrame === "function"
        ? requestAnimationFrame(() => resolve())
        : setTimeout(resolve, 0)
    );

  function run(code, options) {
    const opts = options || {};
    const output = opts.output || (() => {});
    const input = opts.input || (() => Promise.resolve(0));
    const maxJumps = opts.maxJumps || 100000;

    const labels = new Map();
    code.forEach((reg, i) => {
      if (reg.label != null && reg.label !== "" && !labels.has(reg.label)) {
        labels.set(reg.label, i);
      }
    });
    const target = (label) => (labels.has(label) ? labels.get(label) : -1);

    const M = [];
    let i = 0; // próxima instrução
    let D = -1; // base do registro de ativação
    let jumps = 0;
    let running = true;
    let paused = !!opts.step; // no passo a passo, para antes de cada instrução
    let release = null;
    const frames = [];
    const state = () => ({ i, D, s: M.length - 1, M: M.slice(), frames: frames.map((f) => ({ ...f })) });

    const pop = () => M.pop();
    const binary = (fn) => {
      const b = pop();
      const a = pop();
      M.push(fn(a, b));
    };

    // Executa uma instrução; devolve true se houve desvio (i já foi ajustado).
    async function step(reg) {
      const k = reg.parameter;
      switch (reg.instruction) {
        case "INPP":
        case "NADA":
        case "FIMP":
          return false;
        case "AMEM":
          // AMEM n v: n posições com o valor inicial v (F, "" …); sem v, com 0
          M.push(...Array(k).fill(reg.value === undefined ? 0 : reg.value));
          return false;
        case "DMEM":
          M.splice(-k, k);
          return false;
        case "CRVG":
          M.push(M[k]);
          return false;
        case "CRCT":
          M.push(k);
          return false;
        case "ARZG":
          M[k] = pop();
          return false;
        case "SOMA":
          binary((a, b) => a + b);
          return false;
        case "SUBT":
          binary((a, b) => a - b);
          return false;
        case "MULT":
          binary((a, b) => a * b);
          return false;
        case "DIVI":
          if (M[M.length - 1] === 0) throw new Error("Divisão por zero (DIVI).");
          binary((a, b) => Math.trunc(a / b));
          return false;
        case "DIVR":
          if (M[M.length - 1] === 0) throw new Error("Divisão por zero (DIVR).");
          binary((a, b) => a / b);
          return false;
        case "CMME":
          binary((a, b) => a < b);
          return false;
        case "CMMA":
          binary((a, b) => a > b);
          return false;
        case "CMIG":
          binary((a, b) => a === b);
          return false;
        case "CONJ":
          binary((a, b) => a && b);
          return false;
        case "DISJ":
          binary((a, b) => a || b);
          return false;
        case "NEGA":
          M.push(!pop());
          return false;
        case "DSVS":
          i = target(k);
          return true;
        case "DSVF":
          if (!pop()) {
            i = target(k);
            return true;
          }
          return false;
        case "ESCR": {
          // ESCR n: escreve os n valores do topo numa linha (sem argumento, só o topo)
          const n = k || 1;
          const vals = M.splice(M.length - n, n);
          output(n === 1 ? vals[0] : vals);
          return false;
        }
        case "LEIA":
          M.push(await input(k || "inteiro"));
          return false;
        case "SVCP":
          M.push(i + 2);
          return false;
        case "ENSP":
          M.push(D);
          D = M.length;
          frames.push({ label: reg.label, D });
          return false;
        case "RTSP": {
          const oldD = pop();
          const ret = pop();
          M.splice(-k, k);
          i = ret;
          D = oldD;
          frames.pop();
          return true;
        }
        case "CRVL":
          M.push(M[D + k]);
          return false;
        case "ARZL":
          M[D + k] = pop();
          return false;
        case "CREL":
          M.push(D + k);
          return false;
        case "CREG":
          M.push(k);
          return false;
        case "CRVI":
          M.push(M[M[D + k]]);
          return false;
        case "ARMI":
          M[M[D + k]] = pop();
          return false;
        default:
          throw new Error(`Instrução desconhecida: ${reg.instruction}`);
      }
    }

    async function loop() {
      let frameStart = now();
      let count = 0;
      while (running) {
        const reg = code[i];
        if (paused || (opts.pauseWhen && opts.pauseWhen(i, frames.length, state))) {
          if (opts.onPause) opts.onPause(state());
          await new Promise((resolve) => (release = resolve));
          release = null;
          if (!running) break;
          frameStart = now();
        }
        if (!reg || reg.instruction === "FIMP") return { status: "ok" };
        const jumped = await step(reg);
        if (reg.instruction === "LEIA") frameStart = now();
        if (jumped) {
          if (++jumps >= maxJumps) {
            return {
              status: "error",
              message:
                `Execução interrompida: o programa atingiu o limite de ` +
                `${maxJumps.toLocaleString("pt-BR")} desvios (DSVS, DSVF, RTSP). ` +
                `Verifique se há um laço infinito.`,
            };
          }
        } else {
          i++;
        }
        if (++count % 256 === 0 && now() - frameStart > FRAME_BUDGET_MS) {
          await yieldToHost();
          frameStart = now();
        }
      }
      return { status: "stopped", message: "Execução interrompida pelo usuário." };
    }

    const done = loop().catch((e) =>
      running
        ? { status: "error", message: e.message }
        : { status: "stopped", message: "Execução interrompida pelo usuário." }
    );
    return {
      done,
      stop() {
        running = false;
        if (release) release();
      },
      next() {
        if (release) release();
      },
      resume() {
        paused = false;
        if (release) release();
      },
      state,
    };
  }

  /* Converte o texto digitado para o tipo pedido pelo LEIA.
     Devolve { ok: true, value } ou { ok: false, message }. */
  function parseInput(text, type) {
    const t = String(text).trim();
    switch (type || "inteiro") {
      case "inteiro":
        return /^[-+]?\d+$/.test(t)
          ? { ok: true, value: parseInt(t, 10) }
          : { ok: false, message: "digite um número inteiro" };
      case "real": {
        const u = t.replace(",", ".");
        return /^[-+]?(\d+\.?\d*|\.\d+)([eE][-+]?\d+)?$/.test(u)
          ? { ok: true, value: parseFloat(u) }
          : { ok: false, message: "digite um número real, como 3,5" };
      }
      case "logico": {
        const u = t.toLowerCase();
        if (u === "v" || u === "verdadeiro") return { ok: true, value: true };
        if (u === "f" || u === "falso") return { ok: true, value: false };
        return { ok: false, message: "digite V ou F" };
      }
      case "literal":
        return { ok: true, value: String(text) };
    }
    return { ok: false, message: `tipo desconhecido: ${type}` };
  }

  // Como os valores aparecem para o usuário: lógicos como V e F e reais com vírgula
  // decimal (7,5), como se escreve em português.
  function format(v) {
    if (v === true) return "V";
    if (v === false) return "F";
    if (typeof v === "number") return String(v).replace(".", ",");
    return String(v);
  }

  const HINTS = {
    inteiro: "digite um inteiro e tecle Enter",
    real: "digite um número real e tecle Enter",
    logico: "digite V ou F e tecle Enter",
    literal: "digite um texto e tecle Enter",
  };

  const api = { run, parseInput, format, hints: HINTS };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else global.JSimplesMVS = api;
})(typeof window !== "undefined" ? window : globalThis);
