import { Inject, Injectable, ServiceUnavailableException } from '@nestjs/common';
import { InjectModel } from '@nestjs/sequelize';
import { s3ManagerService } from '../s3/s3-manager.service.js';
import { MissionImage } from './mission-image.model.js';

export const missionImageBucket = 'AWS_MISSION_IMAGES_BUCKET';
const urlLifetime = 15 * 60;
export type PublicMissionImage = { id: string; position: number; url: string };

@Injectable()
export class MissionImageReader {
    constructor(
        @InjectModel(MissionImage) private readonly images: typeof MissionImage,
        @Inject(s3ManagerService) private readonly storage: s3ManagerService,
    ) {}

    async byMission(missionIds: number[]) {
        const byMission = new Map<number, PublicMissionImage[]>();
        if (!missionIds.length) return byMission;
        const rows = await this.images.findAll({
            where: { missionId: missionIds },
            order: [['position', 'ASC'], ['id', 'ASC']],
        });
        const signed = await Promise.all(rows.map((image) => this.sign(image)));
        for (const [index, image] of rows.entries()) {
            const images = byMission.get(image.missionId) ?? [];
            images.push(signed[index]);
            byMission.set(image.missionId, images);
        }
        return byMission;
    }

    async sign(image: MissionImage): Promise<PublicMissionImage> {
        const url = await this.storage.signDownloadUrl(image.objectKey, missionImageBucket, urlLifetime).catch(() => {
            throw new ServiceUnavailableException('Impossible de générer le lien de l’image. Réessayez.');
        });
        return { id: String(image.id), position: image.position, url };
    }
}
