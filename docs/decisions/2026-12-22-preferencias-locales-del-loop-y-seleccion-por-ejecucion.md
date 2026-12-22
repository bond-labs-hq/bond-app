---
id: "2026-12-22-preferencias-locales-del-loop-y-seleccion-por-ejecucion"
title: "Preferencias locales del loop y selección por ejecución"
status: "proposed"
date: "2026-12-22"
decided_by: "agent:codex"
accepted_by: ""
accepted_via: ""
supersedes: ""
superseded_by: ""
links:
  - "plan: 2026-12-22-loop-supervisado"
  - "branch: feat/ticket-map"
  - "head: 46dc0c9"
---


## Context

Cada instalación dispone de agentes y modelos diferentes. Gru ya está ejecutándose al abrir el diálogo del loop.

## Decision

Elegir a Gru al crear el ticket. Ofrecer equipo local en Ajustes y cambios puntuales para desarrollo y revisión al iniciar el loop. Mostrar las evidencias de las fases en Agentes y en el detalle del mapa.

## Rejected alternatives

Preseleccionar modelos concretos haría que una instalación sin esos proveedores fallara. Cambiar a Gru durante una ejecución descartaría su contexto.
