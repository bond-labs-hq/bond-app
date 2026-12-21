---
id: "2026-12-21-la-entrada-p2-del-supervisor-reusa-el-patron-legacy-adaptado-el-badge-de-pendientes-lo-mantiene-bond-supervisor-en-shared-con-en-fallo-de-red-y-el-alta-de-tickets-manda-supervisable-siempre-explicito"
title: "La entrada P2 del supervisor reusa el patrón legacy adaptado: el badge de pendientes lo mantiene bond-supervisor en shared (con «?» en fallo de red) y el alta de tickets manda supervisable siempre explícito"
status: "accepted"
date: "2026-12-21"
decided_by: "agent:pi/kevin"
accepted_by: "user"
accepted_via: "conversación pi 2026-12-21: «todo, la 1, la 2, la 3»"
supersedes: ""
superseded_by: ""
links:
  - "plan: docs/plans/2026-12-18-port-supervisor-bond-app-org.md"
  - "branch: plan/port-supervisor-bond-app-org-p2"
  - "head: 343cd77"
---


## Context

P2 del plan 2026-12-18-port-supervisor-bond-app-org: el botón «Supervisor» en bond-titlebar y el check «Supervisable» en el form de alta de bond-board, portados de la línea legacy (87fb547, 2e8ec86) pero adaptados a los mods del org con i18n es/en. P1 (bond-supervisor) ya está en main y mantiene el contador de propuestas en shared.

## Decision

El botón «Supervisor» de bond-titlebar abre bond-supervisor con { view: "panel", auto: true } y lleva su propia copia de supervisor.svg (los mods no comparten carpeta; mismo patrón que los shared files de brand.js). El badge de pendientes lee shared "bond.supervisor_pending" —bond-supervisor lo mantiene al leer GET /supervisor/actions— y trata el valor "?" (que ese mod pone en fallo de red) como desconocido: el badge muestra «?», nunca conserva un número rancio. El check «Supervisable» del alta va marcado por defecto y validateNewTicket lo envía siempre explícito en el body (body.supervisable = f.supervisable !== false, el patrón de docker), también en tickets «Sin contenedor» y de kind PR. Todos los textos por defaults/i18n/{es,en}/bond-{titlebar,board}.json; tests en tests/mods/supervisor-entry.test.ts.

## Rejected alternatives

Que bond-titlebar consulte GET /supervisor/actions por su cuenta para el badge: rechazado — bond-supervisor ya sondea cada 5 s y escribe el contador (con «?» en fallo); duplicar la llamada reintroduciría el número rancio que el contrato ya resuelve. Condenar supervisable con !onHost como docker: rechazado — el supervisor también vela los runs en el equipo (contrato: Ticket.supervisable default true; el legacy lo manda sin condicionar).
