---
title: "Hollow Knight — schema do conhecimento"
sources:
  - id: hk-curation
    resource: repo://knowledge/sources/hollow-knight-curation.md
---

# Hollow Knight — schema do conhecimento

O conhecimento de Hollow Knight nesta wiki é organizado em quatro tipos de página. Cada página é markdown com frontmatter YAML estruturado (`sources` obrigatório) + prosa em português com a evidência da fonte. Identificadores em inglês kebab-case (`crystal-peak`, `lumafly-lantern`, `mantis-lords-arena`).

## Tipos de página

| `type` | Campos obrigatórios | Papel |
|---|---|---|
| `area` | `id`, `name`, `order`, `unlocks`, `prerequisites` | Região do mapa; `prerequisites` lista ids de itens que bloqueiam a entrada (gates) |
| `level` | `id`, `name`, `area`, `kind`, `prerequisites`, `rewards`, `boss` | Arena ou desafio — nó de progressão (`main`/`side`); `exits` é opcional e, quando existe, só usa `normal` |
| `item` | `id`, `name`, `effect`, `unlocks`, `recommended-for` | Habilidade, chave ou item permanente; `recommended-for` lista contextos (boss/level/área) em que o item é recomendado no preparo |
| `boss` | `id`, `name`, `level`, `defeated-unlocks` | Chefe associado a um level; `defeated-unlocks` lista itens/áreas liberados |

## Shape canônico de uma `area`

```yaml
type: area
id: crystal-peak
name: Crystal Peak
order: 5
unlocks: []
prerequisites: [lumafly-lantern]
```

## Shape canônico de um `item`

```yaml
type: item
id: lumafly-lantern
name: Lumafly Lantern
effect: ilumina passagens escuras e permite operar o pedágio de Crystal Peak
unlocks: [crystal-peak]
recommended-for: [crystal-peak, crystal-guardian]
```

## Convenções

- Gates de área moram em `area.prerequisites` — não existe página `gate` separada nem tipo `switch-palace`.
- Todo `level` com boss tem `boss: true` e é referenciado por `boss.level`.
- **Provenance obrigatória**: toda página carrega `sources` apontando para a curadoria registrada em `knowledge/sources/hollow-knight-curation.md`.
- Prosa em pt-BR; nenhum campo fora do schema (página fora do schema é erro de validação, não conteúdo aceito).
