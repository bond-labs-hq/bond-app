---
id: "2026-12-21-el-port-p3-del-supervisor-conversa-desde-la-consola-central-el-lateral-alternante-agentes-supervisor-stack-agents-body-y-senales-shared-de-apertura-y-ir-al-ticket-sin-dialogo-modal-ni-api-directa"
title: "El port P3 del supervisor conversa desde la consola central: el lateral alternante Agentes/Supervisor (stack agents-body) y señales shared de apertura y «Ir al ticket», sin diálogo modal ni API directa"
status: "accepted"
date: "2026-12-21"
decided_by: "agent:pi/kevin"
accepted_by: "user"
accepted_via: "conversación pi 2026-12-21: «todo, la 1, la 2, la 3»"
supersedes: ""
superseded_by: ""
links:
  - "plan: docs/plans/2026-12-18-port-supervisor-bond-app-org.md (fase P3)"
  - "plan: docs/plans/2026-12-18-supervisor-de-la-factoria.md"
  - "commit: 3382360 (legacy consola central, referencia)"
  - "commit: 78fecd7 (legacy lateral decisiones/estado, referencia)"
  - "commit: bea6bd0 (legacy espera por run en el lateral, referencia)"
  - "commit: d47eb8a (legacy delegados Dockerless, referencia)"
  - "branch: plan/port-supervisor-bond-app-org-p3"
  - "head: 75bd1d6"
---


## Context

El plan 2026-12-18-port-supervisor-bond-app-org (fase P3) pide adaptar al org el patrón legacy de la consola central del supervisor (bond-app 3382360, 78fecd7, bea6bd0, d47eb8a), definido por el rediseño 2026-12-18-supervisor-de-la-factoria. El supervisor portado en P1/P2 vivía en un diálogo modal y su terminal se abría con terminal.show/peek; el layout del org ya tenía un bloque lateral «agents» con bond-agents.

## Decision

La conversación con el supervisor ocurre desde la consola central: el bloque «agents» del layout bond pasa a ser una columna con el stack «agents-body» que alterna «agents-panel» (bond-agents) y «supervisor-panel» (bond-supervisor con props { view: "sidebar" }), empezando en Agentes. El botón «Supervisor» de la barra ya no abre un modal: captura la disposición previa (shared bond.supervisor.return, para «← Volver»), lleva el lateral al supervisor, revela la consola y pide la apertura con la señal shared bond.supervisor.open (un timestamp por pulsación, atendida una sola vez por valor por bond-supervisor). La sesión viva se reutiliza; sin panel se coloca con terminal.keep { place: "tab" } (nunca terminal.show ni terminal.peek, que sustituían o tapaban el panel del ticket). Las propuestas pendenten muestran su ticket y un botón «Ir al ticket» que navega con la señal shared bond.supervisor.goto, atendida una sola vez por valor por bond-board (sin llamadas a la API: solo navegación). El estado de la factoría y la espera de cada run (attention del orquestador: motivo y siguiente paso) se reflejan en el lateral en secciones plegadas, solo lectura.

## Rejected alternatives

Diálogo modal (lo que ya traía P2): rechazado por el rediseño — la conversación debe ocurrir en la consola central, no encima de ella. terminal.show/peek para colocar la terminal: rechazado porque sustituye el panel del ticket o tapa la pestaña actual. bond-supervisor llamando a la API del board para abrir un ticket: rechazado — la navegación del tablero (selección de card, espacio, consola) es de responsabilidad de bond-board; la señal shared la delega sin duplicar lógica.

## Consequences

El layout bond.json cambia de forma (columna + stack): tests de layout actualizados. bond-supervisor gana la vista «sidebar» y el ciclo de señales open/goto/return; bond-titlebar captura captureReturnState; bond-board atiende goto. Los delegados Dockerless siguen abriéndose en el espacio del ticket vía bond-agents (reconcileLocalRun), sin cambios ahí.
