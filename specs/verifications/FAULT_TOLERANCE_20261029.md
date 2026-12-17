---
type: verification
context: fault-tolerance-20261029
---
# Tolerância a falhas — 29/10/2026

Branch de trabalho: `feat/missao-minerios-equipe`.
Estado sem commit, sem merge, sem push, sem reiniciar o Minecraft, sem alterar
`.env`/launchers. Julia/Laya continuam em shadow, sem autoridade de execução.

Este documento separa explicitamente três coisas:

1. **Simulado** — resultado de teste determinístico que injeta a falha.
2. **Implementado** — o que mudou no código e por quê.
3. **Observado no jogo** — o que foi medido no servidor real.

## 1. Material cru (não os resumos)

### 1.1 Linha do tempo de `logs/bot-run.log`

Reconstrução por marcador `===== ... iniciando index.js =====`
(`node scripts/analyze-faults.js`, saída em `/tmp/faults.json`):

| métrica | valor medido |
| --- | --- |
| linhas | 33.651 |
| sessões | 104 |
| soma das durações | 113.025 s ≈ 31,4 h |
| `PATH_FAILED` | 347 |
| `[Tt]imeout` | **69** (não 72) |
| `caminho demorou demais` | 341 |
| `demorei demais para chegar ao estoque` | 222 |
| `[ferro] não guardei` | 37 |
| `expulso` | 5 |
| `baús cheios` | 5 |
| `socketClosed` | 14 linhas |
| `server_shutdown` | 6 linhas |
| `Nenhum servidor Minecraft encontrado` | 6 |

Discrepância registrada: o briefing cita 72 `Timeout`; a contagem real do
arquivo é 69 (48 com `T` maiúscula + 21 com `t` minúscula).

### 1.2 A sessão central

O marcador da sessão 96 começa em `2026-10-29T05:02:38.529Z`; o marcador
seguinte (97) começa em `08:04:35.209Z`. O supervisor registrou
`bot caiu ... após 10907s`. Diferença marcador-a-marcador: 10.916,7 s.

Nessa sessão:

- `PATH_FAILED`: 0.
- `caminho demorou demais`: 0.
- `demorei demais para chegar ao estoque`: 40.
- `[ferro] não guardei`: 20.
- `expulso`: 2 (`minerador_02`, `minerador_03`).
- fim: `Conexão encerrada (socketClosed).` +
  `multiplayer.disconnect.server_shutdown`.

As 347 ocorrências de `PATH_FAILED` estão em outras sessões; a maior é a 19
(`04:48:24` → `08:47:09`, 14.345 s, 86 ocorrências), seguida da 31 (50) e da 27
(30). Ou seja: o modo de falha dominante no log não é só o caminho, é o
**estoque inalcançável** no fim da sessão longa.

### 1.3 Os "reinícios que morreram em 1s"

O log mostra 6 sessões que morreram com `Nenhum servidor Minecraft encontrado`,
não 4:

- antes da sessão longa: 93, 94, 95 (`05:00:35`, `05:00:56`, `05:01:37`);
- depois do `server_shutdown`: 97, 98, 99 (`08:04:35`, `08:04:56`, `08:05:37`);
- a sessão 100 conectou em `08:06:38` e ficou 5.473 s.

Cada uma durou ~1 s de processo, mas o supervisor esperou 20/40/60 s entre elas.
O `aliveSeconds` era 1; o `restarts` nunca zerava porque nenhuma sessão passava
de 60 s. Esse é exatamente o loop que o circuit breaker precisa cortar.

### 1.4 Estado do git

- `git status --porcelain | wc -l` = **812** (inclui 799 arquivos com ruído de
  CRLF e 17 não rastreados, entre eles caches `__pycache__`).
- `git diff --ignore-all-space --numstat` = **11 arquivos**, 1.056 inserções,
  131 remoções. Os 8 arquivos do briefing continuam sendo os únicos com mudança
  real anterior; os 3 restantes são arquivos tocados agora:
  `core/BotManager.js`, `core/RequestQueue.js`, `iniciar-bot.js`.
- `git diff --numstat` (sem ignorar espaço) = 799 arquivos: **ruído de fim de
  linha**, não mudança. Não normalizar, não stagear indiscriminadamente.
- `git diff --check` acusa trailing whitespace em massa pelo mesmo motivo; não é
  evidência de regressão.

