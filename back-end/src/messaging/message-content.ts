import { z } from 'zod';
import type { Message } from './message.model.js';

const missionSharePrefix = 'jobStudent:mission-share:';
const photoPrefix = 'jobStudent:message-photo:';
const locationPrefix = 'jobStudent:message-location:';
export const locationSchema = z.object({
    latitude: z.number().min(-90).max(90),
    longitude: z.number().min(-180).max(180),
});
const locationContentSchema = locationSchema.extend({ text: z.string().optional() });
const photoSchema = z.object({
    key: z.string().regex(/^message-photos\/[0-9a-f-]{36}\.(?:jpg|png|webp)$/),
    text: z.string().optional(),
});
const missionShareSchema = z.object({
    missionId: z.string().regex(/^[1-9]\d*$/),
    jobStudentShareObjectMission: z.literal(true),
    text: z.string().optional(),
});

export const textMessageContent = z.string().trim().min(1).max(4000)
    .refine((value) => ![missionSharePrefix, photoPrefix, locationPrefix].some((prefix) => value.startsWith(prefix)));

export function encodeLocation(location: z.infer<typeof locationSchema>, text?: string): string {
    return locationPrefix + JSON.stringify({ ...location, text });
}

export function encodePhoto(key: string, text?: string): string {
    return photoPrefix + JSON.stringify({ key, text });
}

export function decodePhoto(content: string): z.infer<typeof photoSchema> | undefined {
    if (!content.startsWith(photoPrefix)) return;
    try {
        const parsed = photoSchema.safeParse(JSON.parse(content.slice(photoPrefix.length)));
        if (parsed.success) return parsed.data;
    } catch {
        // Keep legacy text when it cannot be decoded as a photo.
    }
}

export function encodeMissionShare(missionId: string, text?: string): string {
    return missionSharePrefix + JSON.stringify({
        missionId,
        jobStudentShareObjectMission: true,
        text,
    });
}

export function serializeMessage(message: Message) {
    const data = message.get({ plain: true });
    try {
        if (message.content.startsWith(missionSharePrefix)) {
            const parsed = missionShareSchema.safeParse(JSON.parse(message.content.slice(missionSharePrefix.length)));
            if (parsed.success) return { ...data, content: parsed.data };
        }
        if (message.content.startsWith(locationPrefix)) {
            const parsed = locationContentSchema.safeParse(JSON.parse(message.content.slice(locationPrefix.length)));
            if (parsed.success) return { ...data, content: { type: 'location', ...parsed.data } };
        }
    } catch {
        // Keep legacy text when typed content cannot be decoded.
    }
    return data;
}
