# Critérios de aceite: bot 100% autônomo

O objetivo só é considerado cumprido quando o bot joga sem nenhum comando humano,
sem resultados inventados e sem regressões nos testes.

## Baseline

- `npm run check` e `npm test` verdes.
- Servidor real acessível, bot em survival, sem teleporte/cheats.
- Cérebro ligado por estado (`brain: true`) ou `MBOT_BRAIN=1`.
- Comandos de emergência `!parar`, `!ficar` e `!cerebro off` funcionam.

## Sobrevivência

- Come sozinho quando a fome cai.
- Busca comida quando não tem estoque.
- Luta/foge conforme ameaça e vida.
- Dorme com cama ou abriga sem cama.
- Volta a uma atividade útil após noite, combate, morte ou reconexão.

## Progressão

Sem itens doados, o bot produz:

- madeira/troncos;
- ferramentas de madeira e pedra;
- fornalha e tochas;
- carvão;
- ferro fundido e pelo menos uma peça de equipamento de ferro.

## Estoque e base

- Guarda excedente em baú confirmado.
- Retira material necessário.
- Amplia baú cheio quando há material; busca madeira quando necessário.
- Retorna à base ao anoitecer e com mochila cheia.
- Não destrói estruturas do jogador.

## Resgate e navegação

- Sai de água por `swimOut`.
- Sai de poço/caverna por escada manual.
- Não declara chegada sem posição real.
- Falha de caminho vira backoff, não loop infinito.

## Autonomia operacional

- Liga sozinho após spawn.
- Continua após reinício do processo e do servidor.
- Não cria processo/bot duplicado.
- Watchdog muda de atividade após inatividade.
- Falhas e backoff sobrevivem a reinícios.

## Evidência mínima

1. **30 min:** conexão, comida, primeira ferramenta e primeira noite.
2. **2 h:** progressão até ferro, estoque e três noites.
3. **Overnight:** reinício do processo e do servidor no meio, sem intervenção.

Aprovação: zero comandos humanos, zero crashes não recuperados, progressão real,
depósito confirmado, sono/abrigo em todas as noites e testes verdes.
