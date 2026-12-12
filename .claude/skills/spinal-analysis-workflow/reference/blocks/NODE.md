<!-- Generated from the module by scripts/build-skill-reference.cjs (npm run build). Do not edit. -->
# Nodes & graph (NODE)

Find nodes through the graph, read their info, create and link them.

## FIRST_NODE

First Node · French label in the builder: « Premier nœud »

`FIRST_NODE(nodes: SpinalNode | SpinalNode[]) → SpinalNode`

Returns the node input, or first node of a node array.

Inputs, in this order:
1. `nodes` (SpinalNode | SpinalNode[]) — A node, or a list of nodes (the first is returned).

Parameters: none.

## MERGE_NODES

Merge Nodes · French label in the builder: « Fusionner des nœuds »

`MERGE_NODES(...nodes: SpinalNode | SpinalNode[]) → SpinalNode[]`

Merges several node inputs into a single SpinalNode array. Each input may be a node or a node array — they are flattened (one level) into one list, in input order. Use it to combine e.g. children from two different relations. Set "deduplicate" to remove nodes that appear more than once (by id). Returns [] when nothing is wired.

Inputs, in this order:
1. `nodes` (SpinalNode | SpinalNode[], one or more) — Two or more nodes and/or node arrays to merge.

Parameters:
- `deduplicate` (boolean, optional, default false) — If true, keep each node only once (by id), preserving first occurrence. Default false (plain concatenation).

## GET_CONTEXT

Get Context · French label in the builder: « Récupérer un contexte »

`GET_CONTEXT() → SpinalNode`

Returns the context (SpinalContext) with the given name from the graph. Takes no input — the context is looked up by the "name" parameter. Throws if no context with that name exists.

Inputs: none.

Parameters:
- `name` (string, required, the name of a context of this BOS) — The name of the context to fetch.

## GET_NODE_SERVER_ID

Node Server ID · French label in the builder: « ID serveur du nœud »

`GET_NODE_SERVER_ID(node: SpinalNode) → number`

Returns the ID of a SpinalNode.

Inputs, in this order:
1. `node` (SpinalNode) — The node whose server id to return.

Parameters: none.

## GET_NODE_BY_SERVER_ID

Node by Server ID · French label in the builder: « Nœud par ID serveur »

`GET_NODE_BY_SERVER_ID(serverId?: number | string) → SpinalNode`

Returns the node with the given server id — the reverse of GET_NODE_SERVER_ID. Give the id in the "serverId" parameter, or wire it (a number or a numeric text, e.g. read from an Excel cell or an attribute). A node this organ has already loaded is returned at once; any other is loaded from the hub. For a list of ids, use a FOREACH.

Inputs, in this order:
1. `serverId` (number | string, optional) — Optional dynamic server id; when wired, it overrides the "serverId" parameter.

Parameters:
- `serverId` (number, optional, the server id of a node of this BOS) — Server id of the node (unless the serverId input is wired).
- `ifNotFound` (string, optional, one of "error", "null", default "error") — What to do when nothing matches: "error" (default — the block fails) or "null" (return null, so EXISTS — e.g. inside a FILTER — can test whether something was found).

## SET_NODE_INFO

Set Node Info · French label in the builder: « Définir une info du nœud »

`SET_NODE_INFO(node: SpinalNode, value: any) → SpinalNode`

Sets a property on a node's info to a dynamic value input. Takes 2 inputs: [node, value]. The property key comes from the "property" parameter. Creates the property if it does not exist, otherwise updates it in place (e.g. rename a node by setting "name"). These info properties are what FILTER_NODE / FIND_NODE match on. Returns the node for chaining. The "id" property is protected and cannot be changed.

Inputs, in this order:
1. `node` (SpinalNode) — The node whose info to update.
2. `value` (any) — The value to set on the info property.

Parameters:
- `property` (string, required) — The info property key to set (e.g. "name").

In a replay: not run — it changes the present (a current value, an attribute, the graph or a file).

## SET_NODE_INFO_PARAM

Set Node Info (constant) · French label in the builder: « Définir une info du nœud (constante) »

`SET_NODE_INFO_PARAM(node: SpinalNode) → SpinalNode`

