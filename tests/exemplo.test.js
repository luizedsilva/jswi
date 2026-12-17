// Compila e executa cada programa de exemplo/ (os programas do livro de Algoritmos),
// com a entrada sugerida em exemplo/exemplos.json, e confere que terminam sem erro.
// Sem entrada sugerida (o leitor digita os valores), o programa roda até o primeiro leia.
// Uso: node tests/exemplo.test.js
const fs = require("fs");
const path = require("path");
const dir = path.join(__dirname, "..", "exemplo");
const lib = (f) => path.join(__dirname, "..", "lib", f);
const simples = require(lib("simples.js"));
const MVS = require(lib("mvs.js"));

(async () => {
  const log = console.log;
  const lista = JSON.parse(fs.readFileSync(path.join(dir, "exemplos.json"), "utf8"));
  const arquivos = fs.readdirSync(dir).filter((f) => f.endsWith(".simples"));
  let failed = 0;
  for (const f of arquivos) {
    const nome = f.replace(/\.simples$/, "");
    if (!lista.some((e) => e.nome === nome)) {
      failed++;
      log(`FALHOU ${nome}: não está em exemplos.json`);
    }
  }
  for (const ex of lista) {
    let msg = "";
    let nota = "";
    try {
      const code = fs.readFileSync(path.join(dir, ex.nome + ".simples"), "utf8");
      console.log = () => {}; // o compilador imprime o código MVS no console
      let res;
      try {
        res = simples.parse(code);
      } finally {
        console.log = log;
      }
      const inputs = (ex.entrada || "").split(/\s+/).filter(Boolean);
      const r = await MVS.run(res.mvs, {
        output: () => {},
        input: async (type) => {
          if (!inputs.length) {
            if (ex.entrada) throw new Error("faltou entrada para um leia");
            nota = " (sem entrada sugerida: parou no primeiro leia)";
            throw new Error("sem entrada");
          }
          const p = MVS.parseInput(inputs.shift(), type);
          if (!p.ok) throw new Error(`entrada inválida para ${type}`);
          return p.value;
        },
      }).done;
      if (r.status !== "ok" && !nota) msg = r.message || r.status;
    } catch (e) {
      console.log = log;
      if (!nota) msg = e.message;
    }
    if (msg) failed++;
    log(`${msg ? "FALHOU" : "ok    "} ${ex.nome}${msg ? ": " + msg : nota}`);
  }
  log(failed ? `${failed} programa(s) falharam.` : `Os ${lista.length} programas de exemplo/ passaram.`);
  process.exit(failed ? 1 : 0);
})();
