# Histórico de implementação — rotina, cérebro e autonomia

Última atualização: 2026-11-26

Este documento consolida tudo o que foi implementado, testado e observado no
bot, desde os primeiros testes no servidor novo até o cérebro determinístico com
rede de decisão e o teste de autonomia do zero.

Documentos relacionados:

- `docs/ROTINA.md` — rotina diária.
- `docs/CEREBRO.md` — cérebro, rede neural determinística e resgate.
- `docs/AUTONOMY_ACCEPTANCE.md` — critérios de aceite para 100% autônomo.
- `README.md` — comandos e visão geral.

---

## 1. Resumo executivo

O bot passou de um conjunto de comandos e metas para uma operação em camadas:

```text
reflexos de segurança
    ↓
percepção com cache
    ↓
cérebro determinístico (rede de sensores → drives → ações → ramos)
    ↓
rotina diária / autonomia / sono / estoque / resgate / social
    ↓
executor existente (runTask, pathfinder, craft, storage, climb)
    ↓
verificação, histórico, backoff e persistência
```

Principais resultados:

- conexão e spawn reais confirmados em `192.168.0.100:25567`;
- rotina diária com fases do jogo;
- cérebro determinístico com pesos, inibições, histerese e ramos;
- persistência do cérebro (`brain: true`) e do seu estado interno;
- resgate de água/caverna com nado, escada manual e confirmação de subida;
- watchdog de inatividade;
- progressão real sem itens doados: madeira → ferramentas → fornalha → tochas →
  carvão → ferro;
- suíte final com **1089 testes passando, 0 falhas**.

---

## 2. Linha do tempo

### 2.1 Primeiro teste no servidor novo

- Servidor antigo `192.168.0.74:25567` não respondia.
- Servidor novo `192.168.0.100:25567` respondeu.
- Bot conectou, spawnou em survival, HP/fome `20/20`.
- Percepção real: blocos, minérios, zumbi e bioma `terralith:hot_shrubland`.
- Ação física validada: minerou `coal_ore` e ficou com `coal` no inventário.
- Encerramento limpo com `!parar` (exit 0).

### 2.2 Rotina diária

Implementada em `lib/routine.js` e integrada ao bot principal.

Fases pelo relógio do jogo:

| Fase | Comportamento |
|---|---|
| amanhecer | acorda, come se necessário, inicia trabalho |
| manhã/tarde | progressão: comida, madeira, ferramentas, carvão, ferro |
| anoitecer | volta para base, guarda carga, cozinha, faz tochas |
| noite | dorme com cama ou cava abrigo |

Comportamento humano:

- pausas variáveis entre ações;
- olhar ao redor quando ocioso;
- falas curtas em transições;
- caminhada normal pelo pathfinder;
- combate/fuga como reflexo prioritário.

Comandos:

```text
!rotina
!rotina status
!rotina off
```

### 2.3 Cérebro determinístico

Criado `lib/brain.js` como camada central de decisão.

Prioridades originais:

1. segurança/morte/lava/ameaça;
2. resgate de água/subsolo;
3. sobrevivência (comer/buscar comida);
4. noite (cama/abrigo);
5. logística (base/estoque);
6. rotina diária;
7. progressão/autonomia;
8. social;
9. exploração.

Comando e persistência:

```text
!cerebro
!cerebro status
!cerebro off
```

O estado é persistido em `brain` no arquivo de colônia e restaurado no startup.
`MBOT_BRAIN=1` força autostart em estado novo.

### 2.4 Rede neural determinística

Evoluído para `lib/brain-network.js`, uma rede auditável e reproduzível:

```text
sensores → drives → ações → ramos
```

- 20+ sinais normalizados (fome, vida, água, teto, noite, carga, estoque, dono,
  metas, matéria-prima, tochas etc.);
- 9 drives (preservação, nutrição, descanso, organização, progressão, social,
  exploração, noite, fuga);
- 12 ações (comer, buscar comida, resgatar, dormir, abrigar, voltar, guardar,
  cozinhar, tochas, trabalhar, seguir, explorar, esperar);
- conexões inibitórias por perigo, noite, água e mochila cheia;
- histerese para evitar oscilação;
- ramos concretos: `water`, `cave`, `climb_then_travel`, `goal:ferro`,
  `dig_shelter`, `inventory`, `forage`, etc.;
- `scores`, `drives`, `activeDrives`, `branch`, `path`, `confidence` e
  alternativas expostos no painel;
- PRNG semeado apenas para pausa: mesma entrada, mesma decisão e mesma pausa.

### 2.5 Percepção, histórico e watchdog

