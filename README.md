# Minecraft Bot Companheiro e Orquestrador

Bot companheiro e orquestrador para **Minecraft Java 1.20.1** com compatibilidade adicional para Forge 26.3, usando **mineflayer**.

## Status Atual

O `eduardo_bot` agora também funciona como **orquestrador da colônia**. Ele pode criar e remover bots auxiliares, consultar o registro de itens/blocos do Minecraft e montar planos simples de crafting a partir das receitas disponíveis no Mineflayer.


| Item | Status |
|------|--------|
| **Perfil recomendado** | Minecraft Java 1.20.1 ✅ |
| **Compatibilidade legada** | Forge 26.3 / protocolo 777 ✅ |
| **Conexão / chat / spawn** | Implementados ✅ |
| **Movimentação e pathfinder** | Implementados ✅ |
| **Colônia / projetos / persistência** | Implementados ✅ |
| **Smoke E2E 1.20.1** | Pronto via `!smoke`; validar no servidor real ⏳ |

## Pré-requisitos

- Java compatível com o servidor Minecraft ✅
- Node.js 22+ ✅
- Servidor Minecraft Java 1.20.1 recomendado ✅
- Forge 26.3 continua disponível como perfil de compatibilidade

## Como usar

### 1. Use um servidor ativo ou abra um mundo para LAN
O bot se conecta a um servidor Minecraft Java já existente. Não é necessário
dar OP ao bot nem habilitar cheats. Para um mundo individual, use **Esc >
Abrir para LAN** e anote a porta mostrada pelo jogo.

### 2. Configure a conexão
Copie `.env.example` para `.env` na pasta do projeto e ajuste:

```dotenv
MINECRAFT_HOST=192.168.0.74
MINECRAFT_PORT=25567
MINECRAFT_OWNER=SeuNickNoJogo
MINECRAFT_BOT_NAME=eduardo_bot
MINECRAFT_PROFILE=vanilla1201
MINECRAFT_LAN_ANNOUNCE=0
```

O exemplo é para Java **1.20.1**; use o endereço e porta do seu servidor.
O `.env` é carregado tanto por `npm start` quanto por `node index.js`, usando
Node.js 22+. Variáveis já definidas no terminal/serviço têm prioridade.
O arquivo `.env` é local e não deve ser commitado. Uma porta explícita inválida
interrompe a inicialização com erro; não há tentativa silenciosa em outra porta.

Sem porta configurada, o bot tenta detectar portas Java locais no Linux e
depois 25565. Para um servidor em outra máquina, configure a porta explicitamente;
não é feita varredura de portas remotas. O servidor precisa responder ao ping
de status. Também é possível passar as variáveis pelo terminal (exemplo Bash):

```bash
MINECRAFT_PORT=25565 MINECRAFT_VERSION=1.20.1 MINECRAFT_PROFILE=vanilla1201 node index.js
```

Se o servidor estiver em outra máquina, configure `MINECRAFT_HOST` e
`MINECRAFT_PORT` (a detecção automática só funciona para servidor local).

### 3. Rode o bot
```bash
npm install
npm start
```

Confirme a mensagem **Bot conectado** e a presença do bot no jogo. Pelo chat,
use `!ajuda`, `!seguir` e `!cancelar`. Para validar base/estoque e a colônia,
veja o procedimento `!smoke` abaixo. O tempo de execução de um processo sozinho
não comprova spawn ou funcionamento das ações.

O runtime atual usa identidade offline: servidores que exigem autenticação
Microsoft precisam de integração de login antes do uso. Não desligue a
autenticação de um servidor público para contornar isso. Mods que exigem um
cliente modificado também precisam de validação específica.

## Servidor 24h

Para deixar o bot jogando sempre, num servidor dedicado na rede local (com
reconexão automática e serviços do systemd), veja [deploy/README.md](deploy/README.md).

## Estrutura

```
minecraft-mbot/
├── index.js          # Conexão, estados, fuga e comandos
├── lib/
│   ├── food.js       # Comer e buscar comida
│   ├── craft.js      # Fabricar (com mesa) e usar a fornalha
│   ├── gather.js     # Coletar blocos (pula os inalcançáveis)
│   ├── combat.js     # Lutar ou fugir, arma e recarga do golpe
│   ├── perception.js # Reconhecer blocos e entidades em volta
│   ├── blueprint.js  # Ler plantas, materiais, ordem e divisão entre construtores
│   ├── blueprintBuilder.js # Construir a planta e conferir bloco a bloco
│   └── memoryCapture.js # Captura limitada de eventos e contexto
├── plantas/          # Plantas de exemplo (.schem) e gerador
├── core/
│   ├── Memory.js     # Memória tipada com proveniência (.data/memory.json)
│   ├── References.js # Resolve nomes e detecta ambiguidade
│   └── Clarifier.js  # Perguntas de esclarecimento com opções numeradas
├── package.json      # Dependências
├── node_modules/     # Pacotes instalados
└── README.md         # Este arquivo
```

## Notas Técnicas

O Forge 26.3 usa o protocolo **777**, que é muito recente e ainda não tem suporte nativo em `minecraft-data`. O `minecraft-data` (versão 3.117.0) lista `26.1` como a última versão suportada.

Foram feitas as seguintes modificações para enable o bot:
- Adicionada entrada `26.3` ao `data.js` do `minecraft-data`
- Criada pasta `data/pc/26.3/` baseada em `26.1`
- Adicionado `26.3` ao `testedVersions` do `mineflayer`
- Adicionado `26.3` ao `prismarine-chunk`

Para funcionalidade completa (movimentação, blocos, inventário), aguarde `minecraft-data` adicionar suporte nativo ao protocolo 26.3.

## Troubleshooting

- **"name_taken"**: O username do bot já está em uso. Use um nome diferente.
- **"ECONNREFUSED"**: O servidor LAN não está ativo. Abra o mundo em LAN no jogo.
- **Porta diferente / detecção falhou**: use `MINECRAFT_PORT=<porta exibida pelo Minecraft> node index.js`.
- **Bot conecta mas não entra no mundo**: não use `version: false` nem desative os plugins `physics`/`blocks`; sem eles o servidor nunca completa o spawn.
- **"chunk size" warnings**: Esperado — protocolo incompleto, não é fatal para chat.
- **"unsupported protocol version"**: defina `MINECRAFT_VERSION=26.3`.

