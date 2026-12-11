import z from 'zod';

const idSchema = z.number().int().min(1).max(2_147_483_647);

export const reviewPathIdSchema = z.string().regex(/^[1-9]\d{0,9}$/).transform(Number).pipe(idSchema);

export const reviewCreationSchema = z.strictObject({
    reviewedId: idSchema,
    rating: z.number().int().min(1).max(5),
    comment: z.string().trim().max(2000).nullable().optional(),
});

export type ReviewCreationDto = z.infer<typeof reviewCreationSchema>;
