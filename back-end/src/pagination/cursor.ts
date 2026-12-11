import { z } from 'zod';

export function encodeCursor(scope: string, value: unknown): string {
    return Buffer.from(JSON.stringify([scope, value])).toString('base64url');
}

export function decodeCursor<T>(
    token: unknown, scope: string, schema: z.ZodType<T>, invalid: () => Error,
): T | undefined {
    if (token === undefined) return;
    if (typeof token === 'string' && /^[A-Za-z0-9_-]{1,2048}$/.test(token)) {
        try {
            const [cursorScope, value] = z.tuple([z.string(), z.unknown()])
                .parse(JSON.parse(Buffer.from(token, 'base64url').toString('utf8')));
            if (cursorScope === scope) return schema.parse(value);
        } catch {
            // Invalid cursor payload.
        }
    }
    throw invalid();
}

export function cursorPage<T>(records: T[], limit: number, cursor: (last: T) => string) {
    return {
        items: records.slice(0, limit),
        nextCursor: records.length > limit ? cursor(records[limit - 1]) : null,
    };
}