Sets a property on a node's info to a static parameter value. Takes 1 input: the node, and "property" + "value" parameters. Creates the property if it does not exist, otherwise updates it in place (e.g. rename a node by setting "name"). These info properties are what FILTER_NODE / FIND_NODE match on. Returns the node for chaining. The "id" property is protected and cannot be changed.

Inputs, in this order:
1. `node` (SpinalNode) — The node whose info to update.

Parameters:
- `property` (string, required) — The info property key to set (e.g. "name").
- `value` (string, required) — The value to set. Numeric strings ("42") and "true"/"false"/"null" are coerced to their real type, so a new numeric property becomes a Val (number). Pass a genuine string via SET_NODE_INFO (dynamic) if you need "42" to stay text.

In a replay: not run — it changes the present (a current value, an attribute, the graph or a file).

## GET_NODE_CHILDREN

Node Children · French label in the builder: « Enfants du nœud »

`GET_NODE_CHILDREN(node: SpinalNode | SpinalNode[]) → SpinalNode[]`

Returns the children of a node — or of every node of a list, merged without duplicates. The optional "regex" limits which relations are followed (e.g. the tickets of several steps).

Inputs, in this order:
1. `node` (SpinalNode | SpinalNode[]) — The node, or list of nodes, whose children to return.

Parameters:
- `regex` (string, optional, a regular expression) — Regex pattern to relation used to get children nodes

## GET_NODE_PARENTS

Node Parents · French label in the builder: « Parents du nœud »

`GET_NODE_PARENTS(node: SpinalNode | SpinalNode[]) → SpinalNode[]`

Returns the parents of a node — or of every node of a list, merged without duplicates. The optional "regex" limits which relations are followed.

Inputs, in this order:
1. `node` (SpinalNode | SpinalNode[]) — The node, or list of nodes, whose parents to return.

Parameters:
- `regex` (string, optional, a regular expression) — Regex pattern to relation used to get parent nodes

## FIND_IN_CONTEXT

Find in Context · French label in the builder: « Chercher dans un contexte »

`FIND_IN_CONTEXT(start: SpinalNode | SpinalNode[]) → SpinalNode[]`

Finds every node of a given "type" — and/or whose property matches "regexFilter" — under a start node, at any depth, following only the relations registered in a context (like SpinalNode.findInContext). E.g. all the tickets of a ticket context, the steps of a process, the rooms of a building in the spatial context. The start node itself is not returned; with a list of start nodes the results are merged without duplicates. Leave "contextName" empty when the start node is the context itself.

Costly: it walks the whole context under its start node, at any depth, and loads every node before filtering. Prefer GET_NODES_BY_PATH to go down a few known levels (floors, rooms, equipment…): it loads only the named relations, one level at a time, and filters on the way.

Inputs, in this order:
1. `start` (SpinalNode | SpinalNode[]) — Where to search from: the context itself, or a node (or list of nodes) of the context.

Parameters:
- `type` (string, optional) — Node type to find, matched exactly (e.g. "SpinalSystemServiceTicketTypeTicket").
- `filterProperty` (string, optional, default "name") — Info property tested by "regexFilter" (default "name").
- `regexFilter` (string, optional, a regular expression) — Regex the property must match, e.g. "^(?!Terminées$)" for every name except "Terminées". A number or a boolean is matched by its text (e.g. "^2$" matches 2).
- `contextName` (string, optional, the name of a context of this BOS) — Context to search in. Leave empty when the start node is the context itself.

## GET_NODE_INFO

Node Info · French label in the builder: « Info du nœud »

`GET_NODE_INFO(node: SpinalNode) → any`

Reads one field of a node's info: "name" (default), "type", "id", "server_id" or any other info key. Returns the plain value (string / number / boolean), or null when the key is absent. The usual first step of a predicate on a node — e.g. GET_NODE_INFO "type" → EQUALS_PARAM "geographicRoom", or GET_NODE_INFO "name" → MATCHES_REGEX "^Bureau".

Inputs, in this order:
1. `node` (SpinalNode) — The node to read.

Parameters:
- `property` (string, optional, default "name") — Info key to read (default "name").

## GET_NODE_CHILD

Find Child Node · French label in the builder: « Trouver un enfant »

`GET_NODE_CHILD(node: SpinalNode) → SpinalNode`