- `lib/sensor-cache.js`: cache com TTL de 1,5 s para sensores caros.
- Histórico das últimas 20 decisões no cérebro (10 no painel).
- Evento `brain_decision` registrado no log de eventos quando a ação muda.
- Watchdog: após 2 minutos sem progresso ou deslocamento, muda de atividade.
- `brainState` persistido: falhas, backoff, progresso e histórico.
- `nudgeAfter` testado unitariamente.

### 2.6 Resgate e navegação

Evoluções em `lib/climb.js`:

1. subida em trechos pelo pathfinder;
2. escada manual segura;
3. limpeza de teto baixo;
4. apoio em água/ar com blocos do inventário;
5. pilar no próprio poço quando não há parede;
6. `swimOut` para cavar acima e nadar;
7. nado na direção da base, não apenas pulo no lugar;
8. evita lava, água como apoio, bedrock e blocos que caem;
9. confirma se a altura aumentou;
10. `thinkTimeout` limitado a 1500 ms durante subidas;
11. fallback manual em 5 s, não 90 s;
12. `margin: 1` no resgate.

Confirmações de chegada:

- `goNear` confirma distância real após o `goto`;
- `goToPoint` confirma posição real;
- isso corrigiu o falso sucesso em que `mineflayer-pathfinder` resolvia `goto`
  com caminho vazio e o bot tentava abrir um baú a 62 blocos de distância.

### 2.7 Estoque

- `StorageManager.ensureChestMaterials` prepara baú novo:
  - usa baú/mesa já guardados;
  - retira madeira em quantidades parciais;
  - reaproveita mesa do estoque.
- Expansão de baú cheio testada com baú/mesa/madeira.
- Âncora logística passou a ser o baú quando configurado, evitando oscilação
  base ↔ baú.
- Recuo de 5 min para baú cheio/sem espaço.

### 2.8 Autonomia operacional

- cérebro persistido e restaurado após reinícios;
- supervisor com circuit breaker;
- auto-depósito de ferro desativado quando rotina/cérebro estão no comando;
- comandos explícitos do dono desligam rotina/cérebro;
- watchdog de inatividade;
- `targetXZ` no resgate para nadar em direção à base.

---

## 3. Bugs corrigidos

| Bug | Correção |
|---|---|
| Bot parava cedo com “carga cheia” | decisão por slots livres, não por quantidade de itens |
| Fornalha em ciclo (fabricar → depositar → fabricar) | carga de trabalho não é depositada após cada tarefa |
| Volta à base em loop com baú cheio | recuo de 5 min e bloqueio no cérebro |
| Base inalcançável repetia a cada segundo | recuo de 90 s |
| `goto` resolvia sem chegar | confirmação real em base/baú |
| Abria baú a 62 blocos | mesma confirmação + diagnóstico de distância |
| Rotina ignorava “descansar no fim do dia” | rede honra `routine.wait` no anoitecer |
| Inibição de estoque era vencida pelo bônus da rotina | bônus aplicado antes das inibições |
| Depósito automático de ferro cancelava resgate | depósito automático suspenso com cérebro ligado |
| A* bloqueava o event loop por 30 s | `thinkTimeout` 1500 ms no resgate |
| Resgate tentava só quando diferença > 10 | `margin: 1` no resgate |
| Nado subia/descia no mesmo ponto | nado com direção da base |
| Ameaça a 11 blocos não inibia resgate | raio de inibição 16 blocos |
| Cérebro não persistia | `brain` + `brainState` no estado |
| Log enganoso de “erro de conexão” em pacote modded | classificado como aviso de protocolo |
| Escada sem apoio em água | apoio com bloco + nado + pilar |
| `origin.offset` em posição simples | uso de `Vec3` |

---

## 4. Comandos e flags

### Chat

```text
!cerebro
!cerebro status
!cerebro off

!rotina
!rotina status
!rotina off

!ficar
!seguir
!cancelar
!parar
!metas
```

### Ambiente

```text
MBOT_BRAIN=1              # autostart do cérebro em estado novo
MBOT_COMPANION_AUTOSTART=0
MBOT_COLONY_AUTOSTART=0
MBOT_DECISION_ENGINE=deterministic
```

Estado operacional usado no teste de autonomia:

```text
COLONY_STATE_FILE=.data/autonomo-state.json
MEMORY_FILE=.data/autonomo-memory.json
MBOT_WORLD_MEMORY_FILE=.data/autonomo-world-memory.json
MINECRAFT_BOT_NAME=autonomo_bot
```

---

## 5. Arquivos

### Novos

- `lib/routine.js`
- `lib/brain.js`
- `lib/brain-network.js`
- `lib/sensor-cache.js`
- `docs/ROTINA.md`
- `docs/CEREBRO.md`
- `docs/AUTONOMY_ACCEPTANCE.md`
- `docs/HISTORICO_IMPLEMENTACAO.md`
- `test/routine.test.js`
- `test/routine-wiring.test.js`
- `test/brain.test.js`
- `test/brain-network.test.js`
- `test/brain-wiring.test.js`
- `test/brain-persistence.test.js`
- `test/sensor-cache.test.js`
- `test/autonomy-wood.test.js`

