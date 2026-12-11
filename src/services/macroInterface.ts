import { IAlgorithmParameter } from '../interfaces/IAlgorithmParameter';
import { IMacroInput } from '../interfaces/IMacroConfigJSON';
import { MACRO_INPUT_TYPES, MACRO_PARAMETER_TYPES } from '../constants/analysisMacro';

/**
 * A macro's interface, read from the parameters of its MACRO_INPUT and MACRO_PARAMETER blocks —
 * by the save (the signature a MACRO block is checked against), by the load (what the run binds)
 * and by the two blocks themselves when they run. One reading, so the three agree.
 */

const text = (value: unknown): string => (value === undefined || value === null ? '' : String(value).trim());

const isTrue = (value: unknown): boolean => value === true || text(value).toLowerCase() === 'true';

/** A whole or decimal number given as a number or as text; undefined for anything else. */
function numberOf(value: unknown): number | undefined {
    if (typeof value === 'number') return Number.isFinite(value) ? value : undefined;
    const raw = text(value);
    if (!raw) return undefined;
    const parsed = Number(raw);
    return Number.isFinite(parsed) ? parsed : undefined;
}

/** `type` as one of `allowed` (whatever its case), or `fallback`. */
function typeAmong(value: unknown, allowed: readonly string[], fallback: string): string {
    const raw = text(value).toLowerCase();
    return allowed.find((candidate) => candidate.toLowerCase() === raw) ?? fallback;
}

/** Where an input or a parameter stands among the others, when its block says so. */
export interface Positioned {
    position?: number;
}

/** The input a MACRO_INPUT block declares. */
export function macroInputOf(parameters: Record<string, unknown> | undefined): IMacroInput & Positioned {
    const given = parameters ?? {};
    const position = numberOf(given.position);
    return {
        name: text(given.name),
        type: typeAmong(given.type, MACRO_INPUT_TYPES, 'any'),
        description: text(given.description),
        required: !isTrue(given.optional),
        ...(position !== undefined ? { position } : {}),
    };
}

/** The choices of a MACRO_PARAMETER: "a, b, c" → ["a", "b", "c"]; none when blank. */
export function macroParameterChoices(value: unknown): string[] {
    return text(value).split(',').map((choice) => choice.trim()).filter(Boolean);
}

/** The parameter a MACRO_PARAMETER block declares, as a block's parameter is declared. */
export function macroParameterOf(parameters: Record<string, unknown> | undefined): IAlgorithmParameter & Positioned {
    const given = parameters ?? {};
    const type = typeAmong(given.type, MACRO_PARAMETER_TYPES, 'string');
    const choices = macroParameterChoices(given.choices);
    const position = numberOf(given.position);
    const rawDefault = given.default;
    let fallback: string | number | boolean | undefined;
    if (rawDefault !== undefined && rawDefault !== null && text(rawDefault) !== '') {
        if (type === 'number') fallback = numberOf(rawDefault) ?? text(rawDefault);
        else if (type === 'boolean') fallback = /^(true|false)$/i.test(text(rawDefault)) ? text(rawDefault).toLowerCase() === 'true' : text(rawDefault);
        else fallback = text(rawDefault);
    }
    return {
        name: text(given.name),
        type,
        description: text(given.description),
        required: isTrue(given.required),
        ...(choices.length ? { options: type === 'number' ? choices.map((choice) => numberOf(choice) ?? choice) : choices } : {}),
        ...(fallback !== undefined ? { default: fallback } : {}),
        ...(position !== undefined ? { position } : {}),
    };
}

/**
 * In the order a builder lists them: those with a `position` first, by it, then the others as
 * declared. The `position` is dropped: it is the order now.
 */
export function inDeclaredOrder<T extends Positioned>(items: T[]): Omit<T, 'position'>[] {
    return items
        .map((item, index) => ({ item, index }))
        .sort((a, b) => {
            const pa = a.item.position ?? Number.POSITIVE_INFINITY;
            const pb = b.item.position ?? Number.POSITIVE_INFINITY;
            return pa !== pb ? pa - pb : a.index - b.index;
        })
        .map(({ item }) => {
            // eslint-disable-next-line @typescript-eslint/no-unused-vars
            const { position, ...rest } = item;
            return rest;
        });
}