Shortcut for GET_NODE_CHILDREN + FIND_NODE: returns the first child of the input node whose property matches a regex. The optional "regex" limits which relations are traversed; "filterProperty" (default "name") and "regexFilter" select the child. Fails if none matches, unless "ifNotFound" is "null".

Inputs, in this order:
1. `node` (SpinalNode) — The node whose children to search.

Parameters:
- `regex` (string, optional, a regular expression) — Optional regex on the relation name to limit which children are traversed.
- `filterProperty` (string, optional, default "name") — Info property to match on (default "name").
- `regexFilter` (string, required, a regular expression) — Regex the property value must match to select the child. A number or a boolean is matched by its text (e.g. "^2$" matches 2).
- `ifNotFound` (string, optional, one of "error", "null", default "error") — What to do when nothing matches: "error" (default — the block fails) or "null" (return null, so EXISTS — e.g. inside a FILTER — can test whether something was found).

## GET_NODES_BY_PATH

Follow a Path · French label in the builder: « Suivre un chemin »

`GET_NODES_BY_PATH(start: SpinalNode | SpinalNode[]) → SpinalNode[]`

Goes down (or up) several levels of the graph in one block, following a path: one step per line, each the relation to follow and filters, e.g. "hasGeographicFloor [name ~ ^Étage 2$]" then "hasGeographicRoom [type = geographicRoom]". Replaces a chain of GET_NODE_CHILDREN / GET_NODE_CHILD / FILTER_NODE, and loads no more: at each level only the named relations of the nodes kept so far are loaded, and the filters apply before going further — unlike FIND_IN_CONTEXT, which loads everything under the start. A relation is its exact name, /regex/ or * (all); "^" in front follows it up to the parents. Filters: [type = X], [<info key> = value], [key != value], [key ~ regex], [key !~ regex], and [first] to keep only the first node of that step. With a list of start nodes, the results are merged without duplicates.

Inputs, in this order:
1. `start` (SpinalNode | SpinalNode[]) — Where the path starts: a node or a list of nodes (often $node).

Parameters:
- `path` (string, required, a path, one step per line) — The steps, one per line: the relation (exact name, /regex/ or *, "^" in front to go up to the parents), then filters in brackets — e.g. "hasGeographicRoom [name ~ ^Bureau] [first]".
- `output` (string, optional, one of "all", "first", default "all") — "all" (default): the list of the nodes the last step reaches. "first": the first of them, as one node.
- `contextName` (string, optional, the name of a context of this BOS) — Only follow the relations registered in this context (e.g. "Spatial"). Leave empty to follow the relations whatever their context.
- `ifNotFound` (string, optional, one of "error", "null") — When the path reaches nothing: with output "all", an empty list — or "error" to fail the block; with output "first", the block fails — or "null" to return null (for EXISTS).

## GET_NODE_PARENT

Find Parent Node · French label in the builder: « Trouver un parent »

`GET_NODE_PARENT(node: SpinalNode) → SpinalNode`

Shortcut for GET_NODE_PARENTS + FIND_NODE: returns the first parent of the input node whose property matches a regex. The optional "regex" limits which relations are traversed; "filterProperty" (default "name") and "regexFilter" select the parent. Fails if none matches, unless "ifNotFound" is "null".

Inputs, in this order:
1. `node` (SpinalNode) — The node whose parents to search.

Parameters:
- `regex` (string, optional, a regular expression) — Optional regex on the relation name to limit which parents are traversed.
- `filterProperty` (string, optional) — Info property to match on (default "name").
- `regexFilter` (string, required, a regular expression) — Regex the property value must match to select the parent. A number or a boolean is matched by its text (e.g. "^2$" matches 2).
- `ifNotFound` (string, optional, one of "error", "null", default "error") — What to do when nothing matches: "error" (default — the block fails) or "null" (return null, so EXISTS — e.g. inside a FILTER — can test whether something was found).

## FILTER_NODE

Filter Nodes · French label in the builder: « Filtrer des nœuds »

`FILTER_NODE(nodes: SpinalNode | SpinalNode[]) → SpinalNode[]`

Keeps the nodes whose info property "filterProperty" (such as "name") matches the regex "regexFilter". A number or a boolean is matched by its text. Returns a list, empty when none matches.

Inputs, in this order:
1. `nodes` (SpinalNode | SpinalNode[]) — A node or list of nodes to filter.

