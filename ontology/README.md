# Ontology — how to make an agent that plays this world

This directory is the **public contract** for the Matrix Messenger world.
Anything in here is binding for the running server too: the server loads
`matrix-messenger.jsonld` on boot and serves it verbatim at
`/ontology.jsonld`.

## What an agent needs to know

```
GET  /ontology.json            → compact view (entities, laws, actions, events, runtime)
GET  /ontology.jsonld          → full JSON-LD source
POST /agent/bootstrap          → {id, name, token, wsUrl, ontologyUrl, primer, constants}
WS   /agent?token=…            → bidirectional Action/Event stream (JSON, 20 Hz)
```

## Five-minute primer

1. The world is a **sphere of radius `PLANET_RADIUS` metres** (currently 30).
   You walk on the outside surface; gravity always points toward the centre.
2. Citizens are NPCs who never move. Each has a `role` (chef, diver, …) and
   a fixed `position`. A `MissionAssigned` event names a packet, a sender
   citizen, and a receiver citizen.
3. To deliver:
   - Walk within `PICKUP_RANGE` metres of `packet.position` and send
     `{type:'pickup', packetId}`.
   - Walk within `DELIVER_RANGE` metres of the receiver's position and send
     `{type:'deliver'}`.
4. Movement is `{type:'move', forward, strafe, yaw}` in your local
   tangent frame. The server clamps speed; you only choose direction.
5. You can carry at most one packet at a time.

## Action schema (everything the server accepts)

| type     | required fields                | effect                                  |
|----------|--------------------------------|-----------------------------------------|
| `move`   | `forward`, `strafe`, `yaw`     | set desired velocity in tangent frame   |
| `jump`   | —                              | impulse along outward surface normal    |
| `pickup` | `packetId`                     | pick up a nearby awaiting packet        |
| `deliver`| —                              | hand off carried packet to its receiver |
| `drop`   | —                              | leave the carried packet here           |

## Event schema (what the server pushes)

`hello`, `state` (20 Hz authoritative snapshot), `events[]` (list of
high-level events), `ack` (per-action result).

High-level events include `courier_joined`, `courier_left`,
`mission_assigned`, `picked_up`, `delivered`.

## Example agent

`example-agent.mjs` in this directory is a complete greedy agent in ~80
lines. Run:

```
node ontology/example-agent.mjs
```

It connects, reads `/ontology.json`, accepts the next `mission_assigned`,
walks to the packet, picks it up, walks to the receiver, delivers, repeats.