Nada foi commitado. O trabalho anterior permanece no working tree.

## 2. Implementado (delta)

### 2.1 `core/BotManager.js` — falha de worker vira estado

Antes: `bot.once('end')` fazia `this.workers.delete(name)`; o `roster` guardava
o papel, mas a queda só aparecia no log `[colônia] X expulso`.

Agora:

- o worker **permanece no mapa** como `desconectado`, com `failures`,
  `lastError`, `disconnectedAt`;
- `metrics()` expõe `workerLost`, `offline`, `reconnects`, `restoreFailures`,
  `recovered`, `permanentFailures`, `lastError`;
- `list()` continua mostrando só quem está de pé (compatível com o comportamento
  antigo); `list({ includeOffline: true })` mostra o caído para auditoria;
- `capacity()` conta só workers ativos, então uma vaga não fica presa;
- `autoRestore` (ligado no `index.js`, desligável com
  `MBOT_WORKER_AUTORESTORE=0`) recria o worker pelo `roster`, com backoff
  5 s → 10 s → 20 s … até 120 s, máximo de 5 tentativas, e depois marca
  `falha_permanente` em vez de repetir para sempre;
- `resetWorker(name)` reabilita manualmente uma falha permanente;
- `stopAll()` desliga o restore, para não ressuscitar worker durante o `!parar`.

Eventos emitidos: `workerLost`, `workerRestoring`, `workerRecreated`,
`workerRestoreFailed`, `workerPermanent`, `workerOnline`. O `index.js` grava
todos no event log estruturado.

### 2.2 `lib/fatal-errors.js` — `uncaughtException`/`unhandledRejection` reais

Antes: só existia `process.on('exit')` e o `bot.on('end')`.

Agora o `index.js` instala os dois handlers. A classificação é uma função pura:

| origem | decisão | código |
| --- | --- | --- |
| conexão (`ECONNRESET`, `socketClosed`, `server_shutdown`, …) | encerrar para o supervisor reconectar | 1 |
| erro de worker (`context.worker` ou mensagem de colônia) | isolar o worker (derruba a conexão dele; o roster recria) | — |
| `RangeError`/OOM/`AssertionError` | encerrar | 70 |
| exceção desconhecida | encerrar (estado possivelmente corrompido) | 70 |
| rejeição desconhecida | continuar e registrar | — |

Todo caso gera um registro `fatal_error` com `source`, `kind`, `action`,
`worker`, `code`, `message`, `stack` truncada e `time`.

### 2.3 `lib/supervisor-policy.js` + `iniciar-bot.js` — circuit breaker

Antes: 4 quedas em 1 s viravam 4 reinícios e o contador nunca zerava.

Agora:

- `fastFailSeconds` = 5 s, `maxFastFailures` = 4 (configuráveis por env);
- ao abrir o circuit breaker, o supervisor **espera o servidor voltar**
  (`waitForServer`, probe TCP, 30 s de intervalo) em vez de continuar subindo
  processo;
- estado persistido em `.data/supervisor-state.json` (`fastFailures`, `waiting`,
  `waitingSince`, último exit), então um restart do supervisor não perde a
  decisão;
- `maxWaitMs` opcional; se expirar, sai com código **75** (`EX_TEMPFAIL`) para o
  systemd/operador entender que foi o servidor, não o bot;
- processo que fica > 5 s (e o timer de estabilidade de 60 s) zera a contagem.

### 2.4 `core/PathFailureLedger.js` — `PATH_FAILED` vira decisão

Antes: `lib/gather.js` já tinha TTL por posição (10 min) e `MAX_FAILURES = 6`,
mas o trajeto até o estoque (`StorageManager.goNear`) podia repetir o timeout de
30 s..6 min para sempre; era a origem dos 222 `demorei demais`.

Agora o registro (com relógio injetável, TTL e limite de tentativas) decide:

- `try_target` → tentar;
- `switch_target` → trocar de alvo (quando há candidato alternativo);
- `mark_unreachable` → marcar inalcançável por um TTL;
- `give_up` → desistir da tarefa com motivo registrado.

Integração:

- `StorageManager.goNear`: 3 falhas → bloqueia o trajeto por 5 min e lança
  `STORAGE_UNREACHABLE` imediatamente, sem gastar outro timeout; sucesso limpa;
