import type { CommentFact } from './commentPatterns.js';
import { type RegisteredMarker, type SuppressionRegistry } from './suppressionRegistry.js';
export interface SuppressionDirective extends RegisteredMarker {
    start: number;
    end: number;
    line: number;
    directive: string;
    reason: string;
    approvalId?: string;
    metadataStart?: number;
    metadataEnd?: number;
}
export declare function suppressionDirectives(registry: SuppressionRegistry, source: string, lineStarts: readonly number[], { start, end }: CommentFact, comment?: CommentFact): SuppressionDirective[];
