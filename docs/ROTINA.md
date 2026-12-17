# Rotina diária do bot principal

Implementada em `lib/routine.js` (política pura) e integrada em `index.js`
(execução). Ativada somente por `!rotina`; desligada por `!rotina off`,
`!ficar`, `!seguir`, `!cancelar` ou `!autonomo`.

## Por que uma política pura

A decisão não depende de `bot`, rede ou timers. `decideRoutine(ctx)` recebe
fatos observáveis e devolve uma ação. Isso permite testar a rotina sem servidor
Minecraft (`test/routine.test.js`) e deixa a execução reaproveitar funções que já
existiam: `eatNow`, `autonomyStep`, `spendNight`, `storage.depositCargo`,
`craft.smeltItem`, `craft.craftItem`, `food.goTo`.

## Fases (relógio do jogo)

| Faixa (`timeOfDay`) | Fase | Ação esperada |
|---|---|---|
| `23460–24000` e `0–1500` | amanhecer | comer, retomar trabalho |
| `1500–6000` | manhã | trabalho (progressão) |
| `6000–11000` | tarde | trabalho; retorno se estiver longe |
| `11000–12542` | anoitecer | voltar, guardar, cozinhar, tochas |
| `12542–23460` | noite | dormir ou abrigar |

`0` corresponde a 6h no Minecraft, então o pico do dia (`6000`) é meio-dia.

## Prioridades

1. Pausa entre ações, mastigação ou ameaça próxima → esperar (o reflexo de
   combate/fuga roda fora da rotina).
2. Noite → cama se houver; senão abrigo.
3. Anoitecer → base se estiver longe; depois guardar carga, cozinhar, fazer
   tochas.
4. Dia → comer se fome ≤ 16; voltar se a mochila tiver ≤ 3 slots livres ou se
   for tarde e estiver a mais de 64 blocos; senão executar a próxima meta da
   autonomia; sem meta e longe da base, voltar para casa; perto, rondar.

## Comportamento humano

- Pausas aleatórias por ação (1,2–3,2 s no trabalho; 4–9 s à toa) via
  `humanPauseMs`, com `random` injetável nos testes.
- Olhar ao redor ocasional (`bot.look`) quando está à toa.
- Falas curtas só em transições (amanhecer/anoitecer); a noite já é narrada por
  `lib/night.js`.
- Caminhada normal pelo pathfinder; sem teleporte.

## Limitações conhecidas

- O estado da rotina é em memória; reiniciar o bot volta para `!seguir`.
- Sem base, não há retorno ao anoitecer; sem baú, não há depósito.
- A rotina usa as metas de `lib/autonomy.js` para o trabalho. Atividades que não
  são metas (agricultura, construção de projetos) continuam nos comandos
  próprios.
- O trabalho é interrompido por comandos explícitos do dono; a rotina volta
  depois que a tarefa termina.
- A carga só é guardada ao voltar para a base ou no anoitecer. Isso é
  intencional: depositar depois de cada tarefa fazia a autonomia fabricar uma
  fornalha, depositá-la e fabricar outra em ciclo.
- Subir do subsolo: o retorno e o trajeto até o baú sobem em trechos antes de
  planejar a rota longa.
- Base inalcançável tem recuo de 90 s. Baú cheio/sem espaço tem recuo de 5 min;
  nesse intervalo a rotina não tenta voltar nem começa coleta que não caberia.