## Comandos no chat

| Comando | O que faz |
|---|---|
| `!seguir` | Segue o dono (padrão ao entrar) |
| `!ficar` | Fica parado onde está |
| `!missao pegar <item> <qtd> [guardar]` | Coleta, confere no inventário e opcionalmente deposita no estoque central |
| `!missao fabricar <item> <qtd> [guardar]` | Fabrica pela cadeia de produção e confere o resultado |
| `!missao entregar <item> <qtd> [bau\|mao]` | Entrega no baú combinado ou na mão do dono, confirmando nas duas pontas |
| `!missao ir <local>` | Vai até um local salvo e confirma a posição |
| `!missao status` | Lista as últimas missões, estado e etapa |
| `!missao cancelar <id>` | Cancela uma missão em andamento |
| `!missao retomar <id>` | Retoma uma missão interrompida após restart |
| `!cerebro [off\|status]` | Liga o cérebro central: percebe, prioriza resgate/sobrevivência/rotina/progresso e aprende com falhas |
| `!rotina [off\|status]` | Liga a rotina diária: trabalha de dia, volta para a base ao anoitecer e dorme/abriga à noite |
| `!minerar <bloco> [qtd]` | Minera blocos próximos, ex.: `!minerar oak_log 5` |
| `!fabricar <item> [qtd]` | Fabrica o item, coletando madeira/pedra e fazendo a mesa se precisar, ex.: `!fabricar wooden_pickaxe` |
| `!cozinhar [item] [qtd]` | Sem item: cozinha a comida crua. Com item: usa a fornalha, ex.: `!cozinhar raw_iron` |
| `!atacar [mob]` | Ataca o monstro mais próximo (ou o mob indicado, ex.: `!atacar zombie`) |
| `!comer` | Come a melhor comida do inventário |
| `!comida` | Sai para buscar comida |
| `!ver` | Descreve o que vê: bloco sob os pés, recursos e mobs por perto, com distância e direção |
| `!ondeestou` / `!onde` | Diz onde está: coordenadas, bioma, ambiente (ar livre, caverna, construção...), luz, perigos e local salvo mais perto |
| `!cancelar` | Cancela a tarefa e volta a seguir |
| `!status` / `!pos` | Mostra vida, fome, itens e posição |
| `!ajuda` | Lista os comandos |
| `!parar` | Desconecta o orquestrador e encerra os bots auxiliares |
| `!bot criar [papel] [qtd]` | Cria bots auxiliares, ex.: `!bot criar minerador 3` |
| `!bot remover <nome>` | Remove um bot da colônia |
| `!base aqui` | Define a posição atual do jogador como base da colônia |
| `!base status` | Mostra as coordenadas da base |
| `!base limpar` | Remove a base e desativa o modo automático |
| `!colonia necessidades` | Mostra os déficits atuais calculados a partir do estoque |
| `!projeto <casa|fazenda|mina|vila>` | Inicia um projeto e cria as profissões que faltarem |
| `!projeto status` | Mostra progresso, recursos faltantes e obras |
| `!projeto cancelar` | Cancela o projeto atual |
| `!construir fazenda` | Prepara fisicamente um canteiro 5x5 próximo à base |
| `!construir mina [comprimento]` | Abre fisicamente um túnel de mineração |
| `!smoke` | Executa verificações ao vivo de spawn, registry, base, estoque e workers |
| `!bots` / `!colonia` | Mostra tamanho, papéis e estado da colônia |
| `!item <nome>` | Consulta item/bloco no registro do Minecraft |
| `!receita <item> [qtd]` | Verifica receita e materiais que faltam no inventário |
| `!local salvar <nome>` | Salva sua posição atual como waypoint persistente e registra proveniência |
| `!local listar` | Lista os locais salvos |
| `!local remover <nome>` | Remove um local salvo |
| `!ir <local>` | Manda o EduardoBot até um local (memória, base ou local salvo) e ficar lá; pergunta se o nome for ambíguo |
| `!voltar [local]` | Volta para `base` por padrão (ou para a `casa` lembrada, se não houver base) |
| `!lembrar <nome>` | Salva a posição atual como waypoint canônico e registra a proveniência; `... aqui` também é aceito |
| `!lembrar <chave> = <valor>` | Guarda uma preferência, ex.: `!lembrar tochas.quantidade = 64` |
| `!lembrar <anotação>` | Guarda uma anotação livre, ex.: `!lembrar a vila fica ao norte` |
| `!esquecer <nome>` | Esquece um lugar, preferência ou local salvo |
| `!memoria [tipo]` | Lista a memória com a origem de cada item (`lugares`, `preferencias`, `compromissos`, `fatos`) |
| `!onde <coisa>` | Responde da memória, ex.: `!onde casa`, `!onde diamante`, `!onde morri` |
| `!patrulha <a> <b> [...]` | Patrulha continuamente entre locais salvos |
| `!patrulha off` | Encerra a patrulha |
| `!enviar <bot> <local>` | Manda um worker específico até um local |
| `!explorar <local> [raio]` | Manda um explorador reconhecer a região de um local |
| `!animais [raio]` | Conta animais suportados próximos |
| `!reproduzir <animal> [pares]` | Alimenta pares para tentar reprodução |
| `!tosquiar [qtd]` | Tenta tosquiar ovelhas próximas |
| `!produto <la|leite|ovos> [qtd]` | Coleta produto animal não letal usando um fazendeiro |
| `!manejo <animal> [alvo]` | Tenta elevar a população até uma meta limitada |
| `!construir curral [animal]` | Constrói um curral físico 7x7 para a espécie |
| `!plantas [nome]` | Lista as plantas da pasta `plantas/`; com nome, mostra tamanho e materiais |
| `!construir planta <nome> [aqui]` | O bot principal constrói a planta onde o dono está (ou onde o bot está, com `aqui`), se tiver todo o material; senão diz o que falta |
| `!projeto planta <nome> [construtores]` | A colônia constrói a planta: divide em fatias entre construtores (padrão 2, máx. 4) usando o estoque central |