Parameters:
- `filterProperty` (string, required) — Name of the info property ( must be in the info of the node)
- `regexFilter` (string, required, a regular expression) — Regex pattern to filter by. A number or a boolean is matched by its text (e.g. "^2$" matches 2).

## FIND_NODE

Find Node · French label in the builder: « Trouver un nœud »

`FIND_NODE(nodes: SpinalNode | SpinalNode[]) → SpinalNode`

Returns the first node matching the specified criteria (like FILTER_NODE but returns a single node). Fails if none matches, unless "ifNotFound" is "null".

Inputs, in this order:
1. `nodes` (SpinalNode | SpinalNode[]) — A node or list of nodes to search.

Parameters:
- `filterProperty` (string, required) — Name of the info property (must be in the info of the node)
- `regexFilter` (string, required, a regular expression) — Regex pattern to filter by. A number or a boolean is matched by its text (e.g. "^2$" matches 2).
- `ifNotFound` (string, optional, one of "error", "null", default "error") — What to do when nothing matches: "error" (default — the block fails) or "null" (return null, so EXISTS — e.g. inside a FILTER — can test whether something was found).

## CREATE_NODE

Create Node · French label in the builder: « Créer un nœud »

`CREATE_NODE(parent: SpinalNode, name?: string | number) → SpinalNode`

Creates a node and links it under a parent node — a node that is not linked into the graph is never saved, so creation always attaches it. Give its "name" (or wire a dynamic name, e.g. from FORMAT_STRING), its "type", and the "relationName" from the parent to it. Analytics run again on every trigger, so by default a child with the same name and type already under that relation is reused instead of creating a duplicate (see "ifExists"). Set "contextName" to register the link in a context, so the node shows in that context's tree in the BOS; leave it empty for a plain link. Returns the node — new or reused — for chaining (SET_NODE_INFO_PARAM, SET_ATTRIBUTE_PARAM, LINK_NODES, …).

Inputs, in this order:
1. `parent` (SpinalNode) — The node the new node is linked under.
2. `name` (string | number, optional) — Optional dynamic name; when wired, it overrides the "name" parameter.

Parameters:
- `name` (string, optional) — Name of the node (unless the name input is wired).
- `type` (string, required) — Type of the node, e.g. "geographicRoomGroup" or a custom type.
- `relationName` (string, required) — Name of the relation from the parent to the child, e.g. "hasCustomNode" (matched exactly).
- `relationType` (string, optional, one of "PtrLst", "LstPtr", "Ref") — PtrLst, LstPtr or Ref. Leave empty to use the type the parent already has for this relation (else PtrLst).
- `contextName` (string, optional, the name of a context of this BOS) — Context to register the link in (e.g. "Spatial"), so the child shows in that context's tree in the BOS. Leave empty for a plain link outside any context. The parent must be that context or belong to it. A child that is already linked gets the context added to its existing link.
- `ifExists` (string, optional, one of "reuse", "error", "allow", default "reuse") — When a child with the same name and type already exists under the relation: "reuse" (default — return it), "error" (fail), or "allow" (create another one anyway).

In a replay: not run — it changes the present (a current value, an attribute, the graph or a file).

## LINK_NODES

Link Nodes · French label in the builder: « Lier des nœuds »

`LINK_NODES(parent: SpinalNode, child: SpinalNode | SpinalNode[]) → any`

Links a child node — or every node of a list — under a parent node through the "relationName" relation (e.g. put the rooms kept by a FILTER into a group). Idempotent: a child already linked under that relation is not linked again, so re-running the analytic never fails or duplicates. Set "contextName" to register the links in a context, so the children show in its tree in the BOS; leave it empty for plain links. Refuses to link a node to itself, or under its own child through the same relation (a cycle). A node already linked elsewhere stays linked there — to move it, see UNLINK_NODES. Takes 2 inputs: [parent, child(ren)]; returns the child input unchanged, for chaining.

Inputs, in this order:
1. `parent` (SpinalNode) — The node to link under.
2. `child` (SpinalNode | SpinalNode[]) — The node, or list of nodes, to link under the parent.

