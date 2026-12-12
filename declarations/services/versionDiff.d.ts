import type { IAnalysisConfigJSON } from '../interfaces/IAnalysisConfigJSON';
import type { AnalysisVersionDiff, BlockChange, SettingChange, TriggerChange, VersionChangeCounts } from '../interfaces/IAnalysisVersion';
/** Whether two JSON values hold the same thing — the keys of an object in any order. */
export declare function isSameValue(a: unknown, b: unknown): boolean;
/** What changed from one definition of an analysis to another (see the file's header). */
export declare function diffAnalysisConfigs(before: IAnalysisConfigJSON, after: IAnalysisConfigJSON): AnalysisVersionDiff;
export declare function countChanges(settings: SettingChange[], triggers: TriggerChange[], blocks: BlockChange[]): VersionChangeCounts;
