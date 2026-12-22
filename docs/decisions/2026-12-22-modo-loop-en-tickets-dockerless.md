---
id: "2026-12-22-modo-loop-en-tickets-dockerless"
title: "Modo loop en tickets Dockerless"
status: "accepted"
date: "2026-12-22"
decided_by: "user"
accepted_by: "hagamos que el loop este disponible para dockerless tambien"
accepted_via: "user"
supersedes: ""
superseded_by: ""
links:
  - "branch: feat/ticket-map"
  - "head: 46dc0c9"
---


## Context

El alta dejaba fuera las carpetas existentes y los clones locales. El panel de Agentes ya permite elegir el plan y controlar las vueltas.

## Decision

Ofrecer el modo loop también en tickets Dockerless.

## Rejected alternatives

Mantener el requisito de hub con contenedor impedía ejecutar estos planes en el equipo local.
