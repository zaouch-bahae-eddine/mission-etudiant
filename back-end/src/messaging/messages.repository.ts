import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/sequelize';
import { Op, type Transaction } from 'sequelize';
import { Message } from './message.model.js';

@Injectable()
export class MessagesRepository {
    constructor(
        @InjectModel(Message)
        private readonly model: typeof Message,
    ) {}

    create(
        data: Pick<Message, 'conversationId' | 'senderId' | 'content'>,
        transaction?: Transaction,
    ): Promise<Message> {
        return this.model.create(data, { transaction });
    }

    findById(id: string, transaction?: Transaction): Promise<Message | null> {
        return this.model.findByPk(id, { transaction });
    }

    findByConversationId(
        conversationId: string,
        { limit, beforeId }: { limit: number; beforeId?: string },
        transaction?: Transaction,
    ): Promise<Message[]> {
        return this.model.findAll({
            where: {
                conversationId,
                ...(beforeId === undefined ? {} : { id: { [Op.lt]: beforeId } }),
            },
            order: [['id', 'DESC']],
            limit,
            transaction,
        });
    }
}