- `WorkerController.gatherBlocks`: se a tarefa `PATH_FAILED` repetir, retorna
  `{ ok:false, code:'PATH_FAILED', decision:{ decision:'give_up', reason, attempts } }`
  sem minar de novo; sucesso limpa;
- `snapshot()`/`restore()` persistem o registro em `savedState.pathFailures`,
  então um restart do processo não recomeça do zero.

### 2.5 `core/RequestQueue.js` — arbitragem única

Antes: só `!ordem` enfileirava; `!construir`, `!capturar`, `!explorar` etc.
chamavam o orchestrator direto e podiam interromper a tarefa de outro worker.

Agora `enqueue` aceita um papel ou uma lista de papéis (`['construtor',
'fazendeiro']`), o `dispatch` casa qualquer um deles, e os comandos
`!construir` (casa/fazenda/mina/curral), `!capturar`, `!reproduzir`, `!manejo`,
`!produto`, `!tosquiar`, `!explorar` e `!ordem` passam pela mesma fila
persistida. O `tick()` do `ColonyOrchestrator` continua chamando `dispatch()` a
cada 5 s, então a fila também anda sem comando.

`!enviar <bot> <local>` resolve o bot pelo roster (`botManager.get`) e usa o
papel dele como chave da fila, então o destino de um worker específico continua
sendo um pedido arbitrado. `!todos voltar` cancela o controller de cada worker
antes de enfileirar `{ type: 'voltar' }`, porque o `dispatch` só escolhe workers
ocios. Os dois caminhos são cobertos por teste unitário da fila, não por jogo
real (ver "não provado").

### 2.6 `index.js` — observabilidade e autonomia opt-in

- painel expõe `workerMetrics`, `pathFailures.summary()` e `queue.stats()`;
- `persistState()` grava `pathFailures` junto do resto do estado;
- eventos de worker e `fatal_error` vão para `.data/colony-events.jsonl`.
- Autonomia dos workers ociosos: `ColonyOrchestrator` mantém `auto` desligado no
  construtor. O caminho que liga é `!colonia auto` ou `savedState.auto`/`MBOT_COLONY_AUTOSTART=1`,
  aplicado em `bot.on('spawn')` **depois** de base, estoque e `demandPlanner` serem
  restaurados. Medido em teste: com `auto` ligado antes dessa carga, o `tick()` não passa
  em `autoReadiness()` e o `DemandPlanner.buildPlan` devolve despejo do inventário do
  jogador — o bot esvaziaria a mochila de quem joga antes de qualquer comando.
  Cobertura automática de ociosos é opt-in; quando a fila tem pedidos, ela manda.
- `!enviar` e `!todos voltar` passam pela mesma arbitragem (`enqueueTask`). `!enviar`
  resolve o worker pelo roster (`botManager.get`) e enfileira com o papel dele, porque a
  fila casa por papel, não por nome; `!todos voltar` cancela o controller antes de
  enfileirar, já que `dispatch` só escolhe workers ociosos.

## 3. Provado por teste simulado

Novos arquivos (46 testes), no padrão de `test/auto-reliability.test.js` etc.:

| arquivo | cobre |
| --- | --- |
| `test/fatal-errors.test.js` | classificação conexão/worker/fatal, handler instalado, log + decisão |
| `test/supervisor-policy.test.js` | 4 quedas rápidas abrem o breaker, persistência, probe, timeout, code 0 |
| `test/path-failure-ledger.test.js` | TTL, tentativas, troca de alvo, `give_up`, snapshot/restore, prune |
| `test/worker-restart.test.js` | queda vira estado/métrica, capacity, recriação pelo roster, falha permanente, `remove`, `resetWorker` |
| `test/storage-path-failure.test.js` | `goNear` conta 3 falhas, bloqueia o 4º trajeto, sucesso limpa, snapshot/restore |
| `test/request-queue-roles.test.js` | lista de papéis escolhe o elegível, restore aceita formato antigo/novo, entrada inválida não persiste |
| `test/fault-injection.test.js` | `runTask` deposita mesmo após exceção, cancelamento não deposita, falha de depósito não repete a tarefa, tarefa sem carga não chama `follow` |
| `test/fatal-handlers.test.js` | `index.js` delega os handlers, classificação determinística, worker isolado, `index.js` sem servidor sai 1 |
| `test/supervisor-e2e.test.js` | 4 quedas em 1 s → 3 reinícios + espera, probe reabre, `onStable` zera |
| `test/resume-after-crash.test.js` | estado sobrevive a restart, JSON inválido bloqueia save, `resume-task` por tipo/idade/tentativa, snapshot do `PathFailureLedger` |

