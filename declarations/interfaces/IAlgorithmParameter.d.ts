export interface IAlgorithmParameter {
    name: string;
    type: string;
    description: string;
    required?: boolean;
    /**
     * The allowed values, when the parameter is a choice among a few. A builder renders them as a
     * list, and saving an analytic with another value is refused (validateConfig).
     */
    options?: readonly (string | number)[];
    /**
     * The value the block uses when the parameter is left empty. Documentation for the builder
     * (shown as the field's hint) — run() is what applies it, so keep the two in sync.
     */
    default?: string | number | boolean;
    /** Long text (a mail body, a JSON document, a curl command): a builder gives it a multi-line field. */
    multiline?: boolean;
    /**
     * False for a parameter that must stay static: another block cannot give it (`parameterInputs`).
     * Default true — any parameter can be given by a block. False for the few that something reads
     * before the run, such as the register a COV trigger binds on.
     */
    dynamic?: boolean;
    /**
     * What the text must be, checked when an analytic is saved (validateConfig) — for a static value;
     * one given by a block is checked when the block runs:
     * - `regex`      a regular expression (an invalid one names the parameter);
     * - `regexFlags` the flags of the block's `regex` parameter ("i", "gi", …);
     * - `nodePath`   a GET_NODES_BY_PATH path (an unreadable line is named).
     * And what the value points at in the BOS — not checked on save; an export of the analysis
     * lists it as a target to point again in the BOS it is imported in (AnalysisExportService):
     * - `serverId`    the server id of a node;
     * - `contextName` the name of a context.
     * A builder may also use it to pick the field.
     */
    format?: ParameterFormat;
}
/** See IAlgorithmParameter.format. */
export type ParameterFormat = 'regex' | 'regexFlags' | 'nodePath' | 'serverId' | 'contextName';
