# Cérebro do bot principal

O cérebro é a camada central de decisão do bot principal. Ele não substitui os
reflexos físicos nem as capacidades existentes; apenas escolhe **o que fazer
agora** e delega a execução.

```text
segurança/reflexos
      ↓
percepção (vida, fome, água, teto, ameaça, inventário, base, estoque)
      ↓
cérebro (lib/brain.js)
      ↓
rotina / autonomia / sono / estoque / resgate / social
      ↓
executor existente (runTask, pathfinder, climb, craft, storage)
      ↓
verificação + memória de falhas/backoff
```

## Comandos

```text
!cerebro          # liga o cérebro
!cerebro status   # decisão atual, falhas e ações concluídas
!cerebro off      # desliga e volta a seguir o dono
```

`!rotina`, `!autonomo`, `!ficar`, `!seguir` e `!cancelar` desligam o cérebro.
Os três modos são mutuamente exclusivos para não disputar o pathfinder.

O estado é persistido em `brain` no arquivo de colônia. `MBOT_BRAIN=1` força
autostart mesmo em um estado novo. Portanto, depois de ligado uma vez, o cérebro
continua ligado após reinícios do supervisor.

- `MBOT_BRAIN=1` força autostart mesmo em um estado novo.
- Falhas, backoff, histórico e progresso também são persistidos em `brainState`.
- `SensorCache` evita recalcular percepção cara a cada tick.
- Watchdog muda de atividade após 2 minutos sem progresso.

O painel (`/api/snapshot`) inclui `brain.current`, `brain.failures`,
`brain.blockedUntil` e `brain.completed` enquanto ele está ligado.

## Rede de neurônios determinística

A seleção não é mais uma simples lista fixa. `lib/brain-network.js` monta uma
rede pequena e auditável:

```text
sensores (fome, vida, água, teto, noite, carga, estoque, dono, metas...)
   ↓ pesos fixos
drives (preservação, nutrição, descanso, organização, progresso, social...)
   ↓ pesos + inibições
ações (comer, resgatar, dormir, guardar, trabalhar, seguir, explorar...)
   ↓ contexto
ramos (inventário/forragear, cama/abrigo, andar/subir, meta:ferro...)
```

- ```mermaid
flowchart LR
  S[Sensores] --> D1[Preservação]
  S --> D2[Nutrição]
  S --> D3[Descanso]
  S --> D4[Organização]
  S --> D5[Progressão]
  S --> D6[Social]
  D1 --> A[Ações pontuadas]
  D2 --> A
  D3 --> A
  D4 --> A
  D5 --> A
  D6 --> A
  A --> R1[Resgate: água / caverna]
  A --> R2[Sobrevivência: inventário / forragear]
  A --> R3[Noite: cama / abrigo]
  A --> R4[Logística: andar / subir / guardar]
  A --> R5[Progresso: meta:ferro / meta:carvão]
  A --> R6[Social: seguir / explorar]
```

Cada sinal é normalizado entre 0 e 1.
- Vários drives podem ficar ativos ao mesmo tempo.
- A ação vencedora é a de maior score; empate tem ordem fixa.
- Conexões inibitórias reduzem trabalho/social quando há perigo, noite, água ou
  mochila cheia.
- Histerese dá um bônus pequeno à ação anterior para evitar oscilação.
- A decisão expõe `scores`, `drives`, `activeDrives`, `branch`, `path` e
  `confidence` no painel.
- O tempo de pausa usa um PRNG semeado pelo estado: a mesma entrada produz a
  mesma pausa. Não há `Math.random` na seleção.

Os gates de segurança (morte, lava/fogo, ameça imediata) e o resgate de água
continuam acima da rede, porque segurança não deve perder por peso.

## Prioridades

| Prioridade | Camada | Exemplos |
|---|---|---|
| 0–2 | segurança | morte, lava/fogo, ameaça próxima (cede ao reflexo) |
| 10–12 | resgate | água, subsolo sem meta, mochila cheia longe da superfície |
| 20–22 | sobrevivência | comer, buscar comida, vida baixa |
| 30–31 | noite | dormir ou abrigar |
| 40–41 | logística | voltar ao estoque, depositar |
| 50 | rotina | agenda diária (`lib/routine.js`) |
| 60 | autonomia | próxima meta de progressão (`lib/autonomy.js`) |
| 70 | social | seguir o dono quando não há meta |
| 80 | idle | rondar/explorar por perto |

## Resgate

Quando o pathfinder não encontra rota, `lib/climb.js` tenta uma escada manual:

1. escolhe uma direção sem lava, água como apoio, bedrock ou blocos que caem;
2. limpa cabeça e teto (inclusive o teto baixo sobre o próprio bot);
3. usa pedra/madeira do inventário para criar apoio em água/ar;
4. se não há parede adjacente, sobe um bloco no próprio poço;
5. confirma que a altura aumentou antes de continuar;
6. desiste com backoff em vez de repetir sem parar.

Ajustes observados no resgate real:

- `thinkTimeout` do pathfinder limitado a 1500 ms durante subidas: o A* podia
  bloquear o event loop por 30 s mesmo com timeout de 5 s.
- Tentativas mais curtas e fallback manual em 5 s, não 90 s.
- `margin: 1` no resgate: qualquer diferença positiva aciona a subida, inclusive
  quando o bot está a poucos blocos da superfície.
- Em água, `swimOut` cava acima e nada na direção da base para sair da coluna
  d’água, não apenas pular no lugar.
- Ameaça que inibe novas ações usa raio de 16 blocos, para o cérebro não
  recomeçar o resgate enquanto o reflexo de combate está agindo.

A chegada ao destino também é confirmada por posição real. Isso corrige o caso
em que `mineflayer-pathfinder` resolvia `goto` com caminho vazio e o bot tentava
abrir um baú a dezenas de blocos.

## Backoff e interrupções

- `Brain.failed(action)` registra falhas e aplica recuo crescente.
- `Brain.succeeded(action)` limpa o bloqueio.
- Resgate: 90 s; depósito: 5 min; trabalho: 30 s (multiplicado até 3x).
- Combate, dono, morte e cancelamento continuam vindo dos mecanismos já
  existentes; o cérebro não inicia ações físicas enquanto há ameaça.

## Limitações atuais

- Determinístico; não usa LLM nem modelo remoto.
- Não há modo `shadow` ainda.
- A percepção profunda (`whereAmI`) não é usada a cada tick; o snapshot atual é
  leve o suficiente para o laço de 500 ms.
- Rotina e autonomia continuam sendo as fontes de tarefas; o cérebro é o
  árbitro, não um segundo planejador de receitas.
- RequestQueue continua sendo exclusiva dos workers.

## Testes

- `test/brain.test.js`: precedência, resgate, sobrevivência, noite, logística,
  rotina e backoff.
- `test/brain-network.test.js`: normalização, drives simultâneos, inibições,
  histerese, ramos e determinismo.
- `test/brain-wiring.test.js`: comando, painel, exclusividade entre modos e uso
  do resgate real.
- `test/climb.test.js`: escada manual, água, teto baixo, poço sem parede, lava,
  bedrock, cancelamento e fallback do pathfinder.