### Alterados

- `index.js` — rotina, cérebro, rede, resgate, watchdog, persistência, painel.
- `lib/climb.js` — escada manual, nado, limites de pathfinder, confirmações.
- `lib/autonomy.js` — meta explícita de madeira.
- `lib/food.js` — helper de chegada (`arrivedAtGoal`).
- `core/StorageManager.js` — subida até baú, confirmação, materiais de baú.
- `core/StateStore.js` — `brain` e `brainState`.
- `README.md` — comandos e seções de cérebro/rotina.
- `test/climb.test.js`, `test/storage-path-failure.test.js`,
  `test/main-task-resume.test.js`, `test/fault-injection.test.js`.

---

## 6. Evidências ao vivo

### Rotina

- Trabalho real no servidor: machado de pedra, fornalha, tochas, ferro.
- Anoitecer: escolheu `return_base`.
- Noite: escolheu abrigo e cavou proteção.
- Depósitos confirmados em baú.

### Cérebro

- Decisão noturna real:

```text
drive: rest
ação: shelter
score: 5.375
ramo: dig_shelter
confiança: 0.669
```

- Resgate real: `y=51 → y=62`, cérebro marcou `completed: 1`.
- Nado direcionado: `y=49 → y=56+`, com deslocamento horizontal.
- Segurança: `safety/yield_reflex` quando ameaça próxima.

### Teste do zero (`autonomo_bot`)

Personagem novo, estado limpo, sem itens doados:

- `wooden_pickaxe`;
- `stone_pickaxe`;
- `stone_sword`;
- `stone_axe`;
- `furnace`;
- carvão (múltiplas coletas);
- tochas;
- watchdog disparou e retomou atividade;
- retorno à base no anoitecer;
- abrigo na noite;
- `iron_sword` e `crossbow` no inventário;
- 31 ações concluídas;
- apenas 1 falha de resgate registrada;
- vida `20/20`.

Estado no momento deste documento:

```text
nome: autonomo_bot
posição: -19.5, 68, -10.5
vida/fome: 20/20, 13/20
tarefa: passar a noite
cérebro: shelter / dig_shelter
```

---

## 7. Testes

Evolução da suíte:

| Momento | Testes |
|---|---:|
| primeira rodada com rotina | 1013 |
| após cérebro e resgate | 1030–1080 |
| suíte final desta etapa | **1089** |

Coberturas principais:

- rotina: fases, prioridades, pausas, backoff;
- cérebro: determinismo, prioridades, resgate, sono, logística, histórico,
  export/restore, backoff;
- rede neural: normalização, drives simultâneos, inibições, histerese, ramos,
  bônus da rotina vs inibição;
- persistência: `brain`, `brainState`, save/load;
- sensores: TTL, recálculo, clear;
- madeira: meta e conclusão por troncos/tábuas;
- resgate: escada, água, teto baixo, pilar, lava, bedrock, cancelamento, nado;
- estoque: baú cheio, madeira parcial, baú/mesa guardados, chegada real;
- regressões: combate, pathfinder, workers, supervisor, MCP.

Comando:

```bash
npm run check
npm test
```

Resultado final: **1089 passando, 0 falhas**.

---

## 8. Limitações e pendências

1. **Soak de 2 h e overnight** ainda não concluído neste documento.
2. **Ferro completo** (armadura/ferramentas) a partir do zero ainda em progresso.
3. **BrainRuntime** ainda não foi extraído de `index.js`; a integração está no
   arquivo principal.
4. **Confirmação global de caminhada** foi aplicada só aos trajetos críticos;
   uma tentativa global quebrou cenários simulados e foi revertida.
5. **Baú cheio** depende de madeira/estoque; se não houver material, o ciclo
   continua limitado ao recuo.
6. **Pacote modded `declare_recipes` 0x6d** é avisado e ignorado; receitas
   modificadas podem não estar todas disponíveis.
7. **Modo shadow** do cérebro não implementado.
8. **Nenhum commit foi feito**; todas as mudanças estão na árvore de trabalho.

---

## 9. Próximos passos

1. Deixar `autonomo_bot` rodar até equipamento de ferro completo.
2. Executar soak de 2 h e overnight com reinício do processo/servidor no meio.
3. Extrair `BrainRuntime` de `index.js` e reduzir testes por string de código.
4. Avaliar confirmação de chegada em mais trajetos, com testes que simulem
   posição real.
5. Melhorar obtenção de madeira quando a região está desmatada.
6. Implementar `!cerebro shadow` para observar decisões sem executar.
7. Auditar o pacote modded de receitas e documentar fallback.
