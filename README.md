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

Esta seção é a especificação completa da linguagem aceita pelo jswi. Ela estende o
Simples do JSimples original (inteiro, logico, se, enquanto, proc, func, `ref`) com os
tipos `real` e `literal`, vetores e registros (com a sintaxe e o modelo de memória do
[JSimples v2](https://jsimples.joaoragazzo.dev/v2/#/linguagem)) e o `escreva` com
vários itens.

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

### Elementos léxicos

- **Palavras reservadas** (minúsculas, exceto `V` e `F`): `programa inicio fimprograma`
  `inteiro real logico literal registro def fimdef` `proc fimproc func fimfunc ref`
  `leia escreva se entao senao fimse enquanto faca fimenquanto` `div e ou nao V F`.
- **Identificadores**: letra ou `_`, seguidos de letras, dígitos ou `_`, sem acentos.
  Maiúsculas e minúsculas são diferentes (`Soma` e `soma` são nomes distintos).
- **Nome de rotina**: numa chamada ou declaração, o nome vem **colado** ao `(`:
  `fatorial(n)`. Com espaço (`fatorial (n)`), o nome é lido como variável.
- **Constantes**: inteiras (`42`), reais com vírgula (ou ponto) e dígitos dos dois lados
  (`3,5`, `0,25`, ou `3.5`; não valem `3,` nem `,5`), lógicas `V` e `F` e literais entre aspas duplas
  (`"Olá"`), numa só linha, sem sequências de escape e sem aspas dentro. Não há
  constantes negativas: escreva `0 - 1`.
- **Símbolos**: `<-` `+ - * /` `> < =` `( ) [ ] .`
- **Comentários**: de `//` até o fim da linha.
- Espaços e quebras de linha separam os símbolos e são livres, exceto no `escreva`, que
  termina no fim da linha. Não há separador entre comandos nem entre itens de uma lista.

### Estrutura do programa

```
programa nome
    declarações globais (variáveis e registros)
    rotinas
inicio
    comandos
fimprograma
```

Tudo é opcional, exceto o nome e o par `inicio … fimprograma`. As declarações vêm antes
das rotinas, e as rotinas antes do `inicio`.

### Tipos e declarações de variáveis

Tipos básicos: `inteiro`, `real`, `logico` e `literal` (texto). Uma declaração é um tipo
seguido de um ou mais nomes separados por espaço; vetores levam o tamanho de cada
dimensão entre colchetes:

```
inteiro i j soma
real notas[4] m[3][3]
logico achou
literal nome
registro Aluno turma[30]
```

- **Vetores** têm índices de `0` a `n−1`; `m[3][3]` é um vetor de 3 vetores de 3 reais,
  acessado por `m[i][j]`. O tamanho é uma constante inteira maior que zero.
- **Registros** são definidos com `def`, só entre as declarações globais, antes de serem
  usados:

  ```
  def
      inteiro dia mes ano
  fimdef Data

  def
      literal nome
      registro Data nascimento
      real notas[3]
  fimdef Aluno

  registro Aluno a
  ```

  Os campos podem ser de tipos básicos, vetores ou outros registros já definidos, e são
  acessados com `.`: `a.nascimento.ano`, `a.notas[1]`, `turma[i].nome`.
- Um nome não pode ser declarado duas vezes no mesmo escopo; dentro de uma rotina, um
  parâmetro ou variável local esconde a variável global de mesmo nome.

### Rotinas

```
proc nome(parâmetros)
    variáveis locais
inicio
    comandos
fimproc

func tipo nome(parâmetros)
    variáveis locais
inicio
    comandos
fimfunc
```

- **Parâmetros** são separados por espaço: `proc troca(ref inteiro a ref inteiro b)`,
  `func real media(real x real y)`. Sem `ref`, o parâmetro recebe uma cópia do valor
  (passagem por valor); com `ref`, recebe o endereço da variável (passagem por
  referência), e alterações nele mudam a variável de quem chamou.
- Vetores e registros só passam por referência, com o mesmo tipo e as mesmas dimensões:
  `proc ordena(ref inteiro v[5])`, `proc mostra(ref registro Aluno a)`.
- Uma **função** devolve um tipo básico. O valor devolvido é o último atribuído ao nome
  da função (`media <- (x + y) / 2`, ou `leia media`). Dentro da função, o nome não pode
  ser lido: para acumular, use uma variável local.
- Um **procedimento** é chamado como comando: `troca(x y)`. Uma **função** é chamada
  dentro de expressões: `escreva fatorial(5)`. Os argumentos são separados por espaço e
  podem ser expressões (`soma(a (b * 2))`); para um parâmetro `ref`, o argumento deve ser
  uma variável, um elemento ou um campo (`v[i]`, `p.x`).
- Uma rotina enxerga as variáveis globais, ela mesma (recursão) e as rotinas declaradas
  antes dela. Rotinas não se aninham e não podem definir registros.

### Comandos

| Comando | Significado |
| --- | --- |
| `destino <- expressão` | atribuição |
| `leia destino` | lê um valor do terminal |
| `escreva item item …` | escreve os itens numa linha |
| `se cond entao comandos senao comandos fimse` | seleção; o `senao` é obrigatório, mas pode ficar vazio |
| `enquanto cond faca comandos fimenquanto` | repetição enquanto `cond` for `V` |
| `nome(argumentos)` | chamada de procedimento |

- O **destino** é uma variável, um elemento (`v[i]`, `m[i][j]`) ou um campo (`p.x`,
  `turma[i].notas[j]`).
- **Atribuição**: o valor tem de ser do tipo do destino; a única conversão é de `inteiro`
  para `real`. Vetores e registros inteiros são copiados posição por posição, só a
  partir de outra variável do mesmo tipo (`q <- p`).
- **`leia`** de um vetor ou registro inteiro lê todas as posições, em ordem.
- **`escreva`** recebe um ou mais itens separados por espaço. Cada item é um termo:
  variável, elemento, campo, constante, chamada de função, `nao termo` ou expressão entre
  parênteses. Uma expressão com operadores precisa dos parênteses:
  `escreva "Soma: " (x + y)` (`escreva x + 1` é erro). Os itens saem colados, sem
  separador, e a linha é pulada só no fim do comando. Um vetor ou registro inteiro sai
  com os elementos separados por espaço. O comando termina no fim da linha; dentro de
  parênteses, a expressão pode continuar na linha seguinte.
- As condições do `se` e do `enquanto` são do tipo `logico`.

### Expressões

Precedência, da mais alta para a mais baixa; operadores do mesmo nível associam à
esquerda:

| Nível | Operadores |
| --- | --- |
| 1 | `nao` (aplica-se ao termo seguinte), `( )` |
| 2 | `*` `div` `/` |
| 3 | `+` `-` |
| 4 | `>` `<` |
| 5 | `=` |
| 6 | `e` `ou` |

Assim, `a > b e c < d` é `(a > b) e (c < d)`, e `nao a e b` é `(nao a) e b`; para negar
uma comparação, use parênteses: `nao (x = y)`. Não há `>=`, `<=`, `<>` nem menos unário: use
`nao (a < b)`, `nao (a = b)` e `0 - x`.

| Operador | Operandos | Resultado |
| --- | --- | --- |
| `+` `-` `*` | inteiro ou real | inteiro, ou real se um dos dois for real |
| `+` | literal e literal | literal (concatenação) |
| `div` | inteiro e inteiro | inteiro (quociente truncado: `7 div 2` = 3, `(0 - 7) div 2` = −3) |
| `/` | inteiro ou real | real (`7 / 2` = 3,5) |
| `>` `<` | números, ou literal e literal (ordem alfabética) | logico |
| `=` | números, ou dois valores do mesmo tipo básico | logico (`1 = 1,0` é `V`) |
| `e` `ou` | logico e logico | logico |
| `nao` | logico | logico |

Vetores e registros inteiros não entram em expressões (nem em `=`); use seus elementos
e campos. Um índice deve ser inteiro.

### Entrada e saída

- `leia` espera um valor do tipo do destino. Inteiro: dígitos com sinal opcional (`-12`).
  Real: aceita vírgula ou ponto (`3,5`, `3.5`, `1e3`). Lógico: `V`, `F`, `verdadeiro`
  ou `falso`, em maiúsculas ou minúsculas. Literal: a linha inteira digitada.
- Uma linha digitada pode trazer vários números ou lógicos separados por espaço; eles
  atendem aos `leia` seguintes. Um valor inválido é recusado e pedido de novo.
- Na saída, lógicos aparecem como `V` e `F`, e reais com vírgula decimal e sem zeros
  desnecessários (`6,0` sai como `6`, `0,5` como `0,5`). O código MVS, gerado pelo
  compilador, continua usando ponto nas constantes reais (`CRCT 0.5`).

### Erros e limites

- Erros léxicos, sintáticos e de tipo são apontados na compilação com linha e coluna:
  variável ou rotina não declarada, nome repetido, tipos incompatíveis, número ou tipo de
  argumentos errado, índice constante fora do vetor, campo inexistente.
- Na execução, a divisão por zero (`div` ou `/`) interrompe o programa. Para evitar que
  um laço infinito trave a página, a execução para após 100.000 desvios.
- Índices calculados não são conferidos na execução, como em C: `v[i]` com `i` fora do
  vetor acessa outra posição da memória.
- As variáveis começam com um valor inicial conforme o tipo: `0` (inteiro e real), `F`
  (logico) e `""` (literal), inclusive os elementos de vetores e os campos de registros.
  O valor de uma função que não atribui nada ao próprio nome também é esse.
- Os números são os do JavaScript: inteiros são exatos até 2⁵³ e não "dão a volta" ao
  passar de um limite.

### Gramática

Em EBNF: `{ x }` repete zero ou mais vezes, `[ x ]` é opcional, `|` separa alternativas
e os símbolos terminais estão entre aspas.

```
programa    = "programa" id { declaração } { rotina } "inicio" { comando } "fimprograma" ;
declaração  = tipo item { item }
            | "def" tipo item { item } { tipo item { item } } "fimdef" id ;
tipo        = "inteiro" | "real" | "logico" | "literal" | "registro" id ;
item        = id { "[" inteiro "]" } ;
rotina      = "proc" nome "(" { parâmetro } ")" { declaração } "inicio" { comando } "fimproc"
            | "func" tipo nome "(" { parâmetro } ")" { declaração } "inicio" { comando } "fimfunc" ;
parâmetro   = [ "ref" ] tipo id { "[" inteiro "]" } ;
comando     = acesso "<-" expressão
            | "leia" acesso
            | "escreva" termo { termo } FIM_DE_LINHA
            | "se" expressão "entao" { comando } "senao" { comando } "fimse"
            | "enquanto" expressão "faca" { comando } "fimenquanto"
            | chamada ;
chamada     = nome "(" { expressão } ")" ;
acesso      = id { "[" expressão "]" | "." id } ;
expressão   = expressão operador expressão | termo ;
operador    = "*" | "div" | "/" | "+" | "-" | ">" | "<" | "=" | "e" | "ou" ;
termo       = acesso | chamada | inteiro | real | texto | "V" | "F"
            | "nao" termo | "(" expressão ")" ;
```

`id` é um identificador; `nome` é um identificador colado ao `(`; `inteiro`, `real` e
`texto` são constantes. A precedência dos operadores está na tabela acima. Uma
declaração local (de rotina) não pode ser `def`.

### Na MVS

Cada posição da Pilha M guarda um valor completo (inteiro, real, logico
ou literal); vetores e registros ocupam posições consecutivas. O endereço de `p.y` é
conhecido na compilação; o de `v[i]` é calculado na pilha, guardado nos temporários
`@endereço`/`@elemento` (e `@base`, na cópia de agregados) e acessado com `CRVI`/`ARMI`,
como na v2. Diferenças em relação às 31 instruções originais:

| Instrução | Efeito |
| --- | --- |
| `AMEM n v` | reserva `n` posições com o valor inicial `v` (`F` ou `""`); sem `v`, com `0`. O compilador agrupa as posições seguidas de mesmo valor inicial |
| `DIVR` | divisão real: `M[s−1] ← M[s−1] / M[s]; s ← s−1` |
| `ESCR n` | escreve os `n` valores do topo na mesma linha e pula linha; sem argumento, escreve só o topo |
| `LEIA t` | lê um valor do tipo `t` (`real`, `logico` ou `literal`); sem argumento, lê inteiro |
| `CRCT k` | `k` pode ser inteiro, real, `V`/`F` ou texto entre aspas |

Valores lógicos ficam como `V` e `F` na pilha e no terminal. `DIVI` e `DIVR`
param a execução em divisão por zero.

#### Endereços calculados: `@endereço`, `@elemento` e `@base`

O endereço de uma variável simples ou de um campo (`x`, `p.y`, `a.nascimento.ano`) é
conhecido na compilação: o acesso vira `CRVG`/`ARZG` (global) ou `CRVL`/`ARZL` (local),
com o deslocamento do campo já somado. Todo acesso com índice (`v[i]`, `m[i][j]`, e
também `v[2]` ou `m[1][0]`, pois o índice constante não é resolvido na compilação) tem
o endereço calculado na execução. Ele é calculado na pilha, mas a MVS não
carrega nem armazena pelo endereço que está no topo: `CRVI k` e `ARMI k` leem o endereço
de uma posição de memória (`M[M[D+k]]`). Por isso o endereço calculado é guardado num
temporário e acessado por `CRVI`/`ARMI`.

Cada escopo (o programa principal e cada rotina) tem um único conjunto de temporários,
criado no primeiro acesso calculado e colocado logo depois das variáveis, no `AMEM`.
**Todos os vetores e matrizes do escopo dividem os mesmos temporários**:

| Temporário | Guarda | Fica em uso |
| --- | --- | --- |
| `@endereço` | o endereço do destino de uma gravação (`v[i] <- …`, `leia v[i]`, destino de uma cópia, vetor inteiro no `escreva`) | da preparação do destino até o `ARMI` final, durante toda a expressão da direita |
| `@elemento` | o endereço de uma leitura (`… <- v[i]`) ou de um elemento `base + deslocamento` numa cópia | duas instruções: o `ARZG`/`ARZL` que o grava e o `CRVI`/`ARMI` logo em seguida |
| `@base` | o endereço da origem numa cópia de vetor ou registro inteiro calculado (`m[i] <- m[0]`) | o laço da cópia |

`@endereço` e `@elemento` nascem juntos; `@base` só aparece se houver uma cópia de
agregado com origem calculada. Dividir os temporários é seguro porque `@elemento` é
usado logo depois de gravado, e a expressão da direita só faz leituras, que nunca
tocam em `@endereço`. Uma função chamada no meio da expressão tem os próprios
temporários no seu registro de ativação. Na cópia, destino e origem precisam ficar
guardados ao mesmo tempo, e por isso há o terceiro temporário.

O endereço de um acesso é o da variável mais o índice vezes o tamanho do elemento:
em `inteiro m[2][3]`, `m[i][j]` fica em `&m + i·3 + j`. No programa principal `D = −1`,
então o operando de `CRVI`/`ARMI` para um temporário global é o endereço dele mais 1;
dentro de rotinas é o próprio endereço.

Exemplo, com `a` em 0–2, `b` em 3–5, `m` em 6–11, `i` em 12, `j` em 13 e os
temporários `@endereço` em 14, `@elemento` em 15 e `@base` em 16 (`AMEM 17`):

```
programa exemplo
    inteiro a[3] b[3] m[2][3] i j
inicio
    i <- 1
    j <- 2
    a[i] <- b[j] + m[i][j]
    m[i] <- m[0]
fimprograma
```

`a[i] <- b[j] + m[i][j]` calcula o destino primeiro e usa `@elemento` duas vezes:

```
CREG 0; CRVG 12; SOMA; ARZG 14         @endereço ← &a + i
CREG 3; CRVG 13; SOMA; ARZG 15         @elemento ← &b + j
CRVI 16                                empilha b[j]
CREG 6; CRVG 12; CRCT 3; MULT; SOMA    &m + i·3
CRVG 13; SOMA; ARZG 15                 @elemento ← &m + i·3 + j
CRVI 16                                empilha m[i][j]
SOMA
ARMI 15                                M[@endereço] ← resultado
```

`m[i] <- m[0]` copia uma linha inteira, com os dois lados calculados:

```
CREG 6; CRVG 12; CRCT 3; MULT; SOMA; ARZG 14    @endereço ← &m[i]  (destino)
CREG 6; CRCT 0; CRCT 3; MULT; SOMA; ARZG 16     @base ← &m[0]      (origem)
CRVI 17; ARMI 15                                posição 0: M[@endereço] ← M[@base]
CRVG 16; CRCT 1; SOMA; ARZG 15; CRVI 16         posição 1: lê M[@base + 1]
CRVG 14; CRCT 1; SOMA; ARZG 15; ARMI 16                    grava em M[@endereço + 1]
…                                               posição 2, igual
```

Não há temporário quando o endereço é fixo (a cópia `b <- a` vira só pares
`CRVG`/`ARZG`, posição por posição) nem num parâmetro `ref` usado diretamente (`v`
inteiro ou um escalar `ref`), porque o próprio parâmetro já guarda um endereço. Com `v`
por `ref`, `v[i]` começa com `CRVL v` e segue o caminho calculado.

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
