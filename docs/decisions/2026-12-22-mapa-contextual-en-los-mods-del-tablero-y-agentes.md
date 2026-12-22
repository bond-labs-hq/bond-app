---
id: "2026-12-22-mapa-contextual-en-los-mods-del-tablero-y-agentes"
title: "Mapa contextual en los mods del tablero y agentes"
status: "proposed"
date: "2026-12-22"
decided_by: "user"
accepted_by: ""
accepted_via: ""
supersedes: ""
superseded_by: ""
links:
  - "branch: feat/ticket-map"
  - "head: 46dc0c9"
---


## Context

El layout ya reserva una barra lateral para el equipo del ticket. El tablero conserva el estado de navegación y filtros.

## Decision

Dibujar el grafo en el mod del tablero y reutilizar el panel de agentes para el detalle, con enlaces de navegación por identificador estable.

## Rejected alternatives

Una ventana web externa perdería el contexto de la consola y de los filtros.
