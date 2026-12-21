---
id: "2026-12-18-el-port-p1-del-supervisor-a-bond-app-se-toma-del-estado-nucleo-legacy-2e8ec86-no-de-la-punta-lateral-consola-central-y-terminal-como-pestana-quedan-para-p3"
title: "El port P1 del supervisor a bond-app se toma del estado núcleo (legacy 2e8ec86), no de la punta: lateral, consola central y terminal-como-pestaña quedan para P3"
status: "accepted"
date: "2026-12-18"
decided_by: "agent:pi/kevin"
accepted_by: "user"
accepted_via: "conversación pi 2026-12-21: «todo, la 1, la 2, la 3»"
supersedes: ""
superseded_by: ""
links:
  - "plan: docs/plans/2026-12-18-port-supervisor-bond-app-org.md"
  - "branch: plan/port-supervisor-bond-app-org-p1"
  - "head: 7664b02"
---


## Context

El plan 2026-12-18-port-supervisor-bond-app-org divide el port en P1 (núcleo P0-P3 del plan 2026-12-15-ejecucion-supervisor), P2 (botón del titlebar y check supervisable) y P3 (rediseño supervisor-de-la-factoria). La línea legacy tiene dos estados distintos: el núcleo en 2e8ec86 y la punta (d8ffce0), que ya incluye el rediseño (sidebar, señal de apertura, terminal.keep como pestaña propia). Portar la punta metía en P1 código de fases futuras.

## Decision

P1 porta el estado núcleo (2e8ec86): vistas «panel» y «settings», cola de propuestas con aprobación/rechazo (409 dicho sin drama), destructivas marcadas SOLO por el flag `destructive` que envía el orquestador (la UI no duplica la lista de kinds), histórico, sección Factoría (GET /supervisor/status + resumen del digest + visor de informes GET /supervisor/reports) y ajustes (agente, modelo pi-only, on/off, YOLO con confirmación explícita, vigilia con intervalo 15-720 y tope 1-50). openSessionSteps conserva terminal.show/terminal.peek (el cambio a terminal.keep place:"tab" pertenece al rediseño, P3). El panel acepta { view: "panel", auto: true } para que el botón del titlebar (P2) abra la sesión; la señal de apertura lateral y «Volver al trabajo» no se portan hasta P3. Los shared files api.js/config.js/brand.js se copian byte a byte de los mods del org y todo texto de UI pasa por defaults/i18n/{es,en}/bond-supervisor.json (model.js con el patrón setTranslator de bond-board).

## Rejected alternatives

Portar la punta legacy d8ffce0 entera: rechazado porque arrastra el rediseño (sidebar, consola central, goto al ticket) que el plan reserva a P3 y mezclaría fases. Duplicar la lista de kinds destructivas en la UI (como hizo el núcleo en 2e8ec86 antes del rediseño): rechazado porque el orquestador ya envía el flag destructive en cada acción y la lista duplicada podría desincronizarse (era la corrección del propio legacy).
