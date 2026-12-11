<!-- Generated from the module by scripts/build-skill-reference.cjs (npm run build). Do not edit. -->
# Macros (MACRO)

Workflows defined once in the BOS and called from any analysis: the block that calls one, and the blocks that declare its inputs and parameters.

## MACRO

Macro · French label in the builder: « Macro »

`MACRO() → any`

Calls a macro: a workflow defined once in the BOS and shared by every analysis. The block names the macro ("macro"), wires its inputs by name ("macroInputs": input name → ref) and sets its parameters ("parameters", or "parameterInputs" for one a block gives); its output is the output of the macro's output block. The macro runs as it is when the analysis runs: changing it changes every block that calls it. Its blocks run in a scope of their own — they read the macro's inputs and parameters and the work node ("$node"), not the blocks around the MACRO block. Handled by the DAG executor — this run() is never called directly.

Inputs: none.

Parameters: none.

## MACRO_INPUT

Macro Input · French label in the builder: « Entrée de macro »

`MACRO_INPUT() → any`

Inside a macro only: declares an input of the macro, and gives what the block that calls the macro wired to it. "name" is what the caller wires it by; "type" is what it takes (the caller's link is checked against it, and the blocks it feeds here too). An "optional" input may be left unwired: it then gives nothing. "position" orders the inputs on the MACRO block (1, 2, 3…).

Inputs: none.

Parameters:
- `name` (string, required) — The input's name, unique in the macro: what a MACRO block wires it by.
- `type` (string, optional, one of "any", "number", "string", "boolean", "SpinalNode", "SpinalNode[]", "SpinalDateValue[]", "object", "any[]", default "any") — The type it takes (default "any").
- `description` (string, optional) — What to wire to it, shown on the MACRO block.
- `optional` (boolean, optional, default false) — True when the macro runs without it (default false: a MACRO block must wire it).
- `position` (number, optional) — Its place among the inputs of the MACRO block (1 first). Inputs without one come after, as declared.

## MACRO_PARAMETER

Macro Parameter · French label in the builder: « Paramètre de macro »

`MACRO_PARAMETER() → any`

Inside a macro only: declares a parameter of the macro, and gives the value the block that calls the macro set for it (or had a block give) — its "default" when the caller left it empty. Wire it to the parameter of a block of the macro ("parameterInputs"), or to an input. "choices" limits the values ("a, b, c"); "required" refuses a caller that leaves it empty when there is no default.

Inputs: none.

Parameters:
- `name` (string, required) — The parameter's name, unique in the macro: what a MACRO block sets it by.
- `type` (string, optional, one of "string", "number", "boolean", default "string") — A text, a number or true / false (default "string").
- `default` (string, optional) — The value when the caller leaves it empty.
- `description` (string, optional) — What it sets, shown on the MACRO block.
- `choices` (string, optional) — The allowed values, separated by commas ("a, b, c"). Empty: any value.
- `required` (boolean, optional, default false) — True when the caller must set it (default false).
- `position` (number, optional) — Its place among the parameters of the MACRO block (1 first).
