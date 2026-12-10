import {
    BadRequestException,
    Injectable,
    PayloadTooLargeException,
} from '@nestjs/common';
import { fileTypeFromBuffer } from 'file-type';
import { extname } from 'path';

@Injectable()
export class FileManagerService {
    constructor() {}

    private readonly ALLOWED_TYPES: Record<string, string[]> = {
        '.pdf': ['application/pdf'],
        '.jpg': ['image/jpeg'],
        '.jpeg': ['image/jpeg'],
        '.png': ['image/png'],
    };

    async verifyFileFormat(
        file: Express.Multer.File,
        allowedTypes: Readonly<Record<string, readonly string[]>> = this.ALLOWED_TYPES,
    ): Promise<string> {
        // 3. Extension autorisée
        const extension = extname(file.originalname).toLowerCase();

        const allowedMimes = allowedTypes[extension];

        if (!allowedMimes) {
            throw new BadRequestException('Extension non autorisée');
        }

        // 4. MIME déclaré par le client
        if (!allowedMimes.includes(file.mimetype)) {
            throw new BadRequestException(
                "Type MIME incompatible avec l'extension",
            );
        }

        // 5. Type réel détecté depuis les octets
        const detectedType = await fileTypeFromBuffer(file.buffer).catch(
            () => undefined,
        );

        if (!detectedType || !allowedMimes.includes(detectedType.mime)) {
            throw new BadRequestException(
                'Le contenu du fichier ne correspond pas à son extension',
            );
        }

        return detectedType.mime;
    }
}
