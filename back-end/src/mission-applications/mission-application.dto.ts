import { z } from 'zod';
import { MissionApplicationStatus } from './mission-application.model.js';

export const applicationIdSchema = z.string().regex(/^[1-9]\d{0,18}$/)
    .refine((id) => id.length < 19 || id <= '9223372036854775807');

export const applicationPageSchema = z.object({
    cursor: z.string().min(1).max(2048).optional(),
    status: z.enum(MissionApplicationStatus).optional(),
});

export const userApplicationPageSchema = applicationPageSchema.extend({
    q: z.string().trim().max(120).optional(),
    missionIds: z.string().regex(/^[1-9]\d{0,9}(,[1-9]\d{0,9}){0,11}$/)
        .transform((value) => [...new Set(value.split(',').map(Number))].sort((a, b) => a - b))
        .pipe(z.array(z.number().int().max(2_147_483_647)))
        .optional(),
});

export type ApplicationPageQuery = z.infer<typeof applicationPageSchema>;
export type UserApplicationPageQuery = z.infer<typeof userApplicationPageSchema>;
