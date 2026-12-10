import z from 'zod';
import { missionStatuses } from '../mission.model.js';

const categoryIdSchema = z.number().int().min(1).max(2_147_483_647);

export const missionSchema = z
    .object({
        title: z.string().min(1, { message: 'Title is required' }),
        description: z.string().min(1, { message: 'Description is required' }),
        datetime: z.date({ message: 'Datetime is required' }),
        price: z.string().regex(/^\d+(\.\d{1,2})?$/, {
            message: 'Price must be a valid decimal number',
        }),
        location: z.string().min(1, { message: 'Location is required' }),
        categoryId: categoryIdSchema.optional(),
        authorId: z
            .number()
            .int()
            .positive({ message: 'Author ID must be a positive integer' }),
    })
    .strict();

export const missionCreationSchema = missionSchema.extend({
    title: z.string().trim().min(1).max(255),
    description: z.string().trim().min(1),
    datetime: z.iso.datetime({ offset: true }).transform((value) => new Date(value)),
    price: z.string().regex(/^\d{1,8}(?:\.\d{1,2})?$/),
    location: z.string().trim().min(1).max(255),
    categoryId: z.union([
        categoryIdSchema,
        z.string().regex(/^[1-9]\d{0,9}$/).transform(Number).pipe(categoryIdSchema),
    ]).optional(),
    authorId: z.union([
        missionSchema.shape.authorId,
        z.string().regex(/^[1-9]\d{0,9}$/).transform(Number).pipe(z.number().max(2_147_483_647)),
    ]).optional(),
});

export type MissionCreationDto = z.infer<typeof missionCreationSchema>;


export const missionUpdateSchema = missionCreationSchema
    .omit({ authorId: true })
    .partial()
    .strict()
    .refine((data) => Object.keys(data).length > 0, {
        message: 'At least one field must be provided for update',
    });

export type MissionDto = z.infer<typeof missionSchema>;
export type MissionUpdateDto = z.infer<typeof missionUpdateSchema>;

export const missionStatusUpdateSchema = z.strictObject({
    status: z.enum(missionStatuses),
});

export type MissionStatusUpdateDto = z.infer<typeof missionStatusUpdateSchema>;

export const missionFeedSchema = z.object({
    q: z.string().trim().max(120).optional(),
    city: z.string().trim().max(100).optional(),
    postalCode: z.string().regex(/^\d{5}$/).optional(),
    sort: z.enum(['recent', 'oldest', 'price-asc', 'price-desc']).optional(),
    categories: z.string().regex(/^[1-9]\d{0,9}(,[1-9]\d{0,9}){0,49}$/)
        .transform((value) => [...new Set(value.split(',').map(Number))])
        .pipe(z.array(categoryIdSchema))
        .optional(),
});

export type MissionFeedDto = z.infer<typeof missionFeedSchema>;