### Plantas (.schem / .litematic / .schematic / .nbt)
Coloque o arquivo em `plantas/` (o nome do arquivo sem extensão é o nome da
planta). Formatos lidos: Sponge `.schem` v2 e v3 (WorldEdit), `.schematic`
legado (MCEdit), `.litematic` (Litematica) e `.nbt` (bloco de estrutura).
Há dois exemplos, `marco` e `cabana`, gerados por `node plantas/gerar.js`.

- A origem (canto de menor x/y/z da planta) é a posição dos pés do dono; saia
  da área antes de o bot começar.
- A ordem é de baixo para cima: em cada camada os blocos sólidos crescem a
  partir do que tem apoio, escadas/lajes/cercas vêm no fim da camada, e
  tochas, portas, escadas de mão, placas etc. só depois de toda a estrutura.
- Escadas, portas, tochas de parede, troncos, lajes e alçapões saem com a
  orientação da planta.
- Para abrir espaço o bot só quebra terreno natural (terra, grama, pedra,
  areia, cascalho, folhas, flores/grama alta...). Qualquer outro bloco no
  caminho é pulado e relatado.
- Se a planta ficar sobre um buraco, o bot ergue uma coluna de fundação
  (terra/pedregulho do inventário, até 6 blocos) e o resto da camada encosta nela.
- Na colônia (`!projeto planta`), cada fatia só começa quando o estoque tem o
  material dela; o material pendente entra no planejamento de demanda
  (mineradores, lenhadores e artesão buscam/fabricam o que falta) e
  `!projeto status` mostra o que ainda falta no estoque.

O dono é o primeiro jogador online, ou o definido em `MINECRAFT_OWNER`
(nesse caso só ele pode dar comandos). Ao tomar dano, o bot foge do agressor;
com HP baixo, foge de mobs hostis próximos antes de apanhar.

### Memória e perguntas

O bot mantém uma memória tipada em `.data/memory.json` (fora do git; mude com
`MEMORY_FILE`). Cada item guarda a **origem** — `visto` (percepção do bot),
`dito` (e por quem) ou `inferido` — com data e confiança, e `!memoria` mostra
isso, ex.: `casa [dito por eduardo]`. Coordenadas e dimensão de lugares são lidas exclusivamente do `WaypointManager`.

- **lugar**: referência e proveniência. Nome, posição, dimensão e persistência pertencem ao `WaypointManager`; capturas automáticas limitadas criam waypoints `auto-*`.
- **preferencia**: chave → valor. Usadas hoje: `tochas.quantidade` (`!fabricar tocha` sem número),
  `seguir.distancia` (1–16), `comida.preferida` (come essa primeiro), e as escolhas
  salvas `ref.lugar.<nome>` / `minerar.<palavra>`;
- **compromisso**: o que o bot prometeu (`!minerar`, `!fabricar` do próprio bot) e se terminou
  (`feito`, `falhou`, `interrompido`);
- **fato**: observações com expiração opcional (minério visto: 7 dias; morte: 3 dias).

Captura automática, sem falar no chat: onde e por quem morreu; minérios valiosos
num raio de 16 blocos (diamante, esmeralda, ouro, ferro, ancient debris; varredura a cada
10 s, sem repetir o mesmo veio e esquecendo o que foi minerado); cama e estações utilizadas.
Esses locais usam waypoints `auto-*` limitados por tipo e cooldown; Memory guarda apenas metadados.
O limite é de 500 itens (os fatos mais antigos saem primeiro).

Quando a ordem é ambígua, o bot pergunta com opções numeradas e espera 60 s:

```text
eduardo: !ir casa
bot:     Qual casa? 1) casa (-300,64,-520) 2) casa velha (120,70,5)
eduardo: 2
bot:     Indo para casa velha (120,70,5)...
bot:     Usar sempre essa? sim/não
eduardo: sim
bot:     Ok, vou lembrar.
```

O mesmo vale para `!minerar ferro` (iron_ore, deepslate_iron_ore ou qualquer um) e
nomes digitados errado (`!ir csa` → "Quis dizer: 1) casa"). Responda com o número ou o
nome; `cancelar` ou um novo comando `!` desiste da pergunta.

### Combate
Ao tomar dano ou quando um monstro chega a 5 blocos, o bot decide entre lutar e
fugir: foge de creepers (e de qualquer ameaça quando está cercado por 3+ inimigos
ou com pouca vida); avança sobre esqueletos e strays, porque fugir de flechas
não adianta; nos demais casos luta com a melhor arma do inventário, respeitando
o tempo de recarga do golpe, e recua se a vida cair a 6 ou menos. Depois da
luta, recolhe os drops e volta ao que fazia (seguir ou ficar).

**Motor corpo a corpo:** `@nxg-org/mineflayer-custom-pvp` (crítico com pulo,
desvio, w-tap e escudo na mão secundária); `MBOT_MELEE=pvp` usa o
`mineflayer-pvp` e `MBOT_MELEE=manual` o ataque próprio. Depois de matar, o bot
emenda a luta com outro hostil a até 8 blocos. Teste contra 2 husks ao mesmo
tempo (3 rodadas): custom-pvp venceu 3/3 com 6 críticos e 4 golpes bloqueados;
mineflayer-pvp venceu 2/3, sem crítico com o escudo.

### Fome
Com fome (≤ 14), o bot come a melhor comida que tiver (evita carne podre, frango
cru etc., salvo em emergência). Sem comida, busca a fonte mais próxima num raio
de 48 blocos: caça vacas, porcos, ovelhas, galinhas e coelhos (poupando os 2
últimos de cada espécie para se reproduzirem), colhe cenoura, batata e beterraba
maduras (replantando) e frutas de arbustos. Se não achar nada, avisa uma vez no chat.


## Colônia de bots

Papéis disponíveis nesta primeira versão:

- `minerador`
- `lenhador`
- `fazendeiro`
- `construtor`
- `explorador`
- `guarda`
- `ajudante`
- `artesao`

Exemplos:

```text
!bot criar minerador 3
!bot criar fazendeiro 2
!bots
!item iron_pickaxe
!receita iron_pickaxe 2
!bot remover minerador_01
```

O limite padrão é de **12 bots contando o orquestrador**. Pode ser alterado com:

```bash
MAX_COLONY_BOTS=8 node index.js
```

Os bots auxiliares entram no mundo, recebem um papel e agora executam tarefas reais. O orquestrador divide ordens entre os bots da mesma profissão, acompanha o estado de cada um e pode operar a colônia em modo automático.

