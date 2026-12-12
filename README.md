# jswi

**jswi** é a sigla de *jsimples web interpreter*. Reúne o compilador da linguagem **Simples** e a máquina virtual **MVS**, que rodam no navegador, sem
servidor. Há uma página no estilo do SWISH (editor, exemplos, botão para executar e
painel de saída) e um componente que transforma blocos de código de qualquer página
HTML ou Quarto em programas executáveis.

Este projeto deriva do [JSimples](https://github.com/luizedsilva/jsimples) (aplicação
React de João Ragazzo e Luiz Eduardo da Silva). A interface foi reescrita em
JavaScript puro, sem React nem etapa de build, para poder ser embutida em livros. A
linguagem ganhou os tipos `real` e `literal`, vetores e registros (veja
[A linguagem Simples no jswi](#a-linguagem-simples-no-jswi)).

> **Por que não há WebAssembly?** O compilador do JSimples é gerado pelo
> [Jison](https://gerhobbelt.github.io/jison/) e já é JavaScript, assim como a MVS.
> Eles rodam direto no navegador; um port para C compilado com Emscripten não traria
> ganho.

## Organização

| Caminho | Conteúdo |
| --- | --- |
| `index.html` | Página principal: editor, exemplos, saída, código MVS e tabela de símbolos. |
| `embed.html` | Exemplo de página de texto com vários programas embutidos. |
| `lib/simples.js` | Compilador gerado pelo Jison a partir de `compiler/simples.jison`. |
| `lib/mvs.js` | Máquina virtual MVS, com modo passo a passo. |
| `lib/instructions.js` | Descrição das instruções da MVS, mostrada pelo depurador. |
| `lib/jsimples.js` | API (`JSimples.compile`, `JSimples.run`) e o componente (`JSimples.mount`, `JSimples.autoMount`). |
| `lib/jsimples.css` | Estilos do componente. |
| `lib/examples.js` | Programas de exemplo usados na página principal. |
| `compiler/` | Gramática Jison e casos de teste do compilador. |
| `quarto/` | Exemplo de uso num documento Quarto. |
| `tests/` | Testes do compilador e dos exemplos (Node). |

## Usar localmente

A página é estática. Sirva a pasta com qualquer servidor HTTP e abra o endereço:

```bash
python3 -m http.server 8000
```

Abra <http://localhost:8000/>. O editor (CodeMirror 5) vem de um CDN; sem internet a
página continua funcionando com uma caixa de texto simples no lugar do editor.

Na página: escolha um programa em **Exemplos…**, clique em **▶ Executar** (ou
Ctrl+Enter). A saída aparece na aba **Terminal**. Cada `leia` pede um valor ali
mesmo: digite o valor e tecle Enter. Uma linha pode trazer vários números
separados por espaço (`12 30`); os que sobram atendem aos próximos `leia`. Para um
`literal`, a linha inteira é o valor. **Código MVS** compila e mostra as
instruções geradas; a aba **Símbolos** mostra a tabela de símbolos, com os campos sob
cada registro e os parâmetros, variáveis locais e temporários sob cada rotina (o botão
**+**/**−** mostra ou esconde esses itens). **■ Parar**
interrompe a execução. Laços com mais de 100 000 desvios são interrompidos
automaticamente. Valores lógicos aparecem como `V` e `F`.

**🐞 Depurar** executa o programa comando a comando, como um depurador comum. Um
painel ao lado do editor mostra as variáveis em contexto (as da rotina em execução,
com parâmetros e valor de retorno, e as globais), com vetores e registros que se
abrem com **+**/**−**, os valores que acabaram de mudar destacados e a pilha de
chamadas. A linha que vai ser executada fica destacada no editor.

- **Próxima ⤵** (F10) executa o comando inteiro, sem entrar nas rotinas chamadas;
- **Entrar ↘** (F11) para no primeiro comando da rotina chamada;
- **Sair ↗** (Shift+F11) termina a rotina atual e para em quem a chamou;
- **Continuar ⏵** (F8) segue até o próximo ponto de parada ou o fim. Um clique na margem,
  à esquerda do número da linha, marca ou desmarca um ponto de parada (●).

Ao terminar, o painel mostra os valores finais das variáveis e continua aberto; um novo
clique em **🐞 Depurar** (destacado enquanto o painel está aberto) o esconde.

**⚙ Depuração MVS** executa o programa uma instrução da MVS por vez, na aba **Depuração MVS**:

- a próxima instrução, com nome, descrição e efeito, destacada no Vetor P; a linha
  correspondente do programa fica destacada no editor;
- os registradores I, S e D e a cadeia de chamadas (principal → rotina → …);
- a Pilha M, do topo para a base: endereço, valor e o que cada posição guarda
  (variável global, `v[2]`, `p.x`, parâmetro, variável local, valor de retorno,
  endereço de retorno, D salvo ou valor intermediário). Os quadros de cada rotina têm
  cores alternadas, os valores que acabaram de mudar ficam destacados e as posições que
  guardam endereços (`ref`, `@endereço`) mostram para onde apontam;
- o terminal, logo abaixo, para os `leia` e `escreva`.

**Passo ↓** (ou F10) executa a instrução seguinte; **Continuar** segue até o fim sem
parar; **■ Parar** interrompe.

## Testes

Requer Node.js 18 ou superior.

```bash
npm test
```

Executa `tests/compiler.test.sh` (compara o código MVS gerado com
`compiler/tests/expected/`), `tests/examples.test.js` (compila e executa cada
exemplo e confere a saída) e `tests/erros.test.js` (programas errados devem ser
recusados com a mensagem e a linha certas).

## A linguagem Simples no jswi

Além do que o JSimples original aceita (inteiro, logico, se, enquanto, proc, func,
`ref`), o jswi tem:

**Tipos `real` e `literal`.** Constantes como `3.5` e `"texto"`. `+ - *` aceitam
inteiros e reais (com um real, o resultado é real); `+` também junta dois literais.
`div` é a divisão inteira (só inteiros) e `/` é a divisão real (sempre dá real).
`> <` comparam números ou literais; `=` compara dois valores do mesmo tipo. Um
inteiro pode ser atribuído a um real, mas não o contrário. Comentários vão de `//`
ao fim da linha.

```
programa media
    real a b
    literal nome
inicio
    leia nome
    leia a
    leia b
    escreva nome ", média " ((a + b) / 2)
fimprograma
```

**`escreva` com vários itens**, separados por espaço, como os argumentos de uma chamada:
`escreva "Soma de " x " e " y ": " (x + y)`. Cada item é um termo: variável, `v[i]`,
`p.x`, constante, chamada de função ou expressão entre parênteses; uma expressão com
operadores precisa dos parênteses (`escreva x + 1` é erro). Os itens saem um após o
outro, sem separador, e a linha só é pulada no fim do comando; o `escreva` termina no
fim da linha (fora de parênteses).

**Vetores e registros**, com a sintaxe e o modelo de memória do
[JSimples v2](https://jsimples.joaoragazzo.dev/v2/#/linguagem):

- vetor: `inteiro v[10]`, índices de 0 a 9; matriz: `real m[3][4]`;
- registro: `def … fimdef Nome` e depois `registro Nome p`; os campos podem ser
  vetores ou outros registros: `a.nascimento.dia`, `turma[i].notas[j]`;
- `leia v`, `escreva p` e `q <- p` agem no vetor ou registro inteiro, posição por posição
  (no `escreva`, os elementos saem na mesma linha, separados por espaço);
- vetores e registros só passam a rotinas por referência: `proc ordena(ref inteiro a[5])`;
- índice constante fora do vetor é erro de compilação; índice calculado não é conferido
  na execução, como em C.

**Na MVS**, cada posição da Pilha M guarda um valor completo (inteiro, real, logico
ou literal); vetores e registros ocupam posições consecutivas. O endereço de `p.y` é
conhecido na compilação; o de `v[i]` é calculado na pilha, guardado nos temporários
`@endereço`/`@elemento` (e `@base`, na cópia de agregados) e acessado com `CRVI`/`ARMI`,
como na v2. Diferenças em relação às 31 instruções originais:

| Instrução | Efeito |
| --- | --- |
| `DIVR` | divisão real: `M[s−1] ← M[s−1] / M[s]; s ← s−1` |
| `ESCR n` | escreve os `n` valores do topo na mesma linha e pula linha; sem argumento, escreve só o topo |
| `LEIA t` | lê um valor do tipo `t` (`real`, `logico` ou `literal`); sem argumento, lê inteiro |
| `CRCT k` | `k` pode ser inteiro, real, `V`/`F` ou texto entre aspas |

Valores lógicos ficam como `V` e `F` na pilha e no terminal. `DIVI` e `DIVR`
param a execução em divisão por zero.

## Alterar a gramática

O compilador tem duas fases, as duas em `compiler/simples.jison`: as regras da
gramática só montam a árvore sintática; a função `gerarPrograma` confere os tipos e
gera o código MVS. `lib/simples.js` é gerado e está no repositório, então só é
preciso regerá-lo ao editar a gramática. Isso exige o Jison, instalado pelo npm:

```bash
npm install
npm run build
npm test
```

## Embutir em páginas HTML ou Quarto

Carregue os arquivos de `lib/` (ajuste os caminhos) e chame `JSimples.autoMount`:

```html
<link rel="stylesheet" href="https://cdn.jsdelivr.net/npm/codemirror@5.65.18/lib/codemirror.css">
<link rel="stylesheet" href="lib/jsimples.css">
<script src="https://cdn.jsdelivr.net/npm/codemirror@5.65.18/lib/codemirror.js"></script>
<script src="https://cdn.jsdelivr.net/npm/codemirror@5.65.18/addon/mode/simple.js"></script>
<script src="lib/simples.js"></script>
<script src="lib/mvs.js"></script>
<script src="lib/instructions.js"></script>
<script src="lib/jsimples.js"></script>
<script>document.addEventListener("DOMContentLoaded", () => JSimples.autoMount(".jsimples"));</script>
```

Cada elemento com a classe `jsimples` vira um editor executável; o texto do
elemento é o programa inicial. No Quarto, ponha esse trecho num arquivo incluído com
`include-in-header` e escreva:

````markdown
::: {.jsimples}
```
programa soma
    inteiro x y
inicio
    leia x
    leia y
    escreva "Soma: " (x + y)
fimprograma
```
:::
````

O exemplo completo está em `quarto/exemplo.qmd`. Para vê-lo:

```bash
quarto render quarto/exemplo.qmd
```

Depois sirva a raiz do repositório e abra <http://localhost:8000/quarto/exemplo.html>.

Atributos aceitos pelo componente:

| Atributo | Efeito |
| --- | --- |
| `data-inputs="12 30"` | Opcional: valores já fornecidos aos comandos `leia`, que então não perguntam no terminal. |
| `data-height="14em"` | Altura do editor. |
| `data-show-mvs` | Mostra o código MVS ao carregar a página. |
| `data-readonly` | Editor somente leitura. |
| `data-examples` | Mostra o seletor de exemplos (requer `lib/examples.js`). |
| `data-layout="page"` | Editor e saída lado a lado, como em `index.html`. |

As mesmas opções podem ser passadas a `JSimples.mount(elemento, { inputs, height, showMvs, readOnly, examples, layout, code })`.

Também é possível usar só o compilador e a MVS:

```js
const r = JSimples.compile(codigo);   // { ok, mvs, listing, symbolTable, syntaxTree } ou { ok: false, error, line }
const vm = JSimples.run(r.mvs, {
  output: (v) => console.log(v),
  input: async () => 42,
});
const { status, message } = await vm.done;   // status: "ok", "stopped" ou "error"
```
