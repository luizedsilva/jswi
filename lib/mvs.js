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
 *     output: (valor) => ...,          // chamado a cada ESCR
 *     input: () => Promise<number>,    // chamado a cada LEIA
 *     maxJumps: 100000,                // limite de desvios (proteção contra laço infinito)
 *   });
 *   vm.stop();                         // interrompe
 *   vm.done.then(({ status, message }) => ...);  // status: "ok" | "stopped" | "error"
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
          M.push(...Array(k).fill(0));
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
          binary((a, b) => Math.trunc(a / b));
          return false;
        case "CMME":
          binary((a, b) => a < b);
          return false;
        case "CMMA":
          binary((a, b) => a > b);
          return false;
        case "CMIG":
          binary((a, b) => a == b);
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
        case "ESCR":
          output(pop());
          return false;
        case "LEIA":
          M.push(await input());
          return false;
        case "SVCP":
          M.push(i + 2);
          return false;
        case "ENSP":
          M.push(D);
          D = M.length;
          return false;
        case "RTSP": {
          const oldD = pop();
          const ret = pop();
          M.splice(-k, k);
          i = ret;
          D = oldD;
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
      },
      state: () => ({ i, D, s: M.length - 1, M: M.slice() }),
    };
  }

  const api = { run };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else global.JSimplesMVS = api;
})(typeof window !== "undefined" ? window : globalThis);
