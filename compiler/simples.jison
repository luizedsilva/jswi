%{

parser.parseError = function(str, hash) {
    const location = hash.loc || {};
    const errorInfo = {
        message: str,
        line: location.first_line || 'desconhecida',
        column: location.first_column || 'desconhecida',
        token: hash.token || 'desconhecido',
        expected: hash.expected || [],
        recoverable: hash.recoverable || false
    };
    
    const error = new Error(`ERROR [${errorInfo.line}:${errorInfo.column}]: ${errorInfo.message}`);
    clearEverything();
    throw error;
};

class SyntaxNode {
    constructor(nodeName, children) {
        this.name = nodeName;
        this.children = children;
    }

    toString() {
        const childrenToString = this.children
            .map(child => {
                    return child.toString()
                }
            ).join(", ");

        if (this.children.length > 0)
            return `${this.name}: [${childrenToString}]`;
        
        return `${this.name}`;
    }
}

let mvs = [];

let variableType = null,
    variableCount = 0,
    procAndFuncStarted = false,
    insideFunctionDeclaration = true;

const typeStack = [],
    labelStack = [];

let label = 0,
    tmpLabel,
    tmpType,
    tmpPos,
    tmpVariable,
    globalSymbolTable = [], // This is to save the global symbol table temporarly
    parameterStack = [],
    argumentStack = [],
    tmpArgumentStack = [],
    symbolTable = [],
    success,
    lastProcedure,
    procedureAndFunctionCount = 0,
    localVariableCount = 0,
    tmpArgument,
    isVariable = true,
    isArguments = false,
    tmpProcAndFunc,
    tmpParameterMechanism,
    tmpProcIdentifier,
    tmpFuncName;

const clearEverything = () => { // Clean all variable in an error case
    symbolTable = [];
    typeStack.length = 0;
    labelStack.length = 0;
    mvs = [];
    variableCount = 0;
    label = 0;
    procAndFuncStarted = false;
    parameterStack = [];
    insideFunctionDeclaration = true;
    globalSymbolTable = [];
    lastProcedure = null;
    procedureAndFunctionCount = 0,
    localVariableCount = 0,
    argumentStack = [],
    isVariable = true,
    tmpProcAndFunc = null,
    isArguments=false,
    tmpArgumentStack = [];
}

/**
    Add a symbol to the current symbol table.
    @param {
                type: "LOGIC" | "INTEGER", 
                name: string, 
                address: number,
                scope: "LOCAL" | "GLOBAL",
                label: string,
                category: "VARIABLE" | "PROCEDURE",
                mechanism: null | "REF",
                parameter: string,
            } v 
    @returns {boolean} The status of the insert
*/
const addSymbol = (v) => {
    
    /* If the variable is on the same scope and with the same ID */
    const symbolNameAlreadyExists = symbolTable.some(
        variable => (variable.name === v.name && variable.scope === v.scope)
    );
    
    if (symbolNameAlreadyExists) 
        return false;    
    
    symbolTable.push(v);
    return true;
}

const typeCheck = (type1, type2, resultType) => {
    const semanticType1 = typeStack.pop();
    const semanticType2 = typeStack.pop();

    if (type1 === semanticType1 && semanticType2 === type2) {
        typeStack.push(resultType);
        return true;
    }

    return false;
}

const findVariable = (variableName) => {
    return symbolTable
        .slice() // used to make a copy and dont alter the original symbol table
        .reverse()
        .find(variable => variable.name === variableName) || false;
};

const findVariablePosition = (variableName) => {
    const index = symbolTable.findLastIndex(variable => variable.name === variableName);
    if (index != -1) {
        return index;
    }
    return false;
}

const error = (token, message) => {
    clearEverything();
    throw new Error(`ERROR [${token.first_line}:${token.first_column}] ${message}`);
}

%}

%lex
%%

\s+             /* skip whitespaces */

"programa"      return 'T_PROGRAM';
"inicio"        return 'T_START';
"fimprograma"   return 'T_END';

"leia"          return "T_READ";
"escreva"       return "T_PRINT";

"se"            return "T_IF";  
"entao"         return "T_THEN";
"senao"         return "T_ELSE";
"fimse"         return "T_ENDIF";

"enquanto"      return "T_WHILE";
"faca"          return "T_DO";
"fimenquanto"   return "T_ENDWHILE";

"+"             return "T_PLUS";
"-"             return "T_MINUS";
"*"             return "T_TIMES";
"div"           return "T_DIV";

"<-"            return "T_ATRIB";

">"             return "T_GREATER";
"<"             return "T_LESS";
"="             return "T_EQUAL";

"e"             return "T_AND";
"ou"            return "T_OR";
"nao"           return "T_NOT";

"("             return "T_OPEN";
")"             return "T_CLOSE";

"inteiro"       return "T_INTEGER";
"logico"        return "T_LOGIC";
"V"             return "T_T";
"F"             return "T_F";

