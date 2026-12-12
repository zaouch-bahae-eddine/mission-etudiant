import { Module } from '@nestjs/common';
import { SequelizeModule } from '@nestjs/sequelize';
import { AuthModule } from '../auth/auth.module.js';
import { S3Module } from '../s3/s3.module.js';
import { Mission } from '../missions/mission.model.js';
import { User } from '../users/user.model.js';
import { UsersModule } from '../users/users.module.js';
import { Conversation } from './conversation.model.js';
import { ConversationParticipant } from './conversation-participant.model.js';
import { ConversationParticipantsRepository } from './conversation-participants.repository.js';
import { ConversationsRepository } from './conversations.repository.js';
import { Message } from './message.model.js';
import { MessagingGateway } from './messaging.gateway.js';
import { MessagesRepository } from './messages.repository.js';
import { ConversationCacheModule } from './conversation-cache.module.js';
import { MessagingService } from './messaging.service.js';

@Module({
    imports: [
        SequelizeModule.forFeature([Conversation, ConversationParticipant, Message, Mission, User]),
        AuthModule,
        UsersModule,
        S3Module,
        ConversationCacheModule,
    ],
    providers: [
        ConversationsRepository,
        ConversationParticipantsRepository,
        MessagesRepository,
        MessagingGateway,
        MessagingService,
    ],
    exports: [MessagingGateway, ConversationsRepository, ConversationParticipantsRepository, MessagesRepository],
})
export class MessagingModule {}
