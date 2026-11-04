import { type TargetCollectionInput } from '../core/collect/testTargets.js';
import { type CaseCollectionInput } from '../core/collect/caseIds.js';
import type { CheckResult } from './index.js';
export declare function runTestTargetCheck(input: TargetCollectionInput): Promise<CheckResult>;
export declare function runCaseIdCheck(input: CaseCollectionInput): Promise<CheckResult>;
