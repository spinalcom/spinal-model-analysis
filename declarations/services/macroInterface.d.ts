import { IAlgorithmParameter } from '../interfaces/IAlgorithmParameter';
import { IMacroInput } from '../interfaces/IMacroConfigJSON';
/** Where an input or a parameter stands among the others, when its block says so. */
export interface Positioned {
    position?: number;
}
/** The input a MACRO_INPUT block declares. */
export declare function macroInputOf(parameters: Record<string, unknown> | undefined): IMacroInput & Positioned;
/** The choices of a MACRO_PARAMETER: "a, b, c" → ["a", "b", "c"]; none when blank. */
export declare function macroParameterChoices(value: unknown): string[];
/** The parameter a MACRO_PARAMETER block declares, as a block's parameter is declared. */
export declare function macroParameterOf(parameters: Record<string, unknown> | undefined): IAlgorithmParameter & Positioned;
/**
 * In the order a builder lists them: those with a `position` first, by it, then the others as
 * declared. The `position` is dropped: it is the order now.
 */
export declare function inDeclaredOrder<T extends Positioned>(items: T[]): Omit<T, 'position'>[];
