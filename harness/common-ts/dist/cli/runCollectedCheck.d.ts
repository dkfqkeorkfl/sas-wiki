import type { ValidationResult } from '../core/pure/result.js';
import type { CheckResult } from './index.js';
export declare function runCollectedCheck<T>(checkId: string, collect: () => Promise<ValidationResult<T>>, check: (facts: T) => ValidationResult<unknown>): Promise<CheckResult>;