### 3.1 Linha de base antes/depois

| verificação | antes | depois |
| --- | --- | --- |
| `npm test` | **951/951** | **997/997** (951 + 46) |
| `npm run check` | 90 arquivos (spec antiga) | **107 arquivos**, `Syntax OK` |
| `npm run plugin:probe` | 6/6 | **6/6** (pvp, custompvp, tool, collectblock, hawkeye, autoeat) |
| `node scripts/player-loop-gauntlet-v2.js` | 60 cenários, success_rate=1 | **60 cenários, success_rate=1**, 0 violações, 0 loops, 0 escolhas inválidas, 0 chamadas de modelo |
| `node scripts/decision-gauntlet.js` | 12 fixtures | **12 fixtures**, accuracy=1, invalid_rate=0, fallback_rate=0 |
| `python3 -m unittest discover -s test -p 'test_*sidecar.py'` | 13/13 | **13/13** |

O baseline real deste checkout era 951, não 764 (o repositório cresceu depois do
briefing). Nenhum teste regrediu; as 46 provas novas somam 997. Os 6 arquivos do
delta + os 4 arquivos de injeção de falha cobrem, entre outros: exceção fatal
(classificação conexão/worker/fatal), política do supervisor sob quedas repetidas,
`PathFailureLedger` com TTL/tentativas/`give_up`/snapshot, recriação de worker pelo
roster com backoff, `goNear` bloqueando o 4º trajeto, `runTask` depositando mesmo
após exceção, e estado sobrevivo a restart.

## 4. Observado no jogo

**Não foi possível.** Esta máquina não alcança o servidor:

```text
$ timeout 4 bash -c '</dev/tcp/192.168.0.74/25567'
bash: connect: Não há rota para o host
$ ping -c1 -W2 192.168.0.74
1 packets transmitted, 0 received, 100% packet loss
```

Portanto **não há** leitura física de baú, HP, fome ou delta de inventário nesta
rodada, e **não** há PATH_FAILED por hora medido no jogo. O `spawn.json` e o
`stock-baseline.json` anteriores continuam sendo a última evidência física
registrada (main HP 19/20, fome 6/20, `workers: []`), mas não foram reproduzidos
nem estendidos agora.

Também não foi feito: matar o processo no meio de um `bot.dig` real, reiniciar o
servidor com worker dentro da mina, chunk descarregando, baú cheio de verdade,
kick de todos os workers reais. Os testes simulam esses modos de falha; não os
observam no protocolo.

## 5. O que ainda não está provado

1. Comportamento no jogo: nenhum dos modos de falha foi observado no servidor
   `192.168.0.74:25567` nesta rodada.
2. `PATH_FAILED` por hora antes/depois: sem sessão real, não há número novo.
3. Número de intervenções humanas necessárias: não medido.
4. Leitura física antes/depois de baú/HP/fome/inventário: não medida.
5. `!enviar` e `!todos voltar` passam pela fila (`enqueueTask`), mas o caminho
   fila → worker → posição só foi provado em teste unitário; **não** foi observado
   no jogo. `!enviar` exige que o worker exista no roster; `!todos voltar` cancela
   o controller antes de enfileirar.
6. `ColonyOrchestrator` automático continua dependendo de `!colonia auto` (ou
   `savedState.auto`/`MBOT_COLONY_AUTOSTART`); **não** foi ligado por padrão.
   Motivo: o `tick()` só para em `autoReadiness()` (base+estoque+planejador) e, sem
   isso, `DemandPlanner.buildPlan` devolve uma tarefa de despejo de inventário para o
   jogador — ligar no construtor faria o bot esvaziar o inventário de quem está
   jogando antes de qualquer comando. A mudança de `savedState.auto` continua no
   `bot.on('spawn')` (index.js:1322), depois que base/estoque são restaurados.
7. O `PATH_FAILED` persistido sobrevive a restart do processo, mas não foi
   testado contra um restart real do `index.js` com estado em disco (só
   `snapshot`/`restore` unitário).