## Arquitetura do orquestrador

```text
Você
  ↓
eduardo_bot
  ├── CommandRouter
  ├── MinecraftKnowledge
  ├── Planner
  └── BotManager
        ├── minerador_01
        ├── lenhador_01
        ├── fazendeiro_01
        └── ...
```

- **CommandRouter**: interpreta os novos comandos da colônia.
- **MinecraftKnowledge**: consulta itens, blocos, alimentos e receitas do registro carregado pelo Minecraft.
- **Planner**: calcula o que já pode ser fabricado e quais ingredientes ainda faltam.
- **BotManager**: cria, acompanha e encerra os bots auxiliares.


## Ordens e autonomia

Comandos principais:

```text
!ordem mineradores ferro 64
!ordem lenhadores madeira 128
!ordem fazendeiros comida 10
!ordem exploradores explorar 96
!ordem guardas proteger 20

!todos voltar
!base aqui
!tarefas

!construir casa

!colonia auto
!colonia auto off
```

### Comportamento por profissão

- **minerador**: procura e minera o recurso solicitado, equipa automaticamente a melhor ferramenta disponível e recolhe drops;
- **lenhador**: localiza troncos e corta madeira;
- **fazendeiro**: procura comida, caça de forma conservadora e colhe/replanta culturas suportadas;
- **explorador**: percorre pontos progressivamente mais distantes da base;
- **guarda**: acompanha o dono e ataca hostis próximos;
- **construtor**: executa o blueprint inicial de um abrigo 3x3;
- **ajudante**: pode retornar à base e receber futuras tarefas genéricas.

A base é definida explicitamente pelo jogador com `!base aqui`. O comando usa a posição do jogador que enviou a ordem, não a posição do bot. A base pode ser consultada com `!base status` e removida com `!base limpar`.

O modo `!colonia auto` agora é orientado por demanda real. Ele exige **base + estoque central** configurados e distribui tarefas apenas a workers ociosos. Ordens manuais continuam disponíveis e substituem a tarefa atual do worker.

### Construção

`!construir casa` usa um construtor disponível e cria um abrigo 3x3 próximo à base. Se ele não tiver pelo menos 23 blocos adequados no inventário, tenta retirá-los automaticamente do estoque central.


## Estoque central e cadeia de produção

A colônia pode usar um **baú, baú-armadilha ou barrel real** como estoque compartilhado.

Fique próximo ao container e use:

```text
!estoque aqui
!estoque status
!estoque guardar
```

Depois disso:

- mineradores e lenhadores descarregam automaticamente recursos coletados;
- fazendeiros descarregam excedentes, preservando comida para sobrevivência;
- ferramentas, armas e comida mínima ficam com os workers;
- operações no mesmo container são serializadas para evitar dois bots manipularem o baú simultaneamente;
- construtores retiram blocos do estoque quando precisam;
- mineradores, lenhadores e guardas tentam retirar uma ferramenta adequada do estoque antes de produzir uma nova.

### Artesão

Crie pelo menos um artesão:

```text
!bot criar artesao
```

Ele pode receber ordens de produção:

```text
!fabricar picareta_ferro 2
!fabricar machado_ferro 2
!fabricar ferro 8
!fabricar vidro 16
```

O sistema resolve cadeias de crafting de forma recursiva. Exemplo:

```text
iron_pickaxe
  -> iron_ingot + stick
  -> raw_iron -> furnace -> iron_ingot
  -> log -> planks -> sticks
  -> crafting_table
  -> iron_pickaxe
  -> estoque central
```

Se uma receita exigir bancada e não houver uma por perto, o sistema tenta obter/fabricar e posicionar uma `crafting_table`. O mesmo ocorre com a `furnace` quando é necessário fundir raw iron, raw gold, raw copper, sand ou madeira para carvão vegetal.

### Abastecimento

É possível mandar um worker retirar um item específico do estoque:

```text
!abastecer minerador_01 iron_pickaxe 1
!abastecer construtor_01 cobblestone 32
```

Na rotina normal, mineradores e lenhadores já tentam se abastecer sozinhos com ferramentas.

### Fluxo atual

```text
COLETA
  ↓
ESTOQUE CENTRAL
  ↓
FUNDIÇÃO
  ↓
CRAFTING
  ↓
FERRAMENTAS / MATERIAIS
  ↓
WORKERS / CONSTRUTORES
  ↓
NOVOS RECURSOS
```

## Autonomia por demanda

Com base e estoque definidos:

```text
!base aqui
!estoque aqui
!colonia auto
```

O orquestrador mantém metas mínimas para comida, madeira, combustível, ferro, materiais de construção e reserva de ferramentas. Ele lê o estoque central e escolhe tarefas conforme o déficit:

```text
pouco carvão      -> minerador busca carvão
pouco ferro       -> minerador busca ferro
pouca madeira     -> lenhador busca madeira
pouca comida      -> fazendeiro produz comida
raw_iron sobrando -> artesão funde iron_ingot
faltam ferramentas -> artesão fabrica reposição
estoque estável   -> explorador pode explorar
guarda            -> protege o dono
```

Para consultar a demanda atual:

```text
!colonia necessidades
```

O estoque é sincronizado periodicamente. Se um worker falhar em uma tarefa automática, recebe um pequeno período de espera antes de nova tentativa para evitar loops de erro.


## Projetos da colônia

O orquestrador também trabalha com objetivos compostos. Um projeto aumenta temporariamente as metas do estoque, garante a composição mínima de trabalhadores e usa o modo automático para executar as etapas.

Comandos:

```text
!projeto casa
!projeto fazenda
!projeto mina
!projeto vila

!projeto status
!projeto cancelar
!projeto tipos
```

É obrigatório configurar antes:

```text
!base aqui
!estoque aqui
```

Ao iniciar um projeto, o EduardoBot verifica as profissões existentes. Se houver capacidade na colônia, cria automaticamente os bots que faltarem e ativa a orquestração automática.

### Projeto casa

Mantém reservas mínimas de materiais, comida, combustível, ferro e ferramentas. Depois dos recursos atingirem as metas, um construtor recebe a obra de um abrigo 3x3 próximo à base.

### Projeto fazenda