"proc"          return "T_PROC";
"fimproc"       return "T_ENDPROC";
"ref"           return "T_REF";

"func"          return "T_FUNC";
"fimfunc"       return "T_ENDFUNC";


<<EOF>>         return 'EOF';

[a-zA-Z_][a-zA-Z0-9_]*(?=\()   return 'T_ROUTINE_START';
[a-zA-Z_][a-zA-Z0-9_]*      return 'T_IDENTIFIER';

[0-9]+                  return 'T_NUMBER';

/lex 
%left T_AND T_OR 
%left T_EQUAL
%left T_GREATER T_LESS
%left T_PLUS T_MINUS
%left T_TIMES T_DIV

%start algorithm
%%


algorithm
    : header variables amem_helper routines start_block command_list footer
        {
            const headerNode = $1;
            const variablesNode = $2;
            const routinesNode = $4;
            const startBlockNode = $5;
            const commandsNode = $6;
            const footerNode = $7;

            const children = [headerNode];
            if (variablesNode) children.push(variablesNode);
            if (routinesNode) children.push(routinesNode);
            if (startBlockNode) children.push(startBlockNode);
            if (commandsNode) children.push(commandsNode);
            if (footerNode) children.push(footerNode);

            let syntaxTree = new SyntaxNode("Programa", children);

            let result = { 
                syntaxTree: syntaxTree, 
                mvs: mvs, 
                symbolTable: [...symbolTable] 
            }

            for (let mvs of result.mvs) {
                console.log(`${mvs.label ?? ""}\t${mvs.instruction}\t${mvs.parameter ?? ""}`);
            }

            clearEverything();
            return result;            
        }
    ;

amem_helper 
    : /* blank */ 
        {
            if (variableCount > 0)
                mvs.push({label: null, instruction: "AMEM", parameter: variableCount, first_line: 0, last_line: 0, first_column: 0, last_column: 0});         
        }
    ;

routines
    : 
        {
            $$ = null;
        }
    | routines_list
        {   
            mvs.push({label: "L0", instruction: "NADA", parameter: null, first_line: 0, last_line: 0, first_column: 0, last_column: 0})    
            $$ = new SyntaxNode("Rotinas", [$1]);
        }
    ;

routines_list
    : routines_list routine
        {
            $$ = new SyntaxNode("Lista de Rotinas", [$1, $2]);
        }
    | routine
        {
            $$ = new SyntaxNode("Lista de Rotinas", [$1]);
        }
    ;

routine
    : procedure
        {
            $$ = new SyntaxNode("Rotina", [$1]);
        }
    | function
        {
            $$ = new SyntaxNode("Rotina", [$1]);
        }
    ;

function
    : function_header T_OPEN parameter_list func_header_closed variables t_start_proc command_list T_ENDFUNC
        {
            if (localVariableCount > 0)
                mvs.push({label: null, instruction: "DMEM", parameter: localVariableCount, first_line: @8.first_line, last_line: @8.last_line, first_column: @8.first_column, last_column: @8.last_column})    
            localVariableCount = 0;
            mvs.push({label: null, instruction: "RTSP", parameter: parameterStack.length, first_line: @8.first_line, last_line: @8.last_line, first_column: @8.first_column, last_column: @8.last_column})    
            lastProcedure = globalSymbolTable.at(-1);
        
            lastProcedure.subSymbolTree = symbolTable.slice(variableCount + ++procedureAndFunctionCount);
            symbolTable = [...globalSymbolTable]
            parameterStack = []
            $$ = new SyntaxNode("Função", [
                $1,
                new SyntaxNode($2, []),
                $3,
                new SyntaxNode(")", []),
                $5,
                new SyntaxNode("inicio", []),
                $7,
                new SyntaxNode("fimfunc", [])
            ])
        }
    
    ;


function_header
    : T_FUNC type T_ROUTINE_START
        {
            if (!procAndFuncStarted) {
                procAndFuncStarted = true;
                mvs.push({label: null, instruction: "DSVS", parameter: "L0", first_line: 0, last_line: 0, first_column: 0, last_column: 0});
            }

            tmpFuncName = $3;

            addSymbol({
                type: variableType, 
                name: tmpFuncName, 
                address: null,
                scope: "GLOBAL",
                label: ++label,
                category: "FUNCTION",
                mechanism: null,
                parameter: [],
                subSymbolTree: null
            })

            mvs.push({label: `L${label}`, instruction: "ENSP", parameter: null, first_line: 0, last_line: 0, first_column: 0, last_column: 0})    
            globalSymbolTable = [...symbolTable];

            $$ = new SyntaxNode("Cabeçalho da Função", [
                new SyntaxNode($1, []),
                $2,
                new SyntaxNode($3, [])
            ])
        }
    ;


procedure
    : procedure_header T_OPEN parameter_list routine_header_closed variables t_start_proc command_list T_ENDPROC
        {
            if (localVariableCount > 0)
                mvs.push({label: null, instruction: "DMEM", parameter: localVariableCount, first_line: @8.first_line, last_line: @8.last_line, first_column: @8.first_column, last_column: @8.last_column})    
            localVariableCount = 0;

            mvs.push({label: null, instruction: "RTSP", parameter: parameterStack.length, first_line: @8.first_line, last_line: @8.last_line, first_column: @8.first_column, last_column: @8.last_column})    
            lastProcedure = globalSymbolTable.at(-1);

            lastProcedure.subSymbolTree = symbolTable.slice(variableCount + ++procedureAndFunctionCount);
            symbolTable = [...globalSymbolTable]
            parameterStack = []
            $$ = new SyntaxNode("Procedimento", [
                $1,
                new SyntaxNode($2, []),
                $3,
                new SyntaxNode(")", []),
                $5,
                new SyntaxNode("inicio", []),
                $7,
                new SyntaxNode("fimproc", [])
            ])
        }
    ;

t_start_proc 
    : T_START 
        {
            if (localVariableCount > 0)
                mvs.push({label: null, instruction: "AMEM", parameter: localVariableCount, first_line: @1.first_line, last_line: @1.last_line, first_column: @1.first_column, last_column: @1.last_column}); 
        }
    ;

func_header_closed
    : T_CLOSE
        {
            parameterStack.reverse();

            for (let i = 0; i < parameterStack.length; i++) {
                parameterStack.at(i).address = -3 -i;
            }

            for (let i = 0; i < parameterStack.length; i++) {
                tmpVariable = parameterStack.at(i);
                success = addSymbol({
                    type: tmpVariable.type, 
                    name: tmpVariable.name, 
                    address: tmpVariable.address,
                    scope: tmpVariable.scope,
                    label: tmpVariable.label,
                    category: tmpVariable.category,
                    mechanism: tmpVariable.mechanism,
                    parameter: tmpVariable.parameter,
                    subSymbolTree: tmpVariable.subSymbolTree
                })
                if(!success)
                    error(tmpVariable.reference, "Nome do parâmetro já declarado nesse escopo")
            }

            symbolTable.find((v) => v.name === tmpFuncName).address = -parameterStack.length - 3;
            globalSymbolTable.find((v) => v.name === tmpFuncName).address = -parameterStack.length - 3;

        }
    ;

routine_header_closed 
    : T_CLOSE 
        {
            parameterStack.reverse();

            for (let i = 0; i < parameterStack.length; i++) {
                parameterStack.at(i).address = -3 -i;
            }

            for (let i = 0; i < parameterStack.length; i++) {
                tmpVariable = parameterStack.at(i);
                success = addSymbol({
                    type: tmpVariable.type, 
                    name: tmpVariable.name, 
                    address: tmpVariable.address,
                    scope: tmpVariable.scope,
                    label: tmpVariable.label,
                    category: tmpVariable.category,
                    mechanism: tmpVariable.mechanism,
                    parameter: tmpVariable.parameter,
                    subSymbolTree: tmpVariable.subSymbolTree
                })
                if(!success)
                    error(tmpVariable.reference, "Nome do parâmetro já declarado nesse escopo")
            }
        }
    ;

procedure_header
    : T_PROC T_ROUTINE_START
        {
            if (!procAndFuncStarted) {
                procAndFuncStarted = true;
                mvs.push({label: null, instruction: "DSVS", parameter: "L0", first_line: 0, last_line: 0, first_column: 0, last_column: 0});   
            }

            addSymbol({
                type: null, 
                name: $2, 
                address: null,
                scope: "GLOBAL",
                label: ++label,
                category: "PROCEDURE",
                mechanism: null,
                parameter: [],
                subSymbolTree: null
            })

            mvs.push({label: `L${label}`, instruction: "ENSP", parameter: null, first_line: 0, last_line: 0, first_column: 0, last_column: 0})    
            globalSymbolTable = [...symbolTable];

            $$ = new SyntaxNode("Cabeçalho do Procedimento", [
                new SyntaxNode($1, []),
                new SyntaxNode($2, []),
            ])
        }
    ;


parameter_list
    : /* blank */
        {
            $$ = new SyntaxNode("IGNORE", []);
        }
    | parameter_list parameter 
        {
            $$ = new SyntaxNode("Lista de Parâmetros", [$2])
        }
    ;

parameter
    : mechanism type T_IDENTIFIER
        {
            parameterStack.push({
                type: variableType, 
                name: $3, 
                address: null,
                scope: "LOCAL",
                label: null,
                category: "VARIABLE",
                mechanism: tmpParameterMechanism,
                parameter: null,
                subSymbolTree: null,
                reference: @3
            });
            
            lastProcedure = globalSymbolTable.at(-1);
            lastProcedure.parameter.push({type: variableType, mechanism: tmpParameterMechanism});

            $$ = new SyntaxNode("Parâmetro", [
                $1,
                $2,
                new SyntaxNode($3, [])
            ])
        }
    ;

mechanism
    : /* blank */
        {
            tmpParameterMechanism = "VALUE"
            $$ = new SyntaxNode("IGNORE", []);
        }
    |  T_REF 
        {
            tmpParameterMechanism = "REFERENCE"
            $$ = new SyntaxNode($1, []);
        }
    ;

start_block 
    : T_START
        {
            insideFunctionDeclaration = false;
            $$ = new SyntaxNode($1, []);

            if (globalSymbolTable.length) {
                symbolTable = [...globalSymbolTable]
            }

            
        }
    ;

header
    : T_PROGRAM T_IDENTIFIER
        {
            mvs.push({label: null, instruction: "INPP", parameter: null, first_line: @1.first_line, last_line: @2.last_line, first_column: @1.first_column, last_column: @2.last_column});
            $$ = new SyntaxNode("Cabeçalho", [
                new SyntaxNode($1, []), 
                new SyntaxNode($2, [])
            ]);
        }
    ;

variables
    : /* blank */
        {
            $$ = new SyntaxNode("IGNORE", []);
        }
    | variable_declaration 
        {
            $$ = new SyntaxNode("Variáveis", [$1]);
        }
    ;

variable_declaration
    : type variable_list variable_declaration 
        {
            $$ = new SyntaxNode("Declaração de variáveis", [$1, $2, $3]);
        }
    | type variable_list
        {
            $$ = new SyntaxNode("Declaração de variáveis", [$1, $2]);
        }
    ;

type 
    : T_LOGIC
        {
            variableType = "LOGIC";
            $$ = new SyntaxNode("Tipo", [new SyntaxNode($1,[])]);
        }
    | T_INTEGER
        {
            variableType = "INTEGER";
            $$ = new SyntaxNode("Tipo", [new SyntaxNode($1, [])]);
        }
    ;

variable_list
    : variable_list T_IDENTIFIER
        {
            if (!procAndFuncStarted) {
                success = addSymbol({
                    type: variableType, 
                    name: $2, 
                    address: variableCount++,
                    scope: "GLOBAL",
                    label: null,
                    category: "VARIABLE",
                    mechanism: null,
                    parameter: null,
                    subSymbolTree: null
                });

                if (!success) error(@2, "Nome de variável já declarada.");
            }

            if (procAndFuncStarted) {
                success = addSymbol({
                    type: variableType, 
                    name: $2, 
                    address: localVariableCount++,
                    scope: "LOCAL",
                    label: null,
                    category: "VARIABLE",
                    mechanism: null,
                    parameter: null,
                    subSymbolTree: null
                });

                if (!success) error(@2, "Nome de variável já declarada.");
            }
            
            $$ = new SyntaxNode("Lista de variáveis", [$1, new SyntaxNode($2,[])]);
        }
    | T_IDENTIFIER
        {

            if (!procAndFuncStarted) {
                success = addSymbol({
                    type: variableType, 
                    name: $1, 
                    address: variableCount++,
                    scope: "GLOBAL",
                    label: null,
                    category: "VARIABLE",
                    mechanism: null,
                    parameter: null,
                    subSymbolTree: null
                });

                if (!success) error(@1, "Nome de variável já declarada.");
            }

            if (procAndFuncStarted) {
                success = addSymbol({
                    type: variableType, 
                    name: $1, 
                    address: localVariableCount++,
                    scope: "LOCAL",
                    label: null,
                    category: "VARIABLE",
                    mechanism: null,
                    parameter: null,
                    subSymbolTree: null
                });

                if (!success) error(@1, "Nome de variável já declarada.");
            }
            
            $$ = new SyntaxNode("Lista de variáveis", [new SyntaxNode($1, [])]);
        }
    ;

command_list
    : /* blank */
        {  
            $$ = new SyntaxNode("IGNORE", []);
        }
    | command command_list
        {
            $$ = new SyntaxNode("Lista de comandos", [$1, $2]);
        }
    ;

command 
    : input_output 
        {
            $$ = new SyntaxNode("Comando", [$1]);
        }
    | repeat_loop
        {
            $$ = new SyntaxNode("Comando", [$1]);
        }
    | conditional
        {
            $$ = new SyntaxNode("Comando", [$1]);
        }
    | assignment
        {
            $$ = new SyntaxNode("Comando", [$1]);
        }
    | procedure_call
        {
            $$ = new SyntaxNode("Comando", [$1]);
        }
    ;

conditional
    : T_IF expression then_token command_list else_token command_list T_ENDIF
        {
            tmpLabel = labelStack.pop();
            mvs.push({label: `L${tmpLabel}`, instruction: "NADA", parameter: null, first_line: @7.first_line, last_line: @7.last_line, first_column: @7.first_column, last_column: @7.last_column});
            $$ = new SyntaxNode("Condicional", [new SyntaxNode($1, []),$2,$3,$4,$5,$6, new SyntaxNode($7,[])]);
        }
    ;

then_token 
    : T_THEN
        {
            tmpType = typeStack.pop();

            if (tmpType !== "LOGIC") 
                error(@1, "Incompatibilidade de tipo.");
            
            mvs.push({label: null, instruction: "DSVF", parameter: `L${++label}`, first_line: @1.first_line, last_line: @1.last_line, first_column: @1.first_column, last_column: @1.last_column});
            labelStack.push(label);
            $$ = new SyntaxNode("Token então", [new SyntaxNode($1,[])]);
        }
    ;

else_token
    : T_ELSE
        {
            mvs.push({label: null, instruction: "DSVS", parameter: `L${++label}`, first_line: @1.first_line, last_line: @1.last_line, first_column: @1.first_column, last_column: @1.last_column});
            tmpLabel = labelStack.pop();
            mvs.push({label: `L${tmpLabel}`, instruction: "NADA", parameter: null, first_line: @1.first_line, last_line: @1.last_line, first_column: @1.first_column, last_column: @1.last_column});
            labelStack.push(label);
            $$ = new SyntaxNode("Token Senão", [new SyntaxNode($1,[])]);
        }
    ;



assignment
    : assignment_identifier T_ATRIB expression 
        {
            tmpType = typeStack.pop();
            tmpPos = labelStack.pop(); 

            if (symbolTable[tmpPos].category === "PROCEDURE")
                error(@1, "Procedimentos não podem receber atribuições.");

            if (symbolTable[tmpPos].type != tmpType) 
                error(@3, "Incompatibilidade de tipo.");
            
            if (!insideFunctionDeclaration)
                mvs.push({label: null, instruction: "ARZG", parameter: symbolTable[tmpPos].address, first_line: @2.first_line, last_line: @2.last_line, first_column: @2.first_column, last_column: @2.last_column});
            
            if (insideFunctionDeclaration) {
                if (symbolTable[tmpPos].mechanism === "REFERENCE" && symbolTable[tmpPos].category !== "FUNCTION") 
                    mvs.push({label: null, instruction: "ARMI", parameter: symbolTable[tmpPos].address, first_line: @2.first_line, last_line: @2.last_line, first_column: @2.first_column, last_column: @2.last_column});
                else {
                    if (symbolTable[tmpPos].scope === "LOCAL" || symbolTable[tmpPos].category === "FUNCTION")
                        mvs.push({label: null, instruction: "ARZL", parameter: symbolTable[tmpPos].address, first_line: @2.first_line, last_line: @2.last_line, first_column: @2.first_column, last_column: @2.last_column});
                    else 
                        mvs.push({label: null, instruction: "ARZG", parameter: symbolTable[tmpPos].address, first_line: @2.first_line, last_line: @2.last_line, first_column: @2.first_column, last_column: @2.last_column});
                }
                
            }
            
            $$ = new SyntaxNode("Atribuição", [$1, new SyntaxNode($2,[]), $3]);
        }
    ;

assignment_identifier
    : T_IDENTIFIER
        {
            tmpPos = findVariablePosition($1);
            
            if(typeof tmpPos !== 'number') {
                error(@1, `A variável não foi declarada`)
            }

            labelStack.push(tmpPos); 
            $$ = new SyntaxNode("Identificador de atribuição", [new SyntaxNode($1,[])]);
        }
    ;

input_output
    : input
        {
            $$ = new SyntaxNode("Entrada/Saída", [$1]);
        } 
    | output
        {
            $$ = new SyntaxNode("Entrada/Saída", [$1]);
        }
    ;

input 
    : T_READ T_IDENTIFIER 
        {
            let variable = findVariable($2);

            if(!variable) {
                error(@2, `A variável não foi declarada`)
            }

            mvs.push({label: null, instruction: "LEIA", parameter: null, first_line: @1.first_line, last_line: @1.last_line, first_column: @1.first_column, last_column: @1.last_column});
            
            if (insideFunctionDeclaration)
                if (variable.mechanism === "REFERENCE"){
                    mvs.push({label: null, instruction: "ARMI", parameter: variable.address, first_line: @2.first_line, last_line: @2.last_line, first_column: @2.first_column, last_column: @2.last_column});
                } else {
                    mvs.push({label: null, instruction: "ARZL", parameter: variable.address, first_line: @2.first_line, last_line: @2.last_line, first_column: @2.first_column, last_column: @2.last_column});
                }
            else {
                mvs.push({label: null, instruction: "ARZG", parameter: variable.address, first_line: @2.first_line, last_line: @2.last_line, first_column: @2.first_column, last_column: @2.last_column});
            }
            
            $$ = new SyntaxNode("Entrada", [new SyntaxNode($1,[]), new SyntaxNode($2,[])]);
        }
    ;

output
    : T_PRINT expression
        {
            tmpType = typeStack.pop();
            mvs.push({label: null, instruction: "ESCR", parameter: null, first_line: @1.first_line, last_line: @1.last_line, first_column: @1.first_column, last_column: @1.last_column});
            $$ = new SyntaxNode("Saída", [new SyntaxNode($1,[]), $2]);
        }
    ;

repeat_loop
    : while_token expression do_token command_list T_ENDWHILE
        {
            let firstLabel = labelStack.pop();
            let secondLabel = labelStack.pop();
            mvs.push({label: null, instruction: "DSVS", parameter: `L${secondLabel}`, first_line: @5.first_line, last_line: @5.last_line, first_column: @5.first_column, last_column: @5.last_column});
            mvs.push({label: `L${firstLabel}`, instruction: "NADA", parameter: null, first_line: @5.first_line, last_line: @5.last_line, first_column: @5.first_column, last_column: @5.last_column});
            $$ = new SyntaxNode("Loop de repetição", [$1, $2, $3, $4, new SyntaxNode($5, [])]);
        }
    ;

while_token
    : T_WHILE
        {
            mvs.push({label: `L${++label}`, instruction: "NADA", parameter: null, first_line: @1.first_line, last_line: @1.last_line, first_column: @1.first_column, last_column: @1.last_column});
            labelStack.push(label);
            $$ = new SyntaxNode("Token enquanto", [new SyntaxNode($1,[])]);
        }
    ;

do_token
    : T_DO 
        {
            tmpType = typeStack.pop();
            if (tmpType !== "LOGIC") 
                error(@1, "Incompatibilidade de tipo.")
            mvs.push({label: null, instruction: "DSVF", parameter: `L${++label}`, first_line: @1.first_line, last_line: @1.last_line, first_column: @1.first_column, last_column: @1.last_column});
            labelStack.push(label);
            $$ = new SyntaxNode("Faça Token", [new SyntaxNode($1,[])]);
        }
    ;

expression 
    : expression T_TIMES   expression
        {
            isVariable = false;
            typeCheck("INTEGER", "INTEGER", "INTEGER");
            mvs.push({label: null, instruction: "MULT", parameter: null, first_line: @2.first_line, last_line: @2.last_line, first_column: @2.first_column, last_column: @2.last_column});
            $$ = new SyntaxNode("Expressão", [$1, new SyntaxNode($2,[]), $3]);
        }
    | expression T_DIV     expression
        {
            isVariable = false;
            typeCheck("INTEGER", "INTEGER", "INTEGER");
            mvs.push({label: null, instruction: "DIVI", parameter: null, first_line: @2.first_line, last_line: @2.last_line, first_column: @2.first_column, last_column: @2.last_column});
            $$ = new SyntaxNode("Expressão", [$1, new SyntaxNode($2,[]), $3]);
        }
    | expression T_PLUS    expression
        {
            isVariable = false;
            typeCheck("INTEGER", "INTEGER", "INTEGER");
            mvs.push({label: null, instruction: "SOMA", parameter: null, first_line: @2.first_line, last_line: @2.last_line, first_column: @2.first_column, last_column: @2.last_column});
            $$ = new SyntaxNode("Expressão", [$1, new SyntaxNode($2,[]), $3]);
        }
    | expression T_MINUS   expression
        {
            isVariable = false;
            typeCheck("INTEGER", "INTEGER", "INTEGER");
            mvs.push({label: null, instruction: "SUBT", parameter: null, first_line: @2.first_line, last_line: @2.last_line, first_column: @2.first_column, last_column: @2.last_column});
            $$ = new SyntaxNode("Expressão", [$1, new SyntaxNode($2,[]), $3]);
        } 
    | expression T_GREATER expression
        {
            isVariable = false;
            typeCheck("INTEGER", "INTEGER", "LOGIC");
            mvs.push({label: null, instruction: "CMMA", parameter: null, first_line: @2.first_line, last_line: @2.last_line, first_column: @2.first_column, last_column: @2.last_column});
            $$ = new SyntaxNode("Expressão", [$1, new SyntaxNode($2,[]), $3]);
        } 
    | expression T_LESS    expression
        {
            isVariable = false;
            typeCheck("INTEGER", "INTEGER", "LOGIC");
            mvs.push({label: null, instruction: "CMME", parameter: null, first_line: @2.first_line, last_line: @2.last_line, first_column: @2.first_column, last_column: @2.last_column});
            $$ = new SyntaxNode("Expressão", [$1, new SyntaxNode($2,[]), $3]);
        } 
    | expression T_EQUAL   expression
        {
            isVariable = false;
            typeCheck("INTEGER", "INTEGER", "LOGIC");
            mvs.push({label: null, instruction: "CMIG", parameter: null, first_line: @2.first_line, last_line: @2.last_line, first_column: @2.first_column, last_column: @2.last_column});
            $$ = new SyntaxNode("Expressão", [$1, new SyntaxNode($2,[]), $3]);
        } 
    | expression T_AND     expression
        {
            isVariable = false;
            typeCheck("LOGIC", "LOGIC", "LOGIC");
            mvs.push({label: null, instruction: "CONJ", parameter: null, first_line: @2.first_line, last_line: @2.last_line, first_column: @2.first_column, last_column: @2.last_column});
            $$ = new SyntaxNode("Expressão", [$1, new SyntaxNode($2,[]), $3]);
        } 
    | expression T_OR      expression
        {
            isVariable = false;
            typeCheck("LOGIC", "LOGIC", "LOGIC");
            mvs.push({label: null, instruction: "DISJ", parameter: null, first_line: @2.first_line, last_line: @2.last_line, first_column: @2.first_column, last_column: @2.last_column});
            $$ = new SyntaxNode("Expressão", [$1, new SyntaxNode($2,[]), $3]);
        }
    | term
        {
            $$ = new SyntaxNode("Expressão", [$1]);
        }
    ;

arguments 
    : /* blank */
    | argument_list
    ;

argument_list 
    : argument_list expression 
        {

            tmpArgument = argumentStack.pop();
            
            if (tmpArgument.mechanism === "REFERENCE" && !isVariable) {
                error(@2, `Tipo errado de parâmetro. Espera-se uma referência de uma variavel`);
            }
            
            if (tmpArgument.type != typeStack.pop()) {
               error(@2, `Tipo errado de parâmetro.`)
            }
            
            isVariable = true;

            $$ = new SyntaxNode("Lista de argumentos", [$2])
        }
    | expression 
        {
            tmpArgument = argumentStack.pop();
            
            if (tmpArgument.mechanism === "REFERENCE" && !isVariable) {
                error(@1, `Tipo errado de parâmetro. Espera-se uma referência de uma variável`);
            }
            
            if (tmpArgument.type != typeStack.pop()) {
               error(@1, `Tipo errado de parâmetro.`)
            }

            isVariable = true;

            $$ = new SyntaxNode("Lista de argumentos", [$1])
        }
    ;


procedure_call_header
    : T_ROUTINE_START
        {
            tmpProcAndFunc = findVariable($1);
            
            tmpArgumentStack = [...tmpProcAndFunc.parameter];
            tmpArgumentStack.reverse();

            argumentStack = [...argumentStack, "end", ...tmpArgumentStack];

            isArguments = true;
            isVariable = true;
            tmpProcIdentifier = @1;
            $$ = $1;
        }
    ;

function_call_header 
    : T_ROUTINE_START
        {
            mvs.push({label: null, instruction: "AMEM", parameter: 1, first_line: @1.first_line, last_line: @1.last_line, first_column: @1.first_column, last_column: @1.last_column})

            tmpProcAndFunc = findVariable($1);
            typeStack.push(tmpProcAndFunc.type);
            tmpArgumentStack = [...tmpProcAndFunc.parameter];
            tmpArgumentStack.reverse();

            argumentStack = [...argumentStack, "end", ...tmpArgumentStack];

            isArguments = true;
            isVariable = true;
            tmpProcIdentifier = @1;
            $$ = $1;
        }
    ;

procedure_call
    : procedure_call_header T_OPEN arguments T_CLOSE
        {
            isArguments = false;

            if (argumentStack.pop() !== "end") {
                error(@3, "Quantidade de parâmetros errada!")
            }
            
            mvs.push({label: null, instruction: "SVCP", parameter: null, first_line: tmpProcIdentifier.first_line, last_line: @3.last_line, first_column: tmpProcIdentifier.first_column, last_column: @3.last_column})    
            mvs.push({label: null, instruction: "DSVS", parameter: `L${findVariable($1).label}`, first_line: $1.first_line, last_line: @3.last_line, first_column: $1.first_column, last_column: @3.last_column})    
        
            $$ = new SyntaxNode("Chamada de procedimento", [
                new SyntaxNode($1, []),
                new SyntaxNode("(", []),
                $3,
                new SyntaxNode(")",[])
            ]);
        }
    ;

function_call
    : function_call_header T_OPEN arguments T_CLOSE
        {
            isArguments = false;
        
            if (argumentStack.pop() !== "end") {
                error(@3, "Quantidade de parâmetros errada!")
            }
            
            mvs.push({label: null, instruction: "SVCP", parameter: null, first_line: tmpProcIdentifier.first_line, last_line: @3.last_line, first_column: tmpProcIdentifier.first_column, last_column: @3.last_column})    
            mvs.push({label: null, instruction: "DSVS", parameter: `L${findVariable($1).label}`, first_line: $1.first_line, last_line: @3.last_line, first_column: $1.first_column, last_column: @3.last_column})    
        
            $$ = new SyntaxNode("Chamada de função", [
                new SyntaxNode($1, []),
                new SyntaxNode("(", []),
                $3,
                new SyntaxNode(")",[])
            ]);
        
        }
    ;

term
    : function_call
        {
            $$ = $1;
        }
    | T_IDENTIFIER
        {   
            if (insideFunctionDeclaration) {

                tmpVariable = findVariable($1);
                if(tmpVariable.mechanism === "REFERENCE") {
                    mvs.push({label: null, instruction: "CRVI", parameter: tmpVariable.address, first_line: @1.first_line, last_line: @1.last_line, first_column: @1.first_column, last_column: @1.last_column});
                } else {
                    if (tmpVariable.scope === "LOCAL")
                        mvs.push({label: null, instruction: "CRVL", parameter: tmpVariable.address, first_line: @1.first_line, last_line: @1.last_line, first_column: @1.first_column, last_column: @1.last_column});
                    else if (tmpVariable.scope === "GLOBAL")
                        mvs.push({label: null, instruction: "CRVG", parameter: tmpVariable.address, first_line: @1.first_line, last_line: @1.last_line, first_column: @1.first_column, last_column: @1.last_column});
                }
                

                typeStack.push(tmpVariable.type); 
            }
            
            if (!insideFunctionDeclaration && isArguments) {

                tmpVariable = findVariable($1);

                if(argumentStack[argumentStack.length - 1].mechanism === "REFERENCE") {
                    mvs.push({label: null, instruction: "CREG", parameter: tmpVariable.address, first_line: @1.first_line, last_line: @1.last_line, first_column: @1.first_column, last_column: @1.last_column});                
                }

                if (argumentStack[argumentStack.length - 1].mechanism === "VALUE") {
                    mvs.push({label: null, instruction: "CRVG", parameter: tmpVariable.address, first_line: @1.first_line, last_line: @1.last_line, first_column: @1.first_column, last_column: @1.last_column});
                }
                
                typeStack.push(tmpVariable.type); 
            }

            if (!insideFunctionDeclaration && !isArguments) {

                tmpVariable = findVariable($1);
                mvs.push({label: null, instruction: "CRVG", parameter: tmpVariable.address, first_line: @1.first_line, last_line: @1.last_line, first_column: @1.first_column, last_column: @1.last_column});
                typeStack.push(tmpVariable.type); 
            }
            
            
            $$ = new SyntaxNode("Termo", [new SyntaxNode($1, [])]);
        
        }
    | T_NUMBER
        {
            mvs.push({label: null, instruction: "CRCT", parameter: parseInt($1), first_line: @1.first_line, last_line: @1.last_line, first_column: @1.first_column, last_column: @1.last_column});
            typeStack.push("INTEGER");
            isVariable = false;
            $$ = new SyntaxNode("Termo", [new SyntaxNode($1, [])]);
        }
    | T_T
        {
            mvs.push({label: null, instruction: "CRCT", parameter: 1, first_line: @1.first_line, last_line: @1.last_line, first_column: @1.first_column, last_column: @1.last_column});
            typeStack.push("LOGIC");
            isVariable = false;
            $$ = new SyntaxNode("Termo", [new SyntaxNode($1, [])]);
        }
    | T_F
        {
            mvs.push({label: null, instruction: "CRCT", parameter: 0, first_line: @1.first_line, last_line: @1.last_line, first_column: @1.first_column, last_column: @1.last_column});
            typeStack.push("LOGIC");
            isVariable = false;
            $$ = new SyntaxNode("Termo", [new SyntaxNode($1, [])]);
        }
    | T_NOT term
        {
            tmpType = typeStack.pop();
            if (tmpType !== "LOGIC") 
                error(@2, "Incompatibilidade de tipo.");
            mvs.push({label: null, instruction: "NEGA", parameter: null, first_line: @1.first_line, last_line: @1.last_line, first_column: @1.first_column, last_column: @1.last_column});
            typeStack.push("LOGIC");
            isVariable = false;
            $$ = new SyntaxNode("Termo", [new SyntaxNode($1, []), $2]);
        }
    | T_OPEN expression T_CLOSE
        {
            isVariable = false;
            $$ = new SyntaxNode("Termo", [new SyntaxNode($1, []),$2,new SyntaxNode($3, [])]);
        }
    ;

footer
    : T_END EOF
        {   
            if (variableCount > 0)
                mvs.push({label: null, instruction: "DMEM", parameter: variableCount, first_line: @1.first_line, last_line: @1.last_line, first_column: @1.first_column, last_column: @1.last_column});
            mvs.push({label: null, instruction: "FIMP", parameter: null, first_line: @1.first_line, last_line: @1.last_line, first_column: @1.first_column, last_column: @1.last_column});

            $$ = new SyntaxNode("Rodapé", [new SyntaxNode($1,[])]);
        }
    ;