import z from 'zod';

export const missionSchema = z
    .object({
        title: z.string().min(1, { message: 'Title is required' }),
        description: z.string().min(1, { message: 'Description is required' }),
        datetime: z.date({ message: 'Datetime is required' }),
        price: z.string().regex(/^\d+(\.\d{1,2})?$/, {
            message: 'Price must be a valid decimal number',
        }),
        location: z.string().min(1, { message: 'Location is required' }),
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
    authorId: missionSchema.shape.authorId.optional(),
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
