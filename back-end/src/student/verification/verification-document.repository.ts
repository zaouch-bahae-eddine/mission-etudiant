import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/sequelize';
import { type Transaction } from 'sequelize';
import {
    type CreateVerificationDocumentDto,
    type DeleteVerificationDocumentDto,
    type UpdateVerificationDocumentDto,
} from './dto/verification-document.dto.js';
import { VerificationDocument } from './verification-document.model.js';

@Injectable()
export class VerificationDocumentRepository {
    constructor(
        @InjectModel(VerificationDocument)
        private readonly model: typeof VerificationDocument,
    ) {}

    findActiveByVerificationId(
        verificationId: number,
    ): Promise<VerificationDocument[]> {
        return this.model.findAll({
            where: { verificationId, deletedAt: null },
            order: [['id', 'ASC']],
        });
    }

    create(
        data: CreateVerificationDocumentDto,
        transaction?: Transaction,
    ): Promise<VerificationDocument> {
        return this.model.create(data, { transaction });
    }

    async update(
        { id, ...changes }: UpdateVerificationDocumentDto,
        transaction?: Transaction,
    ): Promise<boolean> {
        const [updatedRows] = await this.model.update(changes, {
            where: { id, deletedAt: null },
            transaction,
        });
        return updatedRows > 0;
    }

    async delete(
        { id }: DeleteVerificationDocumentDto,
        transaction?: Transaction,
    ): Promise<boolean> {
        const [deletedRows] = await this.model.update(
            { deletedAt: new Date() },
            { where: { id, deletedAt: null }, transaction },
        );
        return deletedRows > 0;
    }
}
