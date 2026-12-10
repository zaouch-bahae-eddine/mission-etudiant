import {
    BadRequestException,
    ConflictException,
    Injectable,
    Logger,
    NotFoundException,
    PayloadTooLargeException,
    ServiceUnavailableException,
    UnsupportedMediaTypeException,
} from '@nestjs/common';
import { InjectConnection, InjectModel } from '@nestjs/sequelize';
import { type Transaction } from 'sequelize';
import { Sequelize } from 'sequelize-typescript';
import { FileManagerService } from '../file/file-manager.service.js';
import { s3ManagerService } from '../s3/s3-manager.service.js';
import { MissionImage } from './mission-image.model.js';
import { Mission } from './mission.model.js';
import { MissionsService } from './missions.service.js';

export const MAX_MISSION_IMAGES = 3;
export const MAX_MISSION_IMAGE_BYTES = 5 * 1024 * 1024;
const bucket = 'AWS_MISSION_IMAGES_BUCKET';
const urlLifetime = 15 * 60;
const allowedTypes = {
    '.jpg': ['image/jpeg'],
    '.jpeg': ['image/jpeg'],
    '.png': ['image/png'],
    '.webp': ['image/webp'],
};

type PublicMissionImage = { id: string; position: number; url: string };

@Injectable()
export class MissionImagesService {
    private readonly logger = new Logger(MissionImagesService.name);

    constructor(
        @InjectModel(MissionImage) private readonly images: typeof MissionImage,
        @InjectModel(Mission) private readonly missions: typeof Mission,
        @InjectConnection() private readonly sequelize: Sequelize,
        private readonly missionsService: MissionsService,
        private readonly files: FileManagerService,
        private readonly storage: s3ManagerService,
    ) {}

    async createMission(input: Partial<Mission>, files: Express.Multer.File[]) {
        await this.validateFiles(files);
        if (!files.length) {
            const mission = await this.missionsService.create(input);
            mission.setDataValue('images', []);
            return mission;
        }

        return this.withUploadCleanup(async (transaction, uploaded) => {
            const mission = await this.missionsService.create(input, transaction);
            const images = await this.storeImages(Number(mission.id), files, [], transaction, uploaded);
            mission.setDataValue('images', images);
            return mission;
        });
    }

    async add(missionId: number, authorId: number, files: Express.Multer.File[]) {
        if (!files.length) throw new BadRequestException('Ajoutez au moins une image.');
        await this.validateFiles(files);
        const added = await this.withUploadCleanup(async (transaction, uploaded) => {
            await this.lockOwnedMission(missionId, authorId, transaction);
            const existing = await this.images.findAll({
                attributes: ['position'],
                where: { missionId },
                transaction,
            });
            if (existing.length + files.length > MAX_MISSION_IMAGES) {
                throw new ConflictException('Une mission peut contenir au maximum 3 images.');
            }
            return this.storeImages(missionId, files, existing, transaction, uploaded);
        });
        await this.missionsService.invalidateOwnedMissions(authorId);
        return added;
    }

    async remove(missionId: number, imageId: string, authorId: number) {
        await this.sequelize.transaction(async (transaction) => {
            await this.lockOwnedMission(missionId, authorId, transaction);
            const image = await this.images.findOne({ where: { id: imageId, missionId }, transaction });
            if (!image) throw new NotFoundException('Image introuvable.');
            await image.destroy({ transaction });
            await this.storage.deleteFile(image.objectKey, bucket).catch(() => {
                throw new ServiceUnavailableException('Impossible de supprimer le fichier. Réessayez.');
            });
        });
        await this.missionsService.invalidateOwnedMissions(authorId);
    }

    async attachImages(missions: Mission[]) {
        if (!missions.length) return missions;
        const rows = await this.images.findAll({
            where: { missionId: missions.map(({ id }) => id) },
            order: [['position', 'ASC'], ['id', 'ASC']],
        });
        const byMission = new Map<number, PublicMissionImage[]>();
        const signed = await Promise.all(rows.map((image) => this.sign(image)));
        for (const [index, image] of rows.entries()) {
            const images = byMission.get(image.missionId) ?? [];
            images.push(signed[index]);
            byMission.set(image.missionId, images);
        }
        for (const mission of missions) {
            mission.setDataValue('images', byMission.get(Number(mission.id)) ?? []);
        }
        return missions;
    }

    private async validateFiles(files: Express.Multer.File[]) {
        if (files.length > MAX_MISSION_IMAGES) {
            throw new BadRequestException('Une mission peut contenir au maximum 3 images.');
        }
        await Promise.all(files.map(async (file) => {
            if (file.buffer.length > MAX_MISSION_IMAGE_BYTES) {
                throw new PayloadTooLargeException('Chaque image doit faire au maximum 5 Mo.');
            }
            try {
                await this.files.verifyFileFormat(file, allowedTypes);
            } catch (error) {
                if (!(error instanceof BadRequestException)) throw error;
                throw new UnsupportedMediaTypeException('Seules les images JPEG, PNG et WEBP valides sont acceptées.');
            }
        }));
    }

    private async lockOwnedMission(missionId: number, authorId: number, transaction: Transaction) {
        const mission = await this.missions.findOne({
            where: { id: missionId, authorId },
            transaction,
            lock: transaction.LOCK.UPDATE,
        });
        if (!mission) throw new NotFoundException('Mission introuvable.');
    }

    private async storeImages(
        missionId: number,
        files: Express.Multer.File[],
        existing: Pick<MissionImage, 'position'>[],
        transaction: Transaction,
        uploaded: string[],
    ) {
        const positions = [0, 1, 2].filter((position) => !existing.some((image) => image.position === position));
        const created: PublicMissionImage[] = [];
        for (const [index, file] of files.entries()) {
            const objectKey = await this.storage.uploadFile(file, bucket, 'missions/').catch(() => {
                throw new ServiceUnavailableException('Impossible de stocker l’image. Réessayez.');
            });
            uploaded.push(objectKey);
            const image = await this.images.create({ missionId, objectKey, position: positions[index] }, { transaction });
            created.push(await this.sign(image));
        }
        return created;
    }

    private async withUploadCleanup<T>(work: (transaction: Transaction, uploaded: string[]) => Promise<T>) {
        const uploaded: string[] = [];
        try {
            return await this.sequelize.transaction((transaction) => work(transaction, uploaded));
        } catch (error) {
            const cleanup = await Promise.allSettled(uploaded.map((key) => this.storage.deleteFile(key, bucket)));
            if (cleanup.some(({ status }) => status === 'rejected')) {
                this.logger.error('Échec du nettoyage S3 après un ajout d’images de mission.');
            }
            throw error;
        }
    }

    private async sign(image: MissionImage): Promise<PublicMissionImage> {
        const url = await this.storage.signDownloadUrl(image.objectKey, bucket, urlLifetime).catch(() => {
            throw new ServiceUnavailableException('Impossible de générer le lien de l’image. Réessayez.');
        });
        return { id: String(image.id), position: image.position, url };
    }
}
