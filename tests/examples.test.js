// Compila e executa cada exemplo de lib/examples.js e confere a saída com o campo "expected".
// Uso: node tests/examples.test.js
const path = require("path");
const lib = (f) => path.join(__dirname, "..", "lib", f);
const simples = require(lib("simples.js"));
const MVS = require(lib("mvs.js"));
require(lib("examples.js"));

(async () => {
  const log = console.log;
  let failed = 0;
  for (const ex of globalThis.JSIMPLES_EXAMPLES) {
    console.log = () => {}; // o compilador imprime o código MVS no console
    let res;
    try {
      res = simples.parse(ex.code);
    } finally {
      console.log = log;
    }
    const out = [];
    const inputs = [...(ex.inputs || [])];
    const r = await MVS.run(res.mvs, {
      // uma linha com vários itens (ESCR n) vira o texto escrito no terminal
      // inteiros e lógicos ficam como valores; reais (não inteiros) como o usuário os vê: "7,75"
      output: (v) => out.push(Array.isArray(v) ? v.map(MVS.format).join("") : typeof v === "number" && !Number.isInteger(v) ? MVS.format(v) : v),
      input: async (type) => {
        const p = MVS.parseInput(String(inputs.shift()), type);
        if (!p.ok) throw new Error(`entrada inválida para ${type}`);
        return p.value;
      },
    }).done;
    const ok = r.status === "ok" && JSON.stringify(out) === JSON.stringify(ex.expected || []);
    if (!ok) failed++;
    log(`${ok ? "ok    " : "FALHOU"} ${ex.id}${ok ? "" : `: ${JSON.stringify(out)} ${r.message || ""}`}`);
  }
  log(failed ? `${failed} exemplo(s) falharam.` : "Todos os exemplos passaram.");
  process.exit(failed ? 1 : 0);
})();
