import { Module } from '@nestjs/common';
import { CacheModule } from '../cache/cache.module.js';
import { ConversationCacheService } from './conversation-cache.service.js';

@Module({
    imports: [CacheModule],
    providers: [ConversationCacheService],
    exports: [ConversationCacheService],
})
export class ConversationCacheModule {}
