// Programas com erro: o compilador deve recusá-los com a mensagem e a linha esperadas.
// Uso: node tests/erros.test.js
const path = require("path");
const simples = require(path.join(__dirname, "..", "lib", "simples.js"));

const P = (decl, cmds) => `programa t\n${decl}\ninicio\n${cmds}\nfimprograma`;
const casos = [
  [P("inteiro v[3]", "v[3] <- 1"), 4, "fora do vetor"],
  [P("inteiro x\nreal r", "x <- r"), 5, "inteiro <- real"],
  [P("inteiro v[3] w[4]", "v <- w"), 4, "inteiro[3] <- inteiro[4]"],
  [P("inteiro v[3]", "escreva (v + 1)"), 4, "não pode ser usado numa expressão"],
  [P("inteiro x", "escreva x + 1"), 4, "deve ficar entre parênteses"],
  [P("literal s", "s <- s + 1"), 4, "literal + inteiro"],
  [P("real r", "r <- 7 div 2.0"), 4, "inteiro div real"],
  [P("registro X p", ""), 2, 'Registro "X" não definido'],
  [P("def\n inteiro a\nfimdef P\nregistro P p", "p.b <- 1"), 7, 'não tem o campo "b"'],
  [P("inteiro x", "x[0] <- 1"), 4, "não é um vetor"],
  [P("inteiro x", "x <- 1 +"), 5, "Erro de sintaxe"],
  [P("literal s", 's <- "abc'), 4, "aspas de fechamento"],
  [P("inteiro x", "x <- 1 # 2"), 4, 'Símbolo não reconhecido: "#"'],
  [P("inteiro v[3]\nproc f(inteiro a[3])\ninicio\nfimproc", ""), 3, "só podem ser passados por referência"],
  [P("inteiro v[3]\nproc f(ref inteiro a[4])\ninicio\nfimproc", "f(v)"), 7, "esperado inteiro[4], recebido inteiro[3]"],
  [P("inteiro x\nproc f(ref inteiro a)\ninicio\nfimproc", "f(x + 1)"), 7, "Espera-se uma referência"],
  [P("logico b", "se 1 entao\nsenao\nfimse"), 4, "deve ser lógica"],
  [P("inteiro x", "y <- 1"), 4, '"y" não foi declarada'],
];

const log = console.log;
let falhas = 0;
for (const [codigo, linha, trecho] of casos) {
  let msg = null;
  console.log = () => {};
  try {
    simples.parse(codigo);
  } catch (e) {
    msg = e.message;
  } finally {
    console.log = log;
  }
  const ok = msg && msg.includes(trecho) && msg.startsWith(`ERROR [${linha}:`);
  if (!ok) falhas++;
  log(`${ok ? "ok    " : "FALHOU"} ${trecho}${ok ? "" : ` -> ${msg}`}`);
}
log(falhas ? `${falhas} caso(s) de erro falharam.` : "Todos os casos de erro passaram.");
process.exit(falhas ? 1 : 0);
