import type { ReferencePattern } from '../pure/featureTypes.js';
import type { ValidationResult } from '../pure/result.js';
export interface CommentPolicyOptions {
    additionalFile?: string | URL;
    optionalAdditionalFile?: string | URL;
}
export declare function loadCommentPatterns(options?: CommentPolicyOptions): ValidationResult<ReferencePattern[]>;