Prioriza uma reserva maior de alimentos e madeira e garante a presença de fazendeiro e artesão. Depois das metas de recursos, o fazendeiro executa uma ação física: prepara um canteiro 5x5, tenta criar irrigação central, ara a terra e planta sementes/comidas plantáveis disponíveis.

Para irrigação autônoma, deixe um `water_bucket` no estoque central ou construa a base perto de uma fonte de água. Sem água, a ação é considerada incompleta e será tentada novamente pelo projeto.

### Projeto mina

Cria uma equipe com dois mineradores, artesão, lenhador e guarda. Aumenta as metas de combustível, ferro, picaretas e materiais de construção e, depois, um minerador abre fisicamente um túnel de dois blocos de altura em uma formação rochosa próxima. Os blocos coletados são enviados de volta ao estoque central.

### Projeto vila

É o projeto mais amplo. A composição padrão é:

```text
2 mineradores
2 lenhadores
1 fazendeiro
1 artesao
1 construtor
1 guarda
1 explorador
```

O projeto aumenta as metas de comida, madeira, combustível, ferro, ferramentas e construção. Quando os recursos ficam prontos, a vila executa três casas em posições diferentes, uma fazenda física e uma entrada/túnel de mina.

Fluxo:

```text
!projeto vila
      ↓
verificar trabalhadores
      ↓
criar profissões ausentes
      ↓
aumentar metas do estoque
      ↓
coletar / fundir / fabricar
      ↓
atingir recursos necessários
      ↓
construir casas em offsets diferentes
      ↓
marcar projeto concluído
```

As casas podem usar uma combinação de cobblestone, stone, deepslate, planks e dirt disponíveis no estoque; não é mais necessário ter 23 blocos do mesmo tipo.


### Movimento Baritone, papéis do enxame e mapa

