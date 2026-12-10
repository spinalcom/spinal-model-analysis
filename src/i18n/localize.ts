import { AlgorithmCostLevel, AlgorithmDefinition, DryRunBehaviour, ReplayBehaviour, dryRunBehaviourOf } from '../algorithms/definitions/core';
import { EN } from './en';
import { FR, FR_CATEGORIES } from './fr';

/** Locales for which the module can serve translated algorithm metadata. */
export type Locale = 'en' | 'fr';
export const SUPPORTED_LOCALES: readonly Locale[] = ['en', 'fr'];

/**
 * Translation entry for one algorithm, keyed by the stable algorithm name.
 * The `name` itself is never translated — it is the identifier. Everything else is
 * display text. Partial entries are fine; any missing field falls back to English.
 */
export interface IAlgorithmTranslation {
  /** Human-friendly display label (falls back to the raw name). */
  label?: string;
  /** Translated algorithm description. */
  description?: string;
  /** input name -> translated description */
  inputs?: Record<string, string>;
  /** parameter name -> translated description */
  parameters?: Record<string, string>;
  /** The translated texts of the block's cost (see AlgorithmCost): its reason, and when to prefer the alternative. */
  cost?: { reason?: string; alternativeWhen?: string };
}

/** A full locale bundle: algorithm name -> its translation. */
export type LocaleTranslations = Record<string, IAlgorithmTranslation>;

/** The localized, serialized shape of an algorithm returned to clients. */
export interface LocalizedAlgorithm {
  name: string;
  label: string;
  description: string;
  inputs: Array<Record<string, unknown>>;
  outputType: string;
  parameters: Array<Record<string, unknown>>;
  /** Search keywords (not localized, never shown): synonyms a user may type to find the block. */
  keywords: readonly string[];
  /**
   * How the block behaves when the analysis is replayed at past times (see ReplayBehaviour);
   * "depends" when its parameters or input decide (an HTTP GET reads, a POST acts). Absent: it
   * only computes, or follows the run's time.
   */
  replay?: ReplayBehaviour | 'depends';
  /**
   * How the block behaves in an execution that writes nothing — a dry run, a simulation (see
   * DryRunBehaviour): `held` it does not run, `listed` it lists its points; "depends" when its
   * parameters or input decide (an HTTP GET runs, a POST does not). Absent: it runs.
   */
  dryRun?: DryRunBehaviour | 'depends';
  /**
   * Set on a block that costs far more than its neighbours when it runs (see AlgorithmCost):
   * `level`, why (`reason`) and, when another block does the same for less, its name and when to
   * prefer it. Absent: an ordinary block.
   */
  cost?: {
    level: AlgorithmCostLevel;
    reason: string;
    alternative?: { name: string; when: string };
  };
}

/** Translation of a catalog category, keyed by its id. */
export type CategoryTranslations = Record<string, { label?: string; description?: string }>;

const CATEGORY_TRANSLATIONS: Record<string, CategoryTranslations> = {
  fr: FR_CATEGORIES,
};

/** The category translations of a locale (empty for English and unknown locales). */
export function getCategoryTranslations(locale?: string): CategoryTranslations {
  if (!locale) return {};
  return CATEGORY_TRANSLATIONS[locale.toLowerCase()] ?? {};
}

const TRANSLATIONS: Record<string, LocaleTranslations> = {
  en: EN,
  fr: FR,
};

/** Returns the translation bundle for a locale (empty for unknown locales). */
export function getLocaleTranslations(locale?: string): LocaleTranslations {
  if (!locale) return {};
  return TRANSLATIONS[locale.toLowerCase()] ?? {};
}

/**
 * Produces the client-facing, localized view of an algorithm definition for the
 * given locale (English by default). Every translatable field falls back to the
 * English text (and the label to the raw name) when a translation is missing, so a
 * partially-translated locale degrades gracefully instead of showing blanks. The
 * `en` bundle only carries display labels — descriptions/inputs/parameters stay
 * canonical in the definitions and are used as-is.
 */
export function localizeAlgorithm(def: AlgorithmDefinition, locale = 'en'): LocalizedAlgorithm {
  const t = getLocaleTranslations(locale)[def.name];
  return {
    name: def.name,
    label: t?.label ?? def.name,
    description: t?.description ?? def.description,
    inputs: def.inputs.map((i) => ({ ...i, description: t?.inputs?.[i.name] ?? i.description })),
    outputType: def.outputType,
    parameters: def.parameters.map((p) => ({ ...p, description: t?.parameters?.[p.name] ?? p.description })),
    keywords: def.keywords ?? [],
    ...(def.replay ? { replay: typeof def.replay === 'function' ? 'depends' : def.replay } : {}),
    ...dryRunField(def),
    ...(def.cost ? { cost: localizeCost(def.cost, t?.cost) } : {}),
  };
}

/** The catalog's cost field, in the locale's words (English for what is not translated). */
function localizeCost(
  cost: NonNullable<AlgorithmDefinition['cost']>,
  t: IAlgorithmTranslation['cost']
): NonNullable<LocalizedAlgorithm['cost']> {
  return {
    level: cost.level,
    reason: t?.reason ?? cost.reason,
    ...(cost.alternative
      ? { alternative: { name: cost.alternative.name, when: t?.alternativeWhen ?? cost.alternative.when } }
      : {}),
  };
}

/** The catalog's dryRun field: what the block does in a run that writes nothing, when it is not just running. */
function dryRunField(def: AlgorithmDefinition): { dryRun?: DryRunBehaviour | 'depends' } {
  if (def.dryRun === undefined && typeof def.replay === 'function') return { dryRun: 'depends' };
  const behaviour = dryRunBehaviourOf(def);
  return behaviour ? { dryRun: behaviour } : {};
}
