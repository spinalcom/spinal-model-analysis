import { IAnalysisConfigJSON } from '../interfaces/IAnalysisConfigJSON';
/**
 * The migration of an analysis saved with an input workflow and registers (before 3.11.0) to one
 * execution workflow with direct links, its COV triggers naming a block (`blockRef`):
 *
 * - the input workflow's blocks go first in the execution workflow — the run takes the blocks in
 *   that order, so they still run before the others (a ref the execution workflow already has is
 *   renamed);
 * - a FETCH_INPUT_REGISTER is replaced by a link from what the register held: the block with
 *   `registerAs`, or the value a SET_INPUT_REGISTER passed on;
 * - a SET_INPUT_REGISTER (it passes its input on) is replaced by its input, and `registerAs` goes;
 * - a COV trigger on a register names the block that gave it (`blockRef`);
 * - GET_EXECUTION_TRIGGER_INPUT_REGISTER becomes GET_EXECUTION_TRIGGER_BLOCK.
 *
 * What cannot be moved this way is left as it is (a register set inside a FOREACH / FILTER / IF and
 * read after it, one set in several places, a read of a register nothing sets): the save keeps
 * refusing it, and a person decides.
 */
export type RegisterFixKind = 'mergeInputWorkflow' | 'renameRef' | 'registerToLink' | 'removeRegister' | 'covBlockRef' | 'triggerBlockAlgorithm';
export type RegisterFix = (path: string, kind: RegisterFixKind, effect: 'none' | 'check', text: {
    en: string;
    fr: string;
}) => void;
/** Whether the config still uses what 3.11.0 refuses: an input workflow, registers, a COV on a register. */
export declare function usesRegisters(config: IAnalysisConfigJSON): boolean;
/**
 * Moves `config` (changed in place) off the input workflow and registers, as far as it can be done
 * without changing what the analysis computes; reports each change through `fix`.
 */
export declare function migrateRegisters(config: IAnalysisConfigJSON, fix: RegisterFix): void;
