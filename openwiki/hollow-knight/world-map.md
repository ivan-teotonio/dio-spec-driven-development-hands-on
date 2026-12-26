---
title: "Hollow Knight — mundo curado e gating"
sources:
  - id: hk-curation
    resource: repo://knowledge/sources/hollow-knight-curation.md
---

# Hollow Knight — mundo curado e gating

Recorte curado de Hollow Knight para o Game Copilot: 5 áreas, 7 levels (5 arenas e 2 laterais opcionais), 5 bosses e 5 itens. Não é o jogo inteiro — DLC, charms, Dream Nail, múltiplos finais e áreas fora do recorte ficam para expansão futura.

## Fontes

- **Curadoria registrada**: [Hollow Knight — curadoria de áreas, bosses e itens](../../knowledge/sources/hollow-knight-curation.md)
- **Validação**: Hollow Knight Wiki — <https://hollowknight.wiki/> (páginas de Forgotten Crossroads, Greenpath, Fungal Wastes, City of Tears, Crystal Peak, False Knight, Hornet, Mantis Lords, Soul Master, Crystal Guardian, Mothwing Cloak, Mantis Claw, Lumafly Lantern, Desolate Dive e City Crest)

## Áreas e gating

| Ordem | Área | Pré-requisitos (itens) | Boss / level principal |
|---|---|---|---|
| 1 | Forgotten Crossroads | — | False Knight / `false-knight-arena` |
| 2 | Greenpath | — | Hornet / `hornet-arena` |
| 3 | Fungal Wastes | `mothwing-cloak` | Mantis Lords / `mantis-lords-arena` |
| 4 | City of Tears | `city-crest` | Soul Master / `soul-master-arena` |
| 5 | Crystal Peak | `lumafly-lantern` | Crystal Guardian / `crystal-guardian-arena` |

O **gate da demo** é entrar em `crystal-peak` sem `lumafly-lantern`: a área tem `prerequisites: [lumafly-lantern]` e a recomendação determinística aponta a página do item (`openwiki/hollow-knight/items/lumafly-lantern.md`).

## Conteúdo opcional

- `ancestral-mound` (level `kind: side` em Forgotten Crossroads)
- `lake-of-unn` (level `kind: side` em Greenpath)
- itens opcionais no recorte: `mantis-claw` e `desolate-dive`

## Itens e contextos de preparo

| Item | Efeito | Desbloqueia | `recommended-for` |
|---|---|---|---|
| Mothwing Cloak | dash rápido no chão e no ar | `fungal-wastes` | — |
| Mantis Claw | agarrar e saltar das paredes | `city-of-tears` | `fungal-wastes`, `mantis-lords` |
| Lumafly Lantern | ilumina áreas escuras; opera o pedágio de Crystal Peak | `crystal-peak` | `crystal-peak`, `crystal-guardian` |
| Desolate Dive | investida descendente que quebra pisos frágeis | — | — |
| City Crest | abre o portão de Fungal Wastes para City of Tears | `city-of-tears` | `city-of-tears` |

## Bosses e arenas

| Boss | Level | Área | Recompensa |
|---|---|---|---|
| False Knight | `false-knight-arena` | Forgotten Crossroads | City Crest |
| Hornet | `hornet-arena` | Greenpath | Mothwing Cloak |
| Mantis Lords | `mantis-lords-arena` | Fungal Wastes | — |
| Soul Master | `soul-master-arena` | City of Tears | Desolate Dive |
| Crystal Guardian | `crystal-guardian-arena` | Crystal Peak | — |
