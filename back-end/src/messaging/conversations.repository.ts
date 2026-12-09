import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/sequelize';
import { type Transaction } from 'sequelize';
import { Conversation } from './conversation.model.js';

@Injectable()
export class ConversationsRepository {
    constructor(
        @InjectModel(Conversation)
        private readonly model: typeof Conversation,
    ) {}

    create(missionId: string, transaction?: Transaction): Promise<Conversation> {
        return this.model.create({ missionId }, { transaction });
    }

    findById(id: string, transaction?: Transaction): Promise<Conversation | null> {
        return this.model.findByPk(id, { transaction });
    }

    findByMissionId(missionId: string, transaction?: Transaction): Promise<Conversation[]> {
        return this.model.findAll({ where: { missionId }, order: [['id', 'DESC']], transaction });
    }
}
