import type { ExplicitRuleInput } from './explicitRules.js';
import type { ExplicitRuleEntry, ExplicitRuleObservation } from '../pure/explicitRuleValidation.js';
export declare function collectEffectiveExplicitRules(input: ExplicitRuleInput, rules: ExplicitRuleEntry[]): Promise<ExplicitRuleObservation[]>;