Inspirado no [minepilot](https://github.com/lunarjjo/minepilot) e no enxame do
[JesseRWeigel](https://github.com/JesseRWeigel/mineflayer-chatgpt):

- `lib/baritone-movements.js`: perfis de movimento sobre o pathfinder —
  `careful` (seguir/fugir: não cava), `surface` (andar natural), `tunnel`
  (minerador: cavar sai barato) e `bridge` (construtor: colocar andaime sai
  barato). Custo de cavar/colocar vem daí, como as penalidades do Baritone.
- `lib/swarm-roles.js`: coleira territorial por papel (explorador 500,
  guarda 300, minerador 250, resto 100–150 blocos da base; worker ocioso
  fora da coleira volta sozinho), baú categorizado
  (`food/wood/fuel/iron/building/tools/other`) e a melhor armadura que o
  worker já tem vestida automaticamente.
- Painel (`http://127.0.0.1:3006/dashboard`): mapa 2D do enxame com a
  posição de todos os bots; clicar no mapa manda o bot principal até lá
  (`!ir x,z`, aceita coordenadas além de lugares nomeados).

## Persistência da colônia

Base, estoque, modo automático, quantidade de workers por profissão e projeto atual são salvos localmente em:

```text
.data/colony-state.json
```

Esse arquivo está no `.gitignore` e não é enviado ao GitHub. O caminho pode ser alterado:

```bash
COLONY_STATE_FILE=/caminho/estado.json node index.js
```

Ao reiniciar o bot, ele tenta restaurar automaticamente:

```text
base
estoque central
workers por profissão
projeto em andamento
modo automático
```

Uma ação de projeto que estava em execução no momento da queda volta como **pendente**, para ser retomada com segurança em vez de ser considerada concluída sem confirmação.

## Smoke test no mundo real

O CI valida sintaxe e lógica sem um servidor Minecraft. Para validar a sessão real do Forge/TLauncher, depois de entrar no mundo use:

```text
!smoke
```

O teste verifica ao vivo:

- se o EduardoBot terminou o spawn;
- se o pathfinder está carregado;
- se o registry de itens/blocos está disponível;
- se a base foi definida;
- se o estoque central foi configurado;
- se o baú/barrel pode realmente ser aberto e lido;
- estado dos workers conectados;
- estado do projeto atual.

Exemplo de preparação:

```text
!base aqui
!estoque aqui
!bot criar minerador
!smoke
```

Esse comando é o smoke test E2E disponível para o ambiente real. Ele precisa ser executado no seu mundo porque o GitHub Actions não possui acesso ao servidor LAN da sua máquina.

### Missões em servidor descartável (Python)

`test/test_mission_server.py` sobe um servidor vanilla 1.20.1 oficial em diretório temporário, inicia
`index.js` com estado isolado, envia `!missao` pelo dashboard e confere o inventário **pelo RCON do
servidor** — não só pelo relatório do bot. Cobre coleta, cancelamento e retomada após restart.

```bash
python3 scripts/download-vanilla-server.py --version 1.20.1 --output .cache/vanilla-1.20.1.jar
MBOT_TEST_SERVER_JAR="$PWD/.cache/vanilla-1.20.1.jar" \
MBOT_TEST_EULA_ACCEPTED=1 \
python3 -m unittest discover -s test -p 'test_mission_server.py' -v
```

Requer Java 17+ (`MBOT_TEST_SERVER_JAVA` aponta outro binário). Sem o JAR ou sem o aceite da EULA,
os testes são pulados. O job `mission-server-e2e` do CI baixa o JAR com SHA-1 fixado e executa a
mesma suíte em cada PR. Os logs ficam em `logs/mission-server-e2e/`.


## Roadmap

O roadmap técnico do projeto está em [`docs/ROADMAP.md`](docs/ROADMAP.md). Ele inclui a avaliação e a estratégia de adoção para `mineflayer-statemachine` e `mineflayer-builder`.

## Plugins avaliados para 1.20.1

A matriz de plugins Mineflayer e Paper/Spigot avaliados para esta versão está em
[`docs/plugins-1.20.1.md`](docs/plugins-1.20.1.md).

A recomendação atual é manter o comportamento crítico do bot com fallback próprio.
O primeiro plugin Mineflayer a ser testado como backend opcional será
`mineflayer-collectblock`. Para servidor Paper, CoreProtect e Chunky são os
candidatos operacionais mais úteis para uma colônia autônoma.


## StateMachine experimental

A exploração dos workers possui um backend experimental com
`mineflayer-statemachine`. Ele não é instalado como dependência padrão.

Para testar:

```bash
npm install --no-save --package-lock=false mineflayer-statemachine@1.7.0
MBOT_STATEMACHINE=1 node index.js
```

Sem a variável, o fluxo clássico de exploração permanece ativo. A promoção para
runtime padrão depende de teste real em Minecraft 1.20.1.

## Plugins de runtime opcionais

O bot pode carregar plugins da comunidade sem remover os fallbacks próprios.

```text
mineflayer-pvp
minecrafthawkeye
mineflayer-tool
mineflayer-collectblock
prismarine-viewer
mineflayer-web-inventory
```

Todos podem ser desligados:

```bash
MBOT_PLUGINS=0 node index.js
```

Ou pulados individualmente:

```bash
MBOT_PLUGINS_SKIP=pvp,hawkeye node index.js
```

O corpo a corpo escolhe o melhor backend disponível: custom-pvp → mineflayer-pvp → implementação própria. Pode forçar o backend:

```bash
MBOT_MELEE=custom node index.js
MBOT_MELEE=pvp node index.js
MBOT_MELEE=manual node index.js
```

Se `custom` não estiver disponível, cai para pvp e depois manual.

A coleta própria continua sendo o padrão. O `mineflayer-collectblock` só assume quando explicitamente habilitado:

```bash
MBOT_COLLECTBLOCK=1 node index.js
```

Nos testes reais em 1.20.1, a coleta própria foi mais confiável em minério subterrâneo, então esse plugin permanece experimental.

Para acompanhar o bot pelo navegador:

```bash
MBOT_VIEWER_PORT=3007 MBOT_INVENTORY_PORT=3008 node index.js
```

- `3007`: visão 3D em primeira pessoa, acompanhando a posição e o olhar do bot;
- `3008`: inventário web.

As duas escutam só em `127.0.0.1` (os adaptadores prontos dos pacotes escutam em
todas as interfaces; veja `lib/web-views.js`).

Se um plugin não carregar ou não suportar a versão conectada, o bot registra a falha e continua com sua implementação própria.

## Painel de testes ao vivo

Painel local para acompanhar o bot e rodar cenários de teste com evidência,
sem recarregar a página:

```bash
MBOT_DASHBOARD=1 MBOT_VIEWER_PORT=3007 MBOT_INVENTORY_PORT=3008 node index.js
# abra http://127.0.0.1:3006/dashboard
```

- Desligado por padrão; porta em `MBOT_DASHBOARD_PORT` (padrão 3006). Tudo em `127.0.0.1`.
- Mostra: 3D do bot principal (se `MBOT_VIEWER_PORT`), inventário (lista, ou a
  página web se `MBOT_INVENTORY_PORT`), posição, dimensão, vida/fome, modo e
  tarefa, workers (clique numa linha para ver o inventário dele), projeto,
  logs do console e eventos com filtros, e o histórico da sessão.
- Cenários (`core/scenarios.js`): conexão, inventário, coletar 1 tronco, smoke,
  criar worker e visualizador. Estados `PENDING`, `RUNNING`, `PASS`, `FAIL`,
  `SKIPPED` e `BLOCKED`. `PASS` só com a evidência completa e validada no
  servidor; pré-condição não atendida vira `BLOCKED`. Cada transição vai para o
  `EventLog` (`scenario_status`). O histórico vale para a sessão atual.
- Segurança: a API só executa ids do catálogo (nenhum comando, código ou
  argumento vindo do navegador), aceita só `Host` de loopback e o POST exige o
  cabeçalho `X-Mbot-Dashboard` e origem local.
- Limites: 3D e inventário web só do bot principal. Se o bot cair, o processo
  sai e o painel mostra "offline" até o supervisor (`npm run sempre` ou systemd)
  reconectar; a página se recupera sozinha.

## Perfil recomendado: servidor 1.20.1

Para o novo servidor, o perfil recomendado é Minecraft Java **1.20.1**. O bot detecta essa versão pelo ping e usa o protocolo normal, sem aplicar as correções específicas do Forge 26.3.

Pode forçar explicitamente:

```bash
MINECRAFT_HOST=127.0.0.1 \
MINECRAFT_PORT=25565 \
MINECRAFT_VERSION=1.20.1 \
MINECRAFT_PROFILE=vanilla1201 \
node index.js
```

Perfis disponíveis:

```text
auto          detecta pelo servidor
vanilla1201   força Minecraft 1.20.1 padrão/Paper
forge         usa camada Forge sem patches 26.3
forge263      mantém compatibilidade do ambiente Forge 26.3
```

Use no chat:

```text
!servidor
```

para ver versão, perfil e protocolo atualmente conectados. O `!smoke` também inclui o perfil do servidor nas verificações.

## Missões do dono (`!missao`)

Uma missão é decomposta em um grafo durável (`core/MissionStore.js`) e executada
nó a nó (`core/MissionRunner.js`). O estado fica em `.data/missions.json`
(altere com `MBOT_MISSION_FILE`), separado do estado da colônia.

```text
!missao pegar carvão 32 guardar
!missao fabricar iron_pickaxe 1
!missao entregar pao 8 bau
!missao ir base
!missao status
!missao cancelar <id>
!missao retomar <id>
```

Regras:

- "Pegar/fabricar N" significa **ter pelo menos N**, não ganhar N: item que já
  está na mochila conta. "Entregar" exige prova de que o item **saiu** da mochila.
- Nenhuma missão termina `completed` sem o verificador reler inventário, posição
  ou contêiner. Aceite de HTTP/chat não conta.
- Falha de navegação/coleta é classificada (`PATH_TIMEOUT`, `PATH_NO_PATH`,
  `RESOURCE_NOT_FOUND`, `PROTECTED_AREA` etc.) antes de decidir retry.
- Reinício converte `running` em `interrupted`; nada é reexecutado
  automaticamente. Use `!missao retomar <id>`.
- A missão não dispara o depósito automático do `runTask`: quem entrega é o nó
  `deposit`/`deliver`, com verificação própria.
- A arbitragem global com preempção (Fase 1c) ainda não está ligada; uma missão
  só começa se o principal e os workers estiverem livres.

Telemetria do pathfinder (`noPath`, `timeout`, `stuck`, `dig_error`,
`place_error`) é registrada por `lib/nav-telemetry.js` em todos os bots.

## Autonomia do companheiro

Além da automação da colônia, o próprio EduardoBot pode jogar sozinho como companheiro:

```text
!autonomo
!metas
!autonomo off
```

A progressão é determinística, sem LLM. Ele tenta manter comida, fabricar ferramentas, conseguir carvão/tochas, minerar e fundir ferro, produzir equipamento e vestir automaticamente a melhor armadura disponível.

As metas são calculadas usando o registro da versão conectada. Assim, itens que não existem no Minecraft 1.20.1, como tiers específicos de versões posteriores, não entram no planejamento.

### Segurança à noite

Quando está autônomo ou longe do dono durante a noite, o EduardoBot tenta:

1. encontrar uma cama próxima e dormir;
2. se não houver cama, localizar solo seguro;
3. cavar um pequeno abrigo;
4. fechar a entrada;
5. esperar amanhecer;
6. sair e continuar a tarefa anterior.

Enquanto está protegido no abrigo, ele não abandona o local para perseguir monstros.

### Equipamento

Periodicamente o EduardoBot:

- veste automaticamente a melhor armadura do inventário;
- verifica se já possui materiais para melhorar espada e picareta;
- fabrica a melhoria sem sair para coletar materiais extras;
- mantém combate/fuga como reflexos de maior prioridade.

O estado de `!autonomo` é persistido junto com base, estoque, workers e projetos.

## Cérebro central

`!cerebro` liga uma camada de decisão que arbitra entre segurança, resgate,
sobrevivência, noite, estoque, rotina, progressão e companhia:

```text
!cerebro
!cerebro status
!cerebro off
```

Ele é determinístico (sem LLM e sem aleatoriedade na decisão), usa uma rede de
sensores/drives/ações com inibições e ramos, pausas humanas e backoff, e aparece
no painel em `brain`. O estado fica persistido: depois de ligado, continua após
reinícios (`MBOT_BRAIN=1` força autostart em estado novo). Rotina, autonomia e
cérebro são mutuamente exclusivos. O resgate inclui escada manual segura para
sair de água/cavernas quando o pathfinder falha. Detalhes em `docs/CEREBRO.md`.

Histórico completo de implementação, bugs e evidências:
`docs/HISTORICO_IMPLEMENTACAO.md`.

## Rotina diária

`!rotina` liga uma rotina de dia inteiro no bot principal: em vez de perseguir
metas o tempo todo, ele segue o relógio do jogo.

```text
!rotina          # liga a rotina (define a base atual se ainda não houver)
!rotina status   # fase, atividade atual, fome, carga e próxima meta
!rotina off      # desliga e volta a seguir o dono
```

| Fase | O que ele faz |
|---|---|
| amanhecer | come se estiver com fome e começa o trabalho do dia |
| manhã/tarde | progressão: comida, madeira, ferramentas, carvão/tochas, ferro e equipamento |
| tarde distante ou carga cheia | volta para a base |
| anoitecer | guarda a carga, cozinha comida crua, faz tochas e descansa |
| noite | dorme se houver cama; sem cama, cava um abrigo e espera amanhecer |

Comportamento natural: pausas curtas entre ações, olhar ao redor quando está à
toa, fala curta nas transições de fase e caminhada normal (sem teleporte). O
combate/fuga continua sendo reflexo de maior prioridade: enquanto há ameaça
perto, a rotina não inicia nada novo.

Regras práticas:

- A rotina não é persistida: reiniciar o bot volta ao padrão `!seguir`.
- Comandos explícitos como `!ficar`, `!seguir`, `!cancelar` e `!autonomo`
  desligam a rotina.
- Sem base definida, `!rotina` tenta definir a posição atual como base. Se não
  for possível, ele trabalha de dia e improvisa abrigo à noite.
- Sem baú configurado ele não guarda carga; use `!estoque aqui` antes.
- `MBOT_ROUTINE_*` não existe de propósito: os limites ficam em
  `lib/routine.js` e são cobertos por `test/routine.test.js`.


## Locais, navegação e patrulha

Além da base, é possível salvar até 64 locais nomeados. Eles são persistidos no mesmo estado local da colônia.

Exemplo:

```text
!local salvar vila
!local salvar mina
!local salvar fazenda
!local listar
```

O nome é normalizado, então `Mina de Ferro` vira `mina-de-ferro`.

Para mover o EduardoBot:

```text
!ir mina
!voltar base
!voltar vila
```

Ao chegar com `!ir` ou `!voltar`, ele fica parado no destino. Uma ordem manual de navegação desliga o modo autônomo do companheiro.

### Patrulha

É possível criar uma rota contínua com dois ou mais locais:

```text
!patrulha base vila mina
!patrulha status
!patrulha off
```

A patrulha não é retomada automaticamente depois de reiniciar o processo. Os locais continuam salvos, mas a rota precisa ser iniciada novamente. Isso evita que o bot comece a se deslocar sem uma nova ordem depois de uma queda/restart.

Se combate, fuga ou outra ordem manual interromper a patrulha, ela é encerrada.

### Workers em locais específicos

Um bot auxiliar também pode ser enviado para um ponto salvo:

```text
!enviar minerador_01 mina
!enviar guarda_01 vila
```

Para exploração dirigida:

```text
!explorar mina 96
```

O orquestrador escolhe um worker com papel `explorador` e faz a exploração em torno daquele ponto, em vez de usar somente a base como centro.

### Dimensões

Cada local registra a dimensão em que foi salvo quando essa informação está disponível. O bot recusa navegação direta para um waypoint de outra dimensão; atravessar portais será tratado por uma camada específica de Nether/End em uma evolução posterior.


## Criação de animais

O EduardoBot e os fazendeiros agora conseguem trabalhar com criação animal de forma explícita.

Comandos:

```text
!animais
!animais 32

!reproduzir vaca 2
!reproduzir ovelha 2
!reproduzir porco 1
!reproduzir galinha 3

!tosquiar 5
```

Espécies suportadas:

```text
vaca / cow
ovelha / sheep
porco / pig
galinha / chicken
coelho / rabbit
cabra / goat
mooshroom
lhama / llama
```

O alimento usado depende da espécie:

```text
vaca, ovelha, cabra, mooshroom -> wheat
porco -> carrot / potato / beetroot
galinha -> sementes
coelho -> carrot / golden_carrot / dandelion
lhama -> hay_block
```

Se houver um worker `fazendeiro`, o orquestrador delega a tarefa a ele. Sem fazendeiro, o próprio EduardoBot executa.

O sistema reporta quantos animais foram **alimentados** e quantos pares foram tentados. Isso é intencional: o servidor ainda decide se a reprodução acontece de fato, pois animais jovens ou em cooldown podem aceitar/interagir de forma diferente.

Para tosquia, o bot procura `shears` no inventário, depois no estoque central e, se necessário, tenta fabricar uma tesoura usando a cadeia de produção. A lã coletada é enviada de volta ao estoque quando possível.

A reprodução continua sob comando explícito por padrão. Quando o curral físico da espécie está completo, reprodução e manejo passam a considerar somente os animais que estão dentro dele.


## Currais e manejo populacional

A criação animal agora possui uma camada física e uma camada de controle de população.

Para construir um curral:

```text
!construir curral vaca
!construir curral ovelha
!construir curral porco
```

O blueprint padrão tem **7x7 blocos**, com 23 cercas e 1 portão. O sistema tenta usar uma família de madeira disponível no inventário/estoque e, quando possível, fabricar as peças restantes pela cadeia de produção.

Cada espécie possui um offset padrão diferente em relação à base para evitar sobreposição entre currais.

O construtor é preferido para a obra. Se não houver construtor, um fazendeiro pode executar a construção.

### Meta populacional

Em vez de reprodução sem limite:

```text
!manejo vaca 8
!manejo ovelha 10
!manejo galinha 12
```

O sistema conta os animais próximos e calcula quantos pares devem ser tentados. Se a população já estiver na meta, não consome alimento. O número de tentativas também é limitado pela quantidade de animais disponíveis.

Exemplo:

```text
4 vacas + meta 8
-> déficit 4
-> no máximo 2 pares disponíveis naquele ciclo
```

O comando não abate animais acima da meta. Nesta etapa, o limite serve para impedir reprodução desnecessária; descarte/abate seletivo só será adicionado com regras explícitas de reserva mínima.


### Captura para o curral

Depois de construir o curral, consulte o estado:

```text
!curral vaca
!curral ovelha
```

O comando verifica o mundo real: quantidade de cercas, presença/estado do portão e quantos animais da espécie estão dentro.

Para levar animais encontrados nas proximidades para o curral:

```text
!capturar vaca 2
!capturar ovelha 4
!capturar galinha 6
```

É necessário ter um worker `fazendeiro`. O fazendeiro:

1. procura um alimento que atraia a espécie;
2. retira esse alimento do estoque central quando necessário;
3. encontra animais da espécie fora do curral;
4. aproxima-se segurando o alimento;
5. leva o animal até a entrada;
6. abre o portão;
7. entra no curral mantendo o alimento na mão;
8. confirma se o animal cruzou o limite;
9. fecha o portão;
10. sai sem alimento na mão e fecha novamente o portão.

O portão fica aberto apenas durante a passagem para reduzir fuga dos animais já confinados.

A associação entre espécie e curral é determinística a partir da posição da base. Por isso não é preciso salvar coordenadas adicionais: após um reinício, o sistema recalcula o mesmo local e valida se a estrutura ainda existe.

Quando um curral está completo:

```text
!reproduzir vaca 2
!manejo vaca 8
```

usam apenas vacas que estejam fisicamente dentro do curral. Se o curral estiver ausente ou incompleto, o comportamento anterior por proximidade continua disponível como fallback.

A captura depende do comportamento nativo de atração do Minecraft e do caminho estar livre entre o animal e o portão. Terreno irregular, água, cercas extras ou obstáculos podem impedir uma captura; nesses casos a tarefa reporta menos animais capturados do que o solicitado.


### Metas automáticas de rebanho

É possível transformar o tamanho do rebanho em uma meta persistente da colônia:

```text
!curral meta vaca 8
!curral meta ovelha 10
!curral metas
```

Para remover uma meta:

```text
!curral meta vaca off
```

As metas são salvas em `.data/colony-state.json` junto com o restante do estado da colônia.

Quando `!colonia auto` está ativo, o orquestrador usa esta ordem:

```text
projeto ativo
  ↓
metas de animais
  ↓
demanda comum do estoque
```

Para cada espécie configurada:

```text
curral ausente/incompleto
  -> fazendeiro tenta construir o curral

menos de 2 animais dentro
  -> tenta capturar animais próximos até formar o par inicial

2 ou mais, abaixo da meta
  -> entra no curral e tenta reprodução controlada

meta atingida
  -> nenhuma ação
```

O alvo é limitado a 2–32 animais por espécie. Falhas de terreno, falta de alimento, ausência de animais próximos ou curral obstruído entram no sistema de backoff do modo automático. Depois de uma tentativa de reprodução considerada bem-sucedida, a espécie recebe um cooldown de 5 minutos antes de outra tentativa automática, evitando consumo repetitivo de alimento.


## Produção animal não letal

Com um fazendeiro e currais funcionais:

```text
!produto la 8
!produto leite 3
!produto ovos
```

- **Lã:** usa o curral de ovelhas, obtém tesoura, ignora filhotes, recolhe os drops e deposita no estoque.
- **Leite:** usa o curral de vacas, obtém baldes antes de entrar, aproxima-se fisicamente das vacas adultas e confirma os baldes de leite.
- **Ovos:** entra no curral das galinhas e recolhe apenas ovos já existentes no chão; não espera indefinidamente.

Essas tarefas não abatem animais e não reduzem metas populacionais. Carne e couro permanecem fora desta etapa até existir política explícita de reserva mínima.


## Laya como motor de decisão experimental

A branch experimental possui cliente Node, sidecar local Laya e suporte no
`DecisionCoordinator`, mas **ainda não liga o modelo ao runtime real**. Nesta
fase o Laya deve ser validado pelo Minecraft Decision Gauntlet, sem executar
ações no mundo.

Veja [`docs/LAYA_DECISION_ENGINE.md`](docs/LAYA_DECISION_ENGINE.md).

Há também um shadow mode opcional (`MBOT_LAYA_SHADOW=1`) que observa decisões
reais da colônia em paralelo e só registra logs — ele nunca decide nem
executa nada. Veja [`docs/LAYA_SHADOW_MODE.md`](docs/LAYA_SHADOW_MODE.md).
