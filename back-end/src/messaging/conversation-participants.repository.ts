import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/sequelize';
import { Op, type Transaction } from 'sequelize';
import { ConversationParticipant } from './conversation-participant.model.js';

@Injectable()
export class ConversationParticipantsRepository {
    constructor(
        @InjectModel(ConversationParticipant)
        private readonly model: typeof ConversationParticipant,
    ) {}

    create(conversationId: string, userId: string, transaction?: Transaction): Promise<ConversationParticipant> {
        return this.model.create({ conversationId, userId }, { transaction });
    }

    findOne(conversationId: string, userId: string, transaction?: Transaction): Promise<ConversationParticipant | null> {
        return this.model.findOne({ where: { conversationId, userId }, transaction });
    }

    findByConversationId(conversationId: string, transaction?: Transaction): Promise<ConversationParticipant[]> {
        return this.model.findAll({ where: { conversationId }, transaction });
    }

    findByUserId(userId: string, transaction?: Transaction): Promise<ConversationParticipant[]> {
        return this.model.findAll({ where: { userId }, transaction });
    }

    async markRead(conversationId: string, userId: string, messageId: string, transaction?: Transaction): Promise<boolean> {
        const [updated] = await this.model.update({
            lastReadMessageId: messageId,
            lastReadAt: new Date(),
        }, {
            transaction,
            where: {
                conversationId,
                userId,
                [Op.or]: [
                    { lastReadMessageId: null },
                    { lastReadMessageId: { [Op.lt]: messageId } },
                ],
            },
        });
        return updated > 0;
    }
}