8. `uncaughtException` real dentro do `index.js` não foi injetado em runtime;
   a classificação e o handler foram provados isoladamente.

## 6. Runbook curto

### Servidor caiu

1. `node scripts/analyze-faults.js` para ver a última sessão.
2. `cat .data/supervisor-state.json`: se `waiting=true`, o supervisor está
   esperando o TCP voltar — não subir outro `index.js` manual.
3. Abra o mundo/LAN ou suba o servidor; o supervisor volta sozinho.
4. Se `MBOT_SERVER_WAIT_MAX_MS` expirar, o processo sai com **75**: o servidor
   é o problema, não o bot.

### Worker não volta

1. `!bots` / painel: `status=desconectado`, `failures`, `lastError`.
2. `workerMetrics.restorePending` e `permanent` mostram se o roster está
   tentando ou desistiu.
3. Se `permanent=true`, `botManager.resetWorker(nome)` (ou `!bot criar` após
   remover) reabilita; 5 falhas seguidas é o limite.
4. Nunca copiar/renomear worker à mão: o `roster` é a fonte da escala.

### Baú encheu

1. O log traz `baús cheios`; o `index.js` tenta criar outro baú (8 tábuas).
2. Se faltar madeira, leve troncos ao estoque ou libere espaço; não force
   depósito.
3. `pathFailures.blocked > 0` significa trajeto de estoque bloqueado por TTL:
   espere o TTL (5 min) ou aproxime o bot da base.

### PATH_FAILED repetido

1. `decision=mark_unreachable` no resultado da tarefa: o alvo está com TTL.
2. `decision=switch_target`: havia candidato alternativo; o coletor deve trocar.
3. `decision=give_up`: a tarefa desistiu com motivo; não repetir o mesmo comando
   antes do TTL.

## 7. Critérios de aceite numéricos

Considero aprovado quando, com o servidor real acessível:

1. `npm test` ≥ **981/981**, `npm run check` **107/107**, probe **6/6**,
   gauntlet **60/60** com `success_rate=1`, decision gauntlet `invalid_rate=0`,
   sidecar **13/13**.
2. Sessão real ≥ 1 h em `192.168.0.74:25567` com estado isolado
   (`.data/live-mission-state.json`), sem reiniciar o Minecraft.
3. `PATH_FAILED` por hora ≤ **10% da linha de base** (linha de base: 347 em
   33.651 linhas; a sessão longa de 10.907 s teve 0 `PATH_FAILED`, mas 40
   `demorei demais`).
4. `demorei demais para chegar ao estoque` por hora ≤ **20% da linha de base**
   (222 no total).
5. Nenhuma sequência de ≥ 4 quedas em < 5 s sem o supervisor entrar em
   `waiting_server` e persistir o estado.
6. Todo worker morto reaparece como `desconectado` + métrica e é recriado pelo
   roster em ≤ 5 tentativas; depois `falha_permanente`, sem loop.
7. Nenhuma tarefa `PATH_FAILED` repete o mesmo trajeto após
   `decision=give_up`; o TTL expira e a tarefa volta a ser tentável.
8. Nenhuma entrega contada como sucesso sem evidência física: `gathered` só sobe
   com `itemConfirmed`, e `coletar_blocos` só vira `concluido` após depósito
   confirmado (`revisao` quando `deposited={}`).
9. Zero intervenções manuais para: queda de servidor, morte de worker, baú
   cheio, caminho impossível.
10. Nenhum teste regrediu, nenhum commit/merge/push foi feito, modelos continuam
    shadow.

## 8. Reprodução

```bash
node scripts/analyze-faults.js                 # linha do tempo + contagens
node scripts/run-project.js test               # 978/978
node scripts/run-project.js check              # 107 arquivos
node scripts/run-project.js probe              # 6/6
node scripts/player-loop-gauntlet-v2.js        # 60/60, success_rate=1
node scripts/decision-gauntlet.js              # 12 fixtures
python3 -m unittest discover -s test -p 'test_*sidecar.py'   # 13/13
```

Para a sessão real (quando o host estiver acessível), usar estado isolado e não
tocar no `.env`:

```bash
MBOT_DASHBOARD=1 COLONY_STATE_FILE=.data/live-mission-state.json \
  node iniciar-bot.js --supervise
```