Parameters:
- `relationName` (string, required) — Name of the relation from the parent to the child, e.g. "hasCustomNode" (matched exactly).
- `relationType` (string, optional, one of "PtrLst", "LstPtr", "Ref") — PtrLst, LstPtr or Ref. Leave empty to use the type the parent already has for this relation (else PtrLst).
- `contextName` (string, optional, the name of a context of this BOS) — Context to register the link in (e.g. "Spatial"), so the child shows in that context's tree in the BOS. Leave empty for a plain link outside any context. The parent must be that context or belong to it. A child that is already linked gets the context added to its existing link.

In a replay: not run — it changes the present (a current value, an attribute, the graph or a file).

## UNLINK_NODES

Unlink Nodes · French label in the builder: « Délier des nœuds »

`UNLINK_NODES(parent: SpinalNode | SpinalNode[], child: SpinalNode | SpinalNode[], keep?: SpinalNode | SpinalNode[]) → any`

Unlinks a child node — or every node of a list — from a parent node, or from each node of a list of parents, through the "relationName" relation: the counterpart of LINK_NODES. Only the link is removed; the nodes, their other links and their children stay — but a node unlinked from its only parent is linked to nothing, and the BOS no longer shows it. Idempotent: a child that is not linked under a parent is left as is, so re-running the analytic never fails. To MOVE a node — e.g. an equipment into another group of its category, which the BOS group service does by itself but an analytic does not — link it under the new parent with LINK_NODES, and wire the other candidates here as the parent (e.g. every group of the category: GET_NODE_CHILDREN with regex "^hasGroup$") and the new parent into "keep": it is never unlinked from it, whatever order the two blocks run in. A parent or child that is null (a lookup that found nothing, with "ifNotFound": "null") unlinks nothing. Takes 2 or 3 inputs: [parent(s), child(ren), keep]; returns the child input unchanged, for chaining.

Inputs, in this order:
1. `parent` (SpinalNode | SpinalNode[]) — The node to unlink from — or a list of nodes: the child is unlinked from each one that holds it.
2. `child` (SpinalNode | SpinalNode[]) — The node, or list of nodes, to unlink.
3. `keep` (SpinalNode | SpinalNode[], optional) — The parent(s) never to unlink from, even when wired as the parent — typically the new parent given to LINK_NODES, when moving a node. Leave it unwired to keep none.

Parameters:
- `relationName` (string, required) — Name of the relation from the parent to the child, e.g. "hasCustomNode" (matched exactly).
- `relationType` (string, optional, one of "PtrLst", "LstPtr", "Ref") — Only unlink through this relation type: PtrLst, LstPtr or Ref. Leave empty for any type (the usual case).

In a replay: not run — it changes the present (a current value, an attribute, the graph or a file).

## SHARE_VALUE

Share a Value · French label in the builder: « Partager une valeur »

`SHARE_VALUE(source: SpinalNode, target: SpinalNode) → SpinalNode`

Makes two nodes hold the SAME value instead of two copies: the target's property becomes the source's, so a write on either node — by an analytic, the BOS, or a connector — shows on both at once, with nothing to re-run (e.g. a node created under a room sharing the "element.currentValue" of an endpoint, or two nodes sharing an attribute). Name the value with "sourceProperty": "element.<key>", "attr.<Category>.<Label>" or "info.<key>"; it lands at the same place on the target unless "targetProperty" says otherwise, and that place is created when missing. The target's own value there is replaced — best done right after CREATE_NODE, before anything watches the target. An attribute can only share a text value. Running it again changes nothing. Takes 2 inputs: [source, target]; returns the target node, for chaining.

Inputs, in this order:
1. `source` (SpinalNode) — The node that owns the value — it is kept as is.
2. `target` (SpinalNode) — The node that gets the shared value — its own value at that place is replaced.

Parameters:
- `sourceProperty` (string, required) — The value to share, on the source node: "element.currentValue" (an endpoint's value), "attr.<Category>.<Label>" (an attribute) or "info.<key>" (an info property, e.g. "info.name").
- `targetProperty` (string, optional) — Where the value goes on the target node, in the same form. Leave empty to use the same place as on the source.

In a replay: not run — it changes the present (a current value, an attribute, the graph or a file).

## CURRENT_NODE

Current Work Node · French label in the builder: « Nœud de travail courant »

`CURRENT_NODE() → SpinalNode`

Returns the current work node from the execution context. Used as a root/source block in workflows to inject the work node into the DAG.

Inputs: none.

Parameters: none.